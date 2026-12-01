"""Render Deck agent: keeps ComfyUI running on this computer, and lets the phone app start, restart or close it.

It runs on its own, outside ComfyUI (Windows starts it at sign-in; see install_agent.ps1), so it still works when
ComfyUI has crashed or been closed. Only the Python standard library is used.
  - Every 30 seconds it asks ComfyUI (http://127.0.0.1:8188) if it's alive. Three missed answers in a row and it
    starts ComfyUI again, unless you closed it from the app.
  - It learns how to start ComfyUI by looking at the ComfyUI that's running (the command Comfy Desktop uses), and
    saves that in render_deck_agent.json next to this file. Started by the agent, ComfyUI runs without the Comfy
    Desktop window; it's the same ComfyUI, folders and settings. Closing or restarting from the app also closes the
    Comfy Desktop window if Desktop had started that ComfyUI, so Desktop isn't left showing an error.
  - The app talks to it through Tailscale: tailscale serve --bg --set-path /agent http://127.0.0.1:8190
      GET  /agent/status   -> {comfy: up|down|starting, wanted, learned, v, awake}
      POST /agent/start | /agent/restart | /agent/close
      POST /agent/restart {"clean": false} -> restart without closing other apps (Reel's failure steps, 2026-12-01)
      POST /agent/awake {"secs": 600} -> keep this computer from going to sleep for that long (Reel's ▶ Run it all asks every few
           minutes while a final render is going; 0 lets it sleep again). The screen can still turn off.
  - When the app Starts or Restarts ComfyUI, it first closes other apps to free RAM and GPU memory, using
    close_apps_for_comfy.ps1 next to this file (keeps Chrome, Claude, ComfyUI, Dropbox, Tailscale, this agent,
    drivers and Windows; apps are asked to close like clicking X, never force-closed if they ask to save).
    Crash restarts don't close anything. Set "clean_apps": false in render_deck_agent.json to turn it off.
Copyright (c) 2026 Jordan Brantner. All rights reserved.
"""
import json, os, subprocess, sys, threading, time, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
CONF = os.path.join(HERE, 'render_deck_agent.json')
LOG = os.path.join(HERE, 'render_deck_agent.log')
COMFY = 'http://127.0.0.1:8188'
PORT = 8190
WIN = os.name == 'nt'
CLEAN = os.path.join(HERE, 'close_apps_for_comfy.ps1')
state = {'cmd': None, 'cwd': None, 'wanted': True, 'clean_apps': True, 'misses': 0, 'starting': 0, 'proc': None, 'awake': 0.0}
VERSION = 2
lock = threading.Lock()


def log(*a):
    try:
        with open(LOG, 'a', encoding='utf-8') as f:
            f.write(time.strftime('%Y-%m-%d %H:%M:%S ') + ' '.join(str(x) for x in a) + '\n')
    except OSError:
        pass


def load():
    try:
        with open(CONF, encoding='utf-8') as f:
            c = json.load(f)
        state.update({k: c[k] for k in ('cmd', 'cwd', 'wanted', 'clean_apps') if k in c})
    except (OSError, ValueError):
        pass


def save():
    try:
        with open(CONF, 'w', encoding='utf-8') as f:
            json.dump({k: state[k] for k in ('cmd', 'cwd', 'wanted', 'clean_apps')}, f, indent=1)
    except OSError:
        pass


def alive():
    try:
        with urllib.request.urlopen(COMFY + '/queue', timeout=5) as r:
            return r.status == 200
    except Exception:
        return False


def comfy_procs():
    """The python processes running ComfyUI's main.py: [(pid, command line, working folder guess)]."""
    if not WIN:
        return []
    ps = ("Get-CimInstance Win32_Process -Filter \"Name='python.exe'\" | Where-Object { $_.CommandLine -match 'main\\.py' } | "
          "ForEach-Object { [pscustomobject]@{pid=$_.ProcessId; ppid=$_.ParentProcessId; cmd=$_.CommandLine; exe=$_.ExecutablePath} } | ConvertTo-Json -Compress")
    try:
        out = subprocess.run(['powershell', '-NoProfile', '-Command', ps], capture_output=True, text=True, timeout=30,
                             creationflags=0x08000000).stdout.strip()
        rows = json.loads(out) if out else []
        return rows if isinstance(rows, list) else [rows]
    except Exception as e:
        log('could not list processes:', e)
        return []


