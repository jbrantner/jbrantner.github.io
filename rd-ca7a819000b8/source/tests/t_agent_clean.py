"""Render Deck agent: Start/Restart from the app close other apps first; crash restarts and turned-off don't."""
import importlib.util, os, sys, tempfile, shutil
HERE = os.path.dirname(os.path.abspath(__file__))
src = os.path.join(HERE, '..', 'comfyui', 'render_deck_agent.py')
tmp = tempfile.mkdtemp()
shutil.copy(src, tmp)
open(os.path.join(tmp, 'close_apps_for_comfy.ps1'), 'w').write('#')
spec = importlib.util.spec_from_file_location('agent', os.path.join(tmp, 'render_deck_agent.py'))
a = importlib.util.module_from_spec(spec); spec.loader.exec_module(a)
calls = []
class P:
    pid = 1
a.subprocess.Popen = lambda args, **k: (calls.append(args), P())[1]
a.alive = lambda: False
a.WIN = True
a.state['cmd'] = 'python main.py'
def run(clean, on=True):
    calls.clear(); a.state['starting'] = 0; a.state['clean_apps'] = on
    a.start(clean=clean)
    return [c for c in calls if isinstance(c, list) and 'powershell' in c[0]]
ok = True
def check(name, cond):
    global ok
    print(('PASS ' if cond else 'FAIL ') + name); ok &= cond
c = run(True)
check('app start runs the cleanup', len(c) == 1 and c[0][-1] == '-NoLaunch' and c[0][-2].endswith('close_apps_for_comfy.ps1'))
check('ComfyUI still started', any(x == 'python main.py' for x in calls))
check('crash restart does not clean', run(False) == [])
check('clean_apps false turns it off', run(True, on=False) == [])
os.remove(os.path.join(tmp, 'close_apps_for_comfy.ps1'))
check('missing script is skipped', run(True) == [] and any(x == 'python main.py' for x in calls))
a.state['cmd'] = None; calls.clear(); a.state['starting'] = 0; a.state['clean_apps'] = True
open(os.path.join(tmp, 'close_apps_for_comfy.ps1'), 'w').write('#')
a.start(clean=True)
check('nothing closed when ComfyUI cannot be started', calls == [])
shutil.rmtree(tmp, ignore_errors=True)
sys.exit(0 if ok else 1)