def desktop_of(ppid):
    """The Comfy Desktop window that launched this ComfyUI, if it was Desktop: (pid, name) or None. Closing ComfyUI
    without it leaves Desktop showing "ComfyUI exited unexpectedly", and its Restart button would start a second
    ComfyUI that can't get the port."""
    if not WIN or not ppid:
        return None
    ps = ("Get-CimInstance Win32_Process -Filter \"ProcessId=%d\" | ForEach-Object { [pscustomobject]@{name=$_.Name; exe=$_.ExecutablePath} } "
          "| ConvertTo-Json -Compress" % int(ppid))
    try:
        out = subprocess.run(['powershell', '-NoProfile', '-Command', ps], capture_output=True, text=True, timeout=30,
                             creationflags=0x08000000).stdout.strip()
        r = json.loads(out) if out else None
    except Exception:
        return None
    if not r:
        return None
    name, exe = (r.get('name') or '').lower(), (r.get('exe') or '').lower()
    if name.startswith('python') or name in ('cmd.exe', 'powershell.exe', 'explorer.exe') or 'comfy' not in exe:
        return None
    return int(ppid), r.get('name')


def learn():
    """Remember how the running ComfyUI was started (the outermost python running main.py)."""
    rows = comfy_procs()
    pids = {r['pid'] for r in rows}
    top = [r for r in rows if r['ppid'] not in pids]
    if not top:
        return False
    cmd = top[0]['cmd']
    exe = top[0]['exe'] or ''
    # Comfy Desktop runs "<install>\ComfyUI\.venv\Scripts\python.exe -s ComfyUI\main.py ..." from <install>
    cwd = exe.split('\\ComfyUI\\.venv\\')[0] if '\\ComfyUI\\.venv\\' in exe else os.path.dirname(exe)
    if cmd != state['cmd'] or cwd != state['cwd']:
        state['cmd'], state['cwd'] = cmd, cwd
        save()
        log('learned how to start ComfyUI:', cmd, 'in', cwd)
    return True


def clean_apps():
    """Close other apps (Steam, games, launchers...) so ComfyUI gets the RAM and GPU. Runs alongside ComfyUI's own
    start-up (the script never touches ComfyUI, python or this agent), so it adds no wait."""
    if not (WIN and state['clean_apps'] and os.path.exists(CLEAN)):
        return False
    try:
        out = open(os.path.join(HERE, 'close_apps.log'), 'a', encoding='utf-8', errors='replace')
        out.write(time.strftime('\n== %Y-%m-%d %H:%M:%S\n')); out.flush()
        subprocess.Popen(['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden',
                          '-File', CLEAN, '-NoLaunch'], stdout=out, stderr=subprocess.STDOUT,
                         stdin=subprocess.DEVNULL, creationflags=0x08000000)
        log('closing other apps before ComfyUI (close_apps.log)')
        return True
    except OSError as e:
        log('could not close other apps:', e)
        return False


def start(clean=False):
    with lock:
        if alive() or (state['starting'] and time.time() - state['starting'] < 120):
            return 'ComfyUI is already running' if alive() else 'ComfyUI is starting'
        if not state['cmd']:
            return "I haven't seen ComfyUI running yet, so I don't know how to start it. Open Comfy Desktop and press Launch once."
        if clean:
            clean_apps()
        out = open(os.path.join(HERE, 'comfyui_console.log'), 'a', encoding='utf-8', errors='replace')
        flags = (0x00000008 | 0x00000200 | 0x08000000) if WIN else 0  # detached, own process group, no window
        run = lambda f: subprocess.Popen(state['cmd'], cwd=state['cwd'] or None, stdout=out, stderr=subprocess.STDOUT,
                                         stdin=subprocess.DEVNULL, creationflags=f, shell=not WIN)
        try:  # leave Task Scheduler's job, so ComfyUI keeps running if the agent itself stops or is updated
            state['proc'] = run(flags | 0x01000000) if WIN else run(flags)
        except OSError:
            state['proc'] = run(flags)
        state['starting'], state['misses'] = time.time(), 0
        log('started ComfyUI, pid', state['proc'].pid)
        return 'Starting ComfyUI'


def close():
    with lock:
        learn()
        rows = comfy_procs()
        pids = {r['pid'] for r in rows}
        for r in rows:
            if r['ppid'] not in pids:  # the whole tree from the top one
                d = desktop_of(r['ppid'])
                if d:  # started by Comfy Desktop: close its window too, so it isn't left on an error screen
                    subprocess.run(['taskkill', '/PID', str(d[0]), '/T', '/F'], capture_output=True, creationflags=0x08000000)
                    log('closed Comfy Desktop (%s), pid' % d[1], d[0])
                subprocess.run(['taskkill', '/PID', str(r['pid']), '/T', '/F'], capture_output=True, creationflags=0x08000000)
                log('closed ComfyUI, pid', r['pid'])
        state['starting'] = 0
        return 'ComfyUI closed' if rows else 'ComfyUI was not running'


def awake_loop():
    """keeps Windows from sleeping while state['awake'] is in the future (SetThreadExecutionState holds only for the thread that set it)"""
    if not WIN:
        return
    import ctypes
    ES_CONTINUOUS, ES_SYSTEM_REQUIRED = 0x80000000, 0x00000001
    held = False
    while True:
        try:
            want = time.time() < state['awake']
            if want and not held:
                ctypes.windll.kernel32.SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED)
                held = True
                log('keeping the computer awake for a final render')
            elif not want and held:
                ctypes.windll.kernel32.SetThreadExecutionState(ES_CONTINUOUS)
                held = False
                log('the computer can sleep again')
        except Exception as e:
            log('awake:', e)
        time.sleep(15)


def watch():
    while True:
        try:
            if alive():
                state['misses'], state['starting'] = 0, 0
                if not state['cmd']:
                    learn()
            else:
                state['misses'] += 1
                starting = state['starting'] and time.time() - state['starting'] < 180
                if state['wanted'] and state['misses'] >= 3 and not starting:
                    log('ComfyUI stopped answering:', start())
        except Exception as e:
            log('watch:', e)
        time.sleep(30)


class Handler(BaseHTTPRequestHandler):
    def _send(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _path(self):
        p = self.path.split('?')[0].rstrip('/')
        return p[len('/agent'):] if p.startswith('/agent') else p  # with or without the Tailscale mount path

    def do_OPTIONS(self):
        self._send(200, {})

    def do_GET(self):
        if self._path() == '/status':
            up = alive()
            starting = not up and state['starting'] and time.time() - state['starting'] < 180
            return self._send(200, {'agent': 1, 'v': VERSION, 'comfy': 'up' if up else 'starting' if starting else 'down',
                                    'wanted': state['wanted'], 'learned': bool(state['cmd']),
                                    'awake': max(0, round(state['awake'] - time.time()))})
        self._send(404, {'error': 'not found'})

    def _body(self):
        try:
            n = int(self.headers.get('Content-Length') or 0)
            b = json.loads(self.rfile.read(n) or b'{}') if 0 < n < 10000 else {}
            return b if isinstance(b, dict) else {}
        except Exception:
            return {}

    def do_POST(self):
        p = self._path()
        b = self._body()
        if p == '/awake':
            try:
                secs = max(0, min(4 * 3600, float(b.get('secs', 600))))
            except (TypeError, ValueError):
                secs = 600
            state['awake'] = time.time() + secs if secs else 0.0
            return self._send(200, {'awake': round(secs)})
        if p == '/start':
            state['wanted'] = True; save()
            return self._send(200, {'message': start(clean=True)})
        if p == '/close':
            state['wanted'] = False; save()
            return self._send(200, {'message': close()})
        if p == '/restart':
            state['wanted'] = True; save()
            close()
            for _ in range(20):  # wait for the port to free up
                if not alive():
                    break
                time.sleep(0.5)
            return self._send(200, {'message': start(clean=b.get('clean') is not False)})
        self._send(404, {'error': 'not found'})

    def log_message(self, *a):
        pass


if __name__ == '__main__':
    load()
    log('agent started')
    threading.Thread(target=watch, daemon=True).start()
    threading.Thread(target=awake_loop, daemon=True).start()
    ThreadingHTTPServer(('127.0.0.1', PORT), Handler).serve_forever()
