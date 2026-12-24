"""Render Deck model helper for ComfyUI: lets the phone app add checkpoints and LoRAs to this computer.

Copy this file into ComfyUI/custom_nodes/ and restart ComfyUI. It adds three routes and no nodes:
  GET  /renderdeck/jobs                     -> downloads and uploads, with progress
  POST /renderdeck/download {url, kind}     -> fetch a Civitai or Hugging Face link in the background
  POST /renderdeck/upload?kind=..&name=..   -> receive a file sent from the phone (multipart field "file")
  GET  /renderdeck/model_info?kind=..&name=.. -> Civitai's trigger words and base model for a file, found by its fingerprint
  GET  /renderdeck/images, /renderdeck/thumb  -> the pictures in the output folder, newest first, and small previews
  POST /renderdeck/delete {items}             -> move pictures (and H3 Deck videos) into "Deleted by Render Deck" in the output folder
                                               (with render_deck_pc.txt or a Dropbox output folder it deletes for real)
  POST /renderdeck/h3wipe {dry}               -> 🧹 H3 Deck's Start fresh: every H3Deck / H3Film output folder and the scrub copies
  POST /renderdeck/h3drop {dirs}              -> 🗑 a take cancelled in Reel: its own H3Deck/h3_... output folder (half-made pieces, saved endings)
  GET  /renderdeck/models                     -> the .safetensors checkpoints and LoRAs on this computer, with sizes
  GET  /renderdeck/file?kind=..&name=..       -> one of those files, so another computer can copy it
  POST /renderdeck/sync {source}              -> copy the checkpoints and LoRAs another computer has and this one lacks (not Qwen/MiniMax/3D)
       {source, names:[..]} / {source, kinds}  -> just those LoRAs (a fresh add, sent on by the farm) / only these kinds (loras)
       {source, only:'qwen'}                   -> copy the Qwen-Image-Edit files once (edit model, encoder, VAE, Lightning LoRAs)
  GET  /renderdeck/tagger, POST /renderdeck/tagger/get, POST /renderdeck/tag -> the WD EVA02 tagger (Danbooru tags with
                                               scores, on the CPU) for training captions; fetched once from Hugging Face
  GET  /renderdeck/farm, POST /renderdeck/farm/add|cancel|pcs -> the render farm queue: renders go to whichever of your
                                               computers is free, even with the phone app closed (render_deck_farm.json)
  GET  /renderdeck/p3d, POST /renderdeck/p3d/add|ask|take|put -> 🧊 3Ds made here with the app closed: the app is opened
                                               hidden (Edge headless, ?worker=1) to fit the rig and send the jobs (render_deck_p3d.json)
  GET  /renderdeck/app/...                  -> the app from GitHub Pages, served from here for that hidden browser
  GET  /renderdeck/auto, POST /renderdeck/auto/start|stop -> a character's auto run: turnaround, angles, training shots,
                                               the picked set and a kohya LoRA, here, with the phone app closed (render_deck_auto.json)
kind is "checkpoints" or "loras". Only .safetensors files are accepted (they can't run code), only from
civitai.com, huggingface.co and your own computers' Tailscale (.ts.net) addresses, and an existing file is never overwritten.
Civitai models that need sign-in: put your Civitai API key in the CIVITAI_API_TOKEN environment variable,
or in a file named civitai_token.txt next to this one.
Shared outputs: when ComfyUI's output folder is inside Dropbox (--output-directory), every computer saves into its own
subfolder named in render_deck_pc.txt next to this file (or the computer's name), so both computers' renders sync
without their file numbers clashing, and each computer's renders browser shows them all.
Copyright (c) 2026 Jordan Brantner. All rights reserved.
"""
import asyncio, json, os, re, shutil, socket, time, uuid
from urllib.parse import urlparse, parse_qs, quote, unquote
import aiohttp
from aiohttp import web
import folder_paths
from server import PromptServer

KINDS = ('checkpoints', 'loras', 'diffusion_models', 'vae', 'text_encoders', 'clip_vision', 'controlnet', 'upscale_models', 'geometry_estimation', 'model_patches')  # model_patches: MiniMax's pose ControlNet (Jordan 2026-10-23: Main too)  # geometry_estimation: MoGe depth for the comic's 3D look  # the app's own picker offers the first two
CIVITAI = ('civitai.com', 'civitai.red', 'civitai.green')  # Civitai's sites share one API and the same model ids
HOSTS = CIVITAI + ('huggingface.co',)
JOBS = {}  # id -> job dict, newest last
RETRIES = 8  # a download waits 30 s, 1, 2, 4 … up to 10 minutes after each drop before carrying on
# What the sync copies between computers: only checkpoints and LoRAs, the files a queued render can wait for and then
# run anywhere. Everything else (Qwen Image Edit, MiniMax, 3D, text encoders, ControlNets) stays on the computer it was
# installed on, and these names are never copied whatever folder they are in (Jordan 2026-10-20: Qwen stays on Render).
SYNC_KINDS = ('checkpoints', 'loras')
STAYS_PUT = re.compile(r'qwen|minimax|hunyuan|trellis|pixal|mistral|flux2|moss', re.I)  # moss: MOSS-Image is Render only (2026-11-03)
# LoRAs go to every computer (Jordan 2026-11-26: "Lora's are going to just one computer when they should go to both"): a MiniMax H3
# LoRA is named MinimaxH3… or …-minimax-h3-…, so STAYS_PUT kept every video LoRA on the PC it was added on. Main has the whole video
# stack now, so only LoRAs for models that live on one PC stay put.
LORA_STAYS = re.compile(r'qwen|hunyuan|trellis|pixal|mistral|flux2', re.I)
def _synced(kind, rel):
    if not rel.lower().endswith('.safetensors') or kind not in SYNC_KINDS:
        return False
    return not (LORA_STAYS if kind == 'loras' else STAYS_PUT).search(rel)
# 📦 Copy Qwen once (Jordan 2026-10-22, the WiFi drops were a bad cord): the Qwen-Image-Edit set (edit model, text encoder,
# VAE, Lightning LoRAs) from any models folder, asked for once from the app; MiniMax's own Qwen-named encoder is not part of it
QWEN_SET = re.compile(r'qwen', re.I)
def _qwen(kind, rel):
    return rel.lower().endswith('.safetensors') and QWEN_SET.search(rel) and not re.search(r'minimax', rel, re.I)


_SYNC_LOCK = None  # one copy at a time across every sync, however many were asked for
SYNC_MBPS = 2  # the gentle speed, MB a second: at 15 the house WiFi kept dropping (2026-10-18); a router fix later let Jordan try full speed
# Everything that says what was made (queue and job history with prompts, the hidden browser copies, scrub copies) lives in ComfyUI's
# user folder, so with --user-directory C:\ComfyUI_Claude\user one folder holds it all (Jordan 2026-12-24: "a folder for everything so I
# can just delete and move on"). Files an older helper kept next to itself are moved over once.
HERE = os.path.dirname(os.path.abspath(__file__))
try:
    USER_DIR = os.path.abspath(folder_paths.get_user_directory())
except AttributeError:
    USER_DIR = os.path.join(os.path.dirname(HERE), 'user')


def _state(name):
    new, old = os.path.join(USER_DIR, name), os.path.join(HERE, name)
    try:
        os.makedirs(USER_DIR, exist_ok=True)
        if os.path.exists(old) and not os.path.exists(new):
            shutil.move(old, new)
    except OSError as e:
        print('[Render Deck] %s stays next to the helper: %s' % (name, e))
        return old if os.path.exists(old) else new
    return new


SPEED_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'render_deck_speed.json')


def _settings():
    try:
        return json.load(open(SPEED_FILE, encoding='utf-8'))
    except Exception:
        return {}


def _speed():
    """MB a second that downloads and copies are held to, 0 for full speed. Set from the app (⚙ › Download speed);
    full speed unless the gentle speed was picked."""
    try:
        return float(_settings().get('mbps', 0))
    except Exception:
        return 0.0


def _auto_sync():
    """Whether the farm compares the computers' models every half hour and copies what one lacks (⚙ › Model downloads).
    On unless switched off: Jordan asked for it back on 2026-10-20 once the WiFi was fixed."""
    return _settings().get('auto', True) is not False
routes = PromptServer.instance.routes


# ---------- 📶 live step progress for anyone (Jordan 2026-12-08: "I'd like to see it render in progress like it does in reel … an update
# every time it does a new step") ComfyUI sends a job's step-by-step progress only to the copy that queued it (its clientId), so the Render
# Deck board, or Render's hidden Reel after the phone queued the job, saw it stuck at 2 %. The helper keeps the running job's latest step
# (from ComfyUI's own messages) and GET /renderdeck/progress hands it to anyone who asks.
LIVE = {'prompt_id': None, 'value': 0, 'max': 0, 'node': None, 'start': 0.0, 't': 0.0, 'done': {}}


def _live_note(event, data):
    try:
        if not isinstance(data, dict):
            return
        now = time.time()
        pid = data.get('prompt_id')
        if event == 'execution_start' and pid:
            LIVE.update(prompt_id=pid, value=0, max=0, node=None, start=now, t=now)
        elif event == 'progress' and pid:
            if LIVE['prompt_id'] != pid:
                LIVE.update(prompt_id=pid, start=now)
            LIVE.update(value=int(data.get('value') or 0), max=int(data.get('max') or 0), node=data.get('node'), t=now)
        elif event == 'executing' and pid and data.get('node') is None:
            LIVE['done'][pid] = now
            for k in [k for k, v in LIVE['done'].items() if now - v > 3600]:
                del LIVE['done'][k]
            if LIVE['prompt_id'] == pid:
                LIVE.update(prompt_id=None, value=0, max=0, node=None, t=now)
        elif event in ('execution_error', 'execution_interrupted') and pid and LIVE['prompt_id'] == pid:
            LIVE.update(prompt_id=None, value=0, max=0, node=None, t=now)
    except Exception:
        pass


def _live_hook():
    ps = PromptServer.instance
    if getattr(ps, '_rd_live', False) or not hasattr(ps, 'send_sync'):
        return
    orig = ps.send_sync

    def send_sync(event, data, sid=None):
        _live_note(event, data)
        return orig(event, data, sid)
    ps.send_sync = send_sync
    ps._rd_live = True


try:
    _live_hook()
except Exception as e:
    print('[Render Deck 📶]', e)


@routes.get('/renderdeck/progress')
async def live_progress(request):
    now = time.time()
    return web.json_response({'progress': 1, 'prompt_id': LIVE['prompt_id'], 'value': LIVE['value'], 'max': LIVE['max'], 'node': LIVE['node'],
                              'secs': round(now - LIVE['start'], 1) if LIVE['prompt_id'] else 0, 'ago': round(now - LIVE['t'], 1) if LIVE['t'] else None})


def _token():
    t = os.environ.get('CIVITAI_API_TOKEN', '').strip()
    p = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'civitai_token.txt')
    if not t and os.path.exists(p):
        t = open(p, encoding='utf-8').read().strip()
    return t


def _folder(kind):
    try:
        return folder_paths.get_folder_paths(kind)[0]  # Comfy Desktop's shared models folder comes first
    except KeyError:
        raise ValueError('This ComfyUI has no ' + kind + ' folder yet: update ComfyUI first')


def _clean(name):
    name = os.path.basename(unquote(name or '')).strip().replace('\\', '_')
    name = re.sub(r'[<>:"|?*\x00-\x1f]', '_', name)
    if not name.lower().endswith('.safetensors'):
        raise ValueError('Only .safetensors files can be added')
    return name


def _job(**kw):
    j = dict(id=uuid.uuid4().hex[:10], status='starting', done=0, total=0, error='', started=time.time())
    j.update(kw)
    JOBS[j['id']] = j
    for old in list(JOBS)[:-20]:  # keep the list short
        if JOBS[old]['status'] in ('done', 'failed'):
            del JOBS[old]
    return j


def _target(kind, name):
    if kind not in KINDS:
        raise ValueError('Pick checkpoint or LoRA')
    path = os.path.join(_folder(kind), name)
    if os.path.exists(path):
        raise ValueError(name + ' is already on this computer')
    return path


def _room(path, size):
    free = shutil.disk_usage(os.path.dirname(path)).free
    if size and size > free - 2 * 1024**3:  # keep 2 GB spare
        raise ValueError('Not enough disk space: needs %.1f GB, %.1f GB free' % (size / 1024**3, free / 1024**3))


async def _civitai(session, url):
    """Turn any Civitai model link into the file to fetch and what the model is."""
    u = urlparse(url)
    q = parse_qs(u.query)
    m = re.search(r'/api/download/models/(\d+)', u.path)
    vid = m.group(1) if m else (q.get('modelVersionId') or [None])[0]
    api = 'https://civitai.com/api/v1/'
    if vid:
        meta_url = api + 'model-versions/' + vid
    else:
        m = re.search(r'/models/(\d+)', u.path)
        if not m:
            raise ValueError('That Civitai link does not point at a model')
        meta_url = api + 'models/' + m.group(1)
    headers = {'Authorization': 'Bearer ' + _token()} if _token() else {}
    async with session.get(meta_url, headers=headers) as r:
        if r.status != 200:
            raise ValueError('Civitai said %d for that model' % r.status)
        meta = await r.json()
    v = meta if vid else (meta.get('modelVersions') or [{}])[0]
    files = [f for f in v.get('files', []) if f.get('name', '').lower().endswith('.safetensors')]
    if not files:
        raise ValueError('That model has no .safetensors file')
    f = next((f for f in files if f.get('primary')), files[0])
    mtype = (meta.get('type') or (v.get('model') or {}).get('type') or '').lower()
    kind = 'loras' if mtype in ('lora', 'locon', 'dora', 'lycoris') else 'checkpoints' if mtype == 'checkpoint' else None
    return dict(file_url=f['downloadUrl'], name=f['name'], size=int(f.get('sizeKB', 0) * 1024), kind=kind,
                base=v.get('baseModel', ''), words=v.get('trainedWords') or [], title=((v.get('model') or {}).get('name') if vid else meta.get('name')) or '')


async def _pace(started, sent):
    """Sleep as long as it takes to keep a download or copy at the chosen speed (no wait at full speed)."""
    mbps = _speed()
    if mbps <= 0:
        return
    ahead = sent / (mbps * 1024**2) - (time.time() - started)
    if ahead > 0:
        await asyncio.sleep(ahead)


async def _download(j, file_url, path, retries=RETRIES):
    """Fetch into path + '.part', held to the picked speed (_speed). When the internet drops it waits and carries on from where it got to
    (an HTTP Range request) instead of starting the file again, up to RETRIES times, longer each time."""
    tmp = path + '.part'
    headers = {'Authorization': 'Bearer ' + _token()} if _token() and any(c in file_url for c in CIVITAI) else {}
    for attempt in range(retries + 1):
        started, have = time.time(), os.path.getsize(tmp) if os.path.exists(tmp) else 0
        try:
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=None, sock_connect=30, sock_read=120)) as s:
                h = dict(headers, Range='bytes=%d-' % have) if have else headers
                async with s.get(file_url, headers=h, allow_redirects=True) as r:
                    if r.status in (401, 403):
                        raise PermissionError('Civitai wants you signed in for this one: add your API key on the render computer (see the helper file)')
                    if r.status == 416 and have:  # already all there
                        break
                    if r.status not in (200, 206):
                        raise PermissionError('Download answered %d' % r.status)
                    if r.status == 200:
                        have = 0  # the server sent it all again: start the file over
                    j['total'] = have + int(r.headers.get('Content-Length') or 0) or j['total'] or 0
                    if not have:
                        _room(path, j['total'])
                    j['status'], j['done'], j['error'] = 'downloading', have, ''
                    with open(tmp, 'ab' if have else 'wb') as out:
                        async for chunk in r.content.iter_chunked(1 << 20):
                            out.write(chunk)
                            j['done'] += len(chunk)
                            await _pace(started, j['done'] - have)  # downloads and copies alike: gently, for the house WiFi
                            if j.get('cancel'):
                                raise PermissionError('Stopped')
            if j['total'] and os.path.getsize(tmp) < j['total']:
                raise aiohttp.ClientPayloadError('the download was cut short')
            break
        except Exception as e:
            j['error'] = str(e) or e.__class__.__name__
            if isinstance(e, (PermissionError, ValueError)) or attempt == retries:
                j['status'] = 'failed'
                if j.get('cancel') and os.path.exists(tmp):
                    os.remove(tmp)
                return  # a part left by a dropped connection stays, so asking again carries on from it
            wait = min(600, 30 * 2 ** attempt)
            j['status'], j['retry_at'] = 'waiting', time.time() + wait  # the internet dropped: wait, then carry on
            for _ in range(wait):
                await asyncio.sleep(1)
                if j.get('cancel'):
                    j['status'], j['error'] = 'failed', 'Stopped'
                    return
    os.replace(tmp, path)
    j['status'] = 'done'


@routes.get('/renderdeck/speed')
async def get_speed(request):
    return web.json_response({'mbps': _speed(), 'gentle': SYNC_MBPS, 'auto': _auto_sync()})


@routes.post('/renderdeck/speed')
async def set_speed(request):
    b = await request.json()
    cur = _settings()
    mbps = max(0.0, float(b.get('mbps', cur.get('mbps', 0))))
    auto = bool(b['auto']) if 'auto' in b else _auto_sync()
    with open(SPEED_FILE, 'w', encoding='utf-8') as f:
        json.dump({'mbps': mbps, 'auto': auto}, f)
    return web.json_response({'mbps': mbps, 'auto': auto})


_KOHYA_SEEN = [0, False]


def _kohya_running():
    """Whether kohya is training on this computer, however it was started (an auto run, or by hand), so the farm
    sends no renders here meanwhile (2026-10-20: a hand-started training showed as Free)."""
    if time.time() - _KOHYA_SEEN[0] > 10:
        found = False
        try:
            import psutil
            for p in psutil.process_iter(['cmdline']):
                if any('train_network' in (a or '') for a in (p.info.get('cmdline') or [])):
                    found = True
                    break
        except Exception:
            pass
        _KOHYA_SEEN[:] = [time.time(), found]
    return _KOHYA_SEEN[1]


def _hold_queue_while_training():
    """Renders sent straight to this ComfyUI while kohya trains here wait in its queue and start by themselves when the
    training ends (Jordan 2026-10-20: 'When it's LoRA training turn off ComfyUI renders until it's done'). ComfyUI's worker
    asks its queue for the next prompt; while training, the answer is 'nothing yet'."""
    try:
        import execution
        PQ = execution.PromptQueue
    except Exception:
        return
    if getattr(PQ.get, '_rd_hold', False):
        return
    orig = PQ.get

    def get(self, timeout=None):
        if _kohya_running():
            time.sleep(2)
            return None
        return orig(self, timeout)
    get._rd_hold = True
    PQ.get = get


_hold_queue_while_training()


@routes.get('/renderdeck/jobs')
async def jobs(request):
    training = await asyncio.to_thread(_kohya_running)
    return web.json_response({'version': 2, 'token': bool(_token()), 'training': training, 'jobs': list(JOBS.values())[::-1]})


@routes.post('/renderdeck/download')
async def download(request):
    try:
        body = await request.json()
        url = (body.get('url') or '').strip()
        host = (urlparse(url).hostname or '').lower()
        if urlparse(url).scheme != 'https' or not any(host == h or host.endswith('.' + h) for h in HOSTS):
            raise ValueError('Only Civitai (.com, .red, .green) and huggingface.co links work')
        info = dict(file_url=url, name=None, size=0, kind=None, base='', words=[], title='')
        if any(host == c or host.endswith('.' + c) for c in CIVITAI):
            async with aiohttp.ClientSession() as s:
                info = await _civitai(s, url)
        else:
            info['name'] = urlparse(url).path.split('/')[-1]
            info['file_url'] = url.replace('/blob/', '/resolve/')
        kind = info['kind'] or body.get('kind')
        if body.get('kind') == 'diffusion_models' or (kind != 'loras' and re.search(r'minimax|wan ?2|hunyuan ?video|ltx|moss', info['base'] or '', re.I)):  # a video LoRA stays a LoRA
            kind = 'diffusion_models'  # video and other split models (MOSS-Image too, 2026-11-03) load with UNETLoader, not as checkpoints
        name = _clean(body.get('name') or info['name'])
        path = _target(kind, name)
        _room(path, info['size'])
        j = _job(name=name, kind=kind, total=info['size'], source=url, base=info['base'], words=info['words'], title=info['title'])
        asyncio.ensure_future(_download(j, info['file_url'], path))
        return web.json_response(j)
    except Exception as e:
        return web.json_response({'error': str(e)}, status=400)


# 🌿 Make it MOSS (Jordan 2026-11-03: a MOSS-Image model from Civitai landed in checkpoints, typed "Checkpoint" there):
# move a model file between the checkpoints and diffusion_models folders, where UNETLoader can find it. A plain rename on
# the same disk, never over an existing file; the app asks for it when a checkpoint is marked MOSS-Image.
MOVABLE = ('checkpoints', 'diffusion_models')


@routes.post('/renderdeck/move_model')
async def move_model(request):
    try:
        body = await request.json()
        src, dst = body.get('from') or 'checkpoints', body.get('to') or 'diffusion_models'
        if src not in MOVABLE or dst not in MOVABLE or src == dst:
            raise ValueError('Models move only between checkpoints and diffusion_models')
        name = (body.get('name') or '').replace('\\', '/')
        path = folder_paths.get_full_path(src, name)
        if not path or not os.path.isfile(path) or not path.lower().endswith('.safetensors'):
            raise ValueError(os.path.basename(name) + ' is not in ' + src)
        target = os.path.join(_folder(dst), os.path.basename(path))
        if os.path.exists(target):
            raise ValueError(os.path.basename(path) + ' is already in ' + dst)
        await asyncio.to_thread(shutil.move, path, target)
        for k in MOVABLE:  # ComfyUI keeps its file lists for a while; drop them so the next object_info lists the move
            getattr(folder_paths, 'filename_list_cache', {}).pop(k, None)
        return web.json_response({'ok': True, 'name': os.path.basename(path), 'to': dst})
    except Exception as e:
        return web.json_response({'error': str(e)}, status=400)


# ---------- WD EVA02 tagger: Danbooru tags with a confidence each, for LoRA training captions ----------
# SmilingWolf's wd-eva02-large-tagger-v3 (trained on Danbooru itself), run with onnxruntime on the CPU so it never
# competes with a render or a training run for the graphics card. 1.26 GB, fetched once into models/wd_tagger.
WD_REPO = 'SmilingWolf/wd-eva02-large-tagger-v3'
WD_FILES = ('selected_tags.csv', 'model.onnx')
WD = {}  # the loaded model: sess, names, cats


def _wd_dir():
    return os.path.join(folder_paths.models_dir, 'wd_tagger', WD_REPO.split('/')[1])


def _wd_ready():
    return all(os.path.exists(os.path.join(_wd_dir(), f)) for f in WD_FILES)


def _wd_job():
    return next((j for j in reversed(list(JOBS.values())) if j.get('kind') == 'tagger'), None)


async def _wd_get(j):
    os.makedirs(_wd_dir(), exist_ok=True)
    for f in WD_FILES:
        path = os.path.join(_wd_dir(), f)
        if os.path.exists(path):
            continue
        j['file'] = f
        await _download(j, 'https://huggingface.co/%s/resolve/main/%s' % (WD_REPO, f), path)
        if j['status'] != 'done':
            return
    j['status'] = 'done'


def _wd_load():
    if 'sess' not in WD:
        import csv, onnxruntime as ort
        so = ort.SessionOptions()
        so.intra_op_num_threads = max(1, (os.cpu_count() or 4) // 2)  # half the cores, so the computer stays usable
        WD['sess'] = ort.InferenceSession(os.path.join(_wd_dir(), 'model.onnx'), so, providers=['CPUExecutionProvider'])
        with open(os.path.join(_wd_dir(), 'selected_tags.csv'), encoding='utf-8') as f:
            rows = list(csv.DictReader(f))
        WD['names'], WD['cats'] = [r['name'] for r in rows], [int(r['category']) for r in rows]
    return WD


def _wd_run(paths, thr, cthr):
    import numpy as np
    from PIL import Image
    w = _wd_load()
    sess, inp = w['sess'], w['sess'].get_inputs()[0]
    size = inp.shape[1] if isinstance(inp.shape[1], int) else 448
    out = []
    for p in paths:
        im = Image.open(p).convert('RGBA')
        flat = Image.new('RGBA', im.size, (255, 255, 255, 255))
        flat.alpha_composite(im)
        im, m = flat.convert('RGB'), max(im.size)
        sq = Image.new('RGB', (m, m), (255, 255, 255))  # padded square on white, as the model was trained
        sq.paste(im, ((m - im.width) // 2, (m - im.height) // 2))
        a = np.asarray(sq.resize((size, size), Image.BICUBIC), dtype=np.float32)[:, :, ::-1]  # BGR, 0-255
        probs = sess.run([sess.get_outputs()[0].name], {inp.name: np.ascontiguousarray(a[None])})[0][0]
        pick = lambda cat, t: sorted(((n, round(float(x), 3)) for n, c, x in zip(w['names'], w['cats'], probs) if c == cat and x >= t), key=lambda v: -v[1])
        out.append({'general': pick(0, thr), 'character': pick(4, cthr), 'rating': {n: round(float(x), 3) for n, c, x in zip(w['names'], w['cats'], probs) if c == 9}})
    return out


@routes.get('/renderdeck/tagger')
async def tagger_state(request):
    return web.json_response({'model': WD_REPO, 'ready': _wd_ready(), 'gb': 1.26, 'job': _wd_job()})


@routes.post('/renderdeck/tagger/get')
async def tagger_get(request):
    j = _wd_job()
    if _wd_ready() or (j and j['status'] not in ('done', 'failed')):
        return web.json_response({'ready': _wd_ready(), 'job': j})
    _room(os.path.join(folder_paths.models_dir, 'x'), int(1.3 * 1024**3))
    j = _job(name=WD_REPO.split('/')[1], kind='tagger', total=0, source='https://huggingface.co/' + WD_REPO)
    asyncio.ensure_future(_wd_get(j))
    return web.json_response({'ready': False, 'job': j})


@routes.post('/renderdeck/tag')
async def tag(request):
    """{images: [{filename, subfolder, type: output|input}], threshold, character_threshold} -> {results: [{general: [[tag, score]], character, rating}]}"""
    try:
        b = await request.json()
        if not _wd_ready():
            raise ValueError('The WD tagger is not on this computer yet')
        paths = []
        for im in b.get('images') or []:
            if im.get('type') == 'input':
                root = os.path.realpath(folder_paths.get_input_directory())
                path = os.path.realpath(os.path.join(root, im.get('subfolder') or '', os.path.basename(im.get('filename') or '')))
                if not path.startswith(root + os.sep) or not path.lower().endswith(PICS):
                    raise ValueError('Not a picture in the input folder')
            else:
                path = _out_path(im.get('subfolder'), im.get('filename'))[1]
            if not os.path.exists(path):
                raise ValueError(os.path.basename(path) + ' is not there')
            paths.append(path)
        thr, cthr = float(b.get('threshold', 0.35)), float(b.get('character_threshold', 0.85))
        res = await asyncio.get_running_loop().run_in_executor(None, _wd_run, paths, thr, cthr)
        return web.json_response({'model': WD_REPO, 'results': res})
    except Exception as e:
        return web.json_response({'error': str(e) or e.__class__.__name__}, status=400)


@routes.post('/renderdeck/token')
async def set_token(request):
    """Save (or clear) the Civitai API key typed in the app. It is written next to this file and never sent back."""
    t = ((await request.json()).get('token') or '').strip()
    if t and not re.fullmatch(r'[A-Za-z0-9_\-]{16,128}', t):
        return web.json_response({'error': "That doesn't look like a Civitai API key"}, status=400)
    p = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'civitai_token.txt')
    if t:
        with open(p, 'w', encoding='utf-8') as f:
            f.write(t)
    elif os.path.exists(p):
        os.remove(p)
    return web.json_response({'token': bool(t)})


@routes.post('/renderdeck/cancel')
async def cancel(request):
    j = JOBS.get((await request.json()).get('id'))
    if j:
        j['cancel'] = True
    return web.json_response({'ok': bool(j)})


@routes.post('/renderdeck/upload')
async def upload(request):
    j = None
    try:
        kind = request.query.get('kind')
        name = _clean(request.query.get('name'))
        path = _target(kind, name)
        _room(path, int(request.query.get('size') or 0))
        j = _job(name=name, kind=kind, total=int(request.query.get('size') or 0), source='phone')
        j['status'] = 'uploading'
        reader = await request.multipart()
        field = await reader.next()
        while field is not None and field.name != 'file':
            field = await reader.next()
        if field is None:
            raise ValueError('No file came with the upload')
        tmp = path + '.part'
        with open(tmp, 'wb') as out:
            while True:
                chunk = await field.read_chunk(1 << 20)
                if not chunk:
                    break
                out.write(chunk)
                j['done'] += len(chunk)
        os.replace(tmp, path)
        j['status'] = 'done'
        return web.json_response(j)
    except Exception as e:
        if j:
            j['status'], j['error'] = 'failed', str(e)
            if os.path.exists(path + '.part'):
                os.remove(path + '.part')
        return web.json_response({'error': str(e)}, status=400)


CACHE_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'render_deck_cache.json')
_cache = None


def _sha256(path):
    import hashlib
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for block in iter(lambda: f.read(1 << 22), b''):
            h.update(block)
    return h.hexdigest()


@routes.get('/renderdeck/model_info')
async def model_info(request):
    """What Civitai knows about a file already on this computer, found by its SHA-256: trigger words, base model, title.
    The fingerprint and the answer are remembered in render_deck_cache.json, so each file is only read once."""
    global _cache
    import json
    try:
        kind, name = request.query.get('kind'), request.query.get('name') or ''
        if kind not in KINDS:
            raise ValueError('kind must be checkpoints or loras')
        path = folder_paths.get_full_path(kind, name)
        if not path:
            raise ValueError('No such file')
        if _cache is None:
            _cache = json.load(open(CACHE_FILE, encoding='utf-8')) if os.path.exists(CACHE_FILE) else {}
        st = os.stat(path)
        key = '%s|%s|%d|%d' % (kind, name, st.st_size, int(st.st_mtime))
        if key not in _cache:
            sha = await asyncio.get_running_loop().run_in_executor(None, _sha256, path)
            headers = {'Authorization': 'Bearer ' + _token()} if _token() else {}
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=30)) as s:
                async with s.get('https://civitai.com/api/v1/model-versions/by-hash/' + sha, headers=headers) as r:
                    if r.status == 404:
                        v = None
                    elif r.status == 200:
                        v = await r.json()
                    else:
                        raise ValueError('Civitai answered %d' % r.status)
            _cache[key] = {'found': bool(v), 'words': (v or {}).get('trainedWords') or [], 'base': (v or {}).get('baseModel', ''),
                           'title': ((v or {}).get('model') or {}).get('name', '')}
            json.dump(_cache, open(CACHE_FILE, 'w', encoding='utf-8'), indent=1)
        return web.json_response(_cache[key])
    except Exception as e:
        return web.json_response({'error': str(e)}, status=400)


# ---------- the renders on this computer: browse and delete from the phone ----------
TRASH = 'Deleted by Render Deck'  # deleted pictures are moved here inside the output folder, never erased
PICS = ('.png', '.jpg', '.jpeg', '.webp')
HIDDEN = 'Hidden'  # the app's Hidden mode saves into folders with this name, kept out of the normal renders list


def _pc():
    p = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'render_deck_pc.txt')
    name = open(p, encoding='utf-8').read().strip() if os.path.exists(p) else ''
    return re.sub(r'[<>:"/\\|?*\x00-\x1f]', '_', name or socket.gethostname()) or 'ComfyUI'


def _shared():
    """True when renders go into this computer's own subfolder and Delete is for real: the output folder is inside Dropbox, or
    render_deck_pc.txt names the subfolder (Jordan 2026-12-24: outputs moved out of Dropbox to a normal folder on Render; the apps'
    saved links say Output_Render/..., and a deleted clip must not linger in "Deleted by Render Deck")."""
    here = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'render_deck_pc.txt')
    if os.path.exists(here) and open(here, encoding='utf-8').read().strip():
        return True
    return 'dropbox' in os.path.realpath(folder_paths.get_output_directory()).lower().replace('\\', '/').split('/')


_save_path = folder_paths.get_save_image_path


def _save_path_per_pc(filename_prefix, output_dir, *a, **kw):
    """Saves into the output folder go into this computer's subfolder when the folder is shared (not previews in temp)."""
    try:
        same = os.path.normcase(os.path.realpath(output_dir)) == os.path.normcase(os.path.realpath(folder_paths.get_output_directory()))
        if same and _shared():
            pc = _pc()
            if not filename_prefix.replace('\\', '/').lower().startswith(pc.lower() + '/'):
                filename_prefix = pc + '/' + filename_prefix
    except Exception:
        pass
    return _save_path(filename_prefix, output_dir, *a, **kw)


folder_paths.get_save_image_path = _save_path_per_pc


VIDS = ('.mp4', '.webm', '.mov', '.latent', '.wav', '.flac', '.mp3')  # 🗑 H3 Deck's videos (and their saved endings) can be deleted too


def _out_path(subfolder, filename, vids=False):
    root = os.path.realpath(folder_paths.get_output_directory())
    path = os.path.realpath(os.path.join(root, subfolder or '', os.path.basename(filename or '')))
    if not path.startswith(root + os.sep) or not path.lower().endswith(PICS + (VIDS if vids else ())):
        raise ValueError('Not a picture in the output folder')
    return root, path


@routes.get('/renderdeck/images')
async def images(request):
    """Every picture in ComfyUI's output folder, newest first, a page at a time.
    hidden=1 lists only the app's Hidden renders (any folder named Hidden); otherwise they are always left out."""
    root = folder_paths.get_output_directory()
    found, hidden = [], request.query.get('hidden')
    for d, dirs, files in os.walk(root):
        dirs[:] = [x for x in dirs if x != TRASH and x not in (LIBRARY, OBJLIB) and not x.startswith('.')]
        sub = os.path.relpath(d, root).replace('\\', '/')
        for f in files:
            if f.lower().endswith(PICS):
                if (HIDDEN in sub.split('/')) != (hidden == '1'):
                    continue
                st = os.stat(os.path.join(d, f))
                found.append({'subfolder': '' if sub == '.' else sub, 'filename': f, 't': st.st_mtime, 'size': st.st_size})
    found.sort(key=lambda x: -x['t'])
    off, lim = int(request.query.get('offset', 0)), min(200, int(request.query.get('limit', 60)))
    return web.json_response({'total': len(found), 'images': found[off:off + lim], 'trash': TRASH, 'shared': _shared(), 'pc': _pc(), 'hidden': hidden})


@routes.get('/renderdeck/thumb')
async def thumb(request):
    """A small JPEG of an output picture, so the phone's grid loads fast; kept in ComfyUI's temp folder."""
    import hashlib
    from PIL import Image
    try:
        _, path = _out_path(request.query.get('subfolder'), request.query.get('filename'))
        st = os.stat(path)
        cache = os.path.join(folder_paths.get_temp_directory(), 'render_deck_thumbs')
        os.makedirs(cache, exist_ok=True)
        size = max(64, min(1600, int(request.query.get('size') or 360)))  # 🧍 the Character Creator's viewer asks for 900
        tp = os.path.join(cache, hashlib.sha1(('%s|%d' % (path, st.st_mtime) + ('' if size == 360 else '|%d' % size) + '|w').encode()).hexdigest() + '.jpg')
        if not os.path.exists(tp):
            def make():
                with Image.open(path) as im:
                    # a see-through picture goes on white first: shrinking RGBA blackens the clear parts, and a JPEG then shows them as a black box
                    if im.mode in ('RGBA', 'LA', 'P'):
                        im = im.convert('RGBA'); bg = Image.new('RGB', im.size, (255, 255, 255)); bg.paste(im, mask=im.split()[3]); im = bg
                    im.thumbnail((size, size))
                    im.convert('RGB').save(tp, 'JPEG', quality=80)
            await asyncio.get_running_loop().run_in_executor(None, make)
        return web.FileResponse(tp, headers={'Cache-Control': 'max-age=86400'})
    except Exception as e:
        return web.json_response({'error': str(e)}, status=404)


@routes.post('/renderdeck/delete')
async def delete(request):
    """Move pictures into the "Deleted by Render Deck" folder (same subfolders), so a slip can be undone on the computer.
    With render_deck_pc.txt (or a shared Dropbox output folder) they are deleted for real."""
    items, moved, shared = (await request.json()).get('items', []), 0, _shared()
    for it in items:
        try:
            root, path = _out_path(it.get('subfolder'), it.get('filename'), vids=True)
            if shared:
                os.remove(path)
                moved += 1
                continue
            dest_dir = os.path.join(root, TRASH, it.get('subfolder') or '')
            os.makedirs(dest_dir, exist_ok=True)
            dest = os.path.join(dest_dir, os.path.basename(path))
            if os.path.exists(dest):
                b, e = os.path.splitext(dest)
                dest = '%s_%d%s' % (b, int(time.time()), e)
            shutil.move(path, dest)
            moved += 1
        except Exception:
            pass
    return web.json_response({'moved': moved})



# ---------- 🧹 H3 Deck Start fresh: its traces on this computer (Jordan 2026-11-17: "when I have a reset ... I want the traces of it gone") ----------
# Every output folder named H3Deck or H3Film, up to two folders down (H3Deck, Output_Main/H3Deck, Output_Main/Hidden/H3Deck),
# plus the ⚡ scrub copies in user/render_deck_h3proxy. In a shared Dropbox output folder they are deleted for real (both computers'
# folders, since both are in it; Dropbox's Deleted files can bring them back for a while), otherwise moved into "Deleted by Render Deck".
# {dry: true} only counts. Pictures and renders of Render Deck itself, the input folder and models are never touched.
H3_DIRS = ('H3Deck', 'H3Film')


def _h3_dirs():
    root = os.path.realpath(folder_paths.get_output_directory())
    found = []
    for d, dirs, files in os.walk(root):
        rel = os.path.relpath(d, root)
        depth = 0 if rel == '.' else rel.count(os.sep) + 1
        keep = []
        for x in dirs:
            if x in H3_DIRS:
                found.append(os.path.join(d, x))
            elif depth < 2 and x != TRASH and x not in (LIBRARY, OBJLIB) and not x.startswith('.'):
                keep.append(x)
        dirs[:] = keep
    return root, found


def _tree_size(d):
    n = b = 0
    for dd, _, files in os.walk(d):
        for f in files:
            try:
                b += os.path.getsize(os.path.join(dd, f)); n += 1
            except OSError:
                pass
    return n, b


@routes.post('/renderdeck/h3wipe')
async def h3wipe(request):
    try:
        body = await request.json()
    except Exception:
        body = {}
    dry, shared = bool(body.get('dry')), _shared()

    def run():
        root, dirs = _h3_dirs()
        files = size = 0
        for d in dirs:
            n, b = _tree_size(d)
            files += n; size += b
        px = [os.path.join(PX_DIR, f) for f in (os.listdir(PX_DIR) if os.path.isdir(PX_DIR) else []) if f.lower().endswith('.mp4')]
        sf = [os.path.join(ST_DIR, f) for f in (os.listdir(ST_DIR) if os.path.isdir(ST_DIR) else []) if f.lower().endswith('.h3s')]  # 🎞 scrub frames too
        if dry:
            return {'files': files, 'bytes': size, 'copies': len(px), 'shared': shared, 'pc': _pc()}
        gone = 0
        for d in dirs:
            try:
                if shared:
                    shutil.rmtree(d, ignore_errors=True)
                else:
                    dest = os.path.join(root, TRASH, os.path.relpath(d, root))
                    if os.path.exists(dest):
                        dest += '_%d' % int(time.time())
                    os.makedirs(os.path.dirname(dest), exist_ok=True)
                    shutil.move(d, dest)
                gone += 1
            except Exception:
                pass
        for f in px + sf:
            try:
                os.remove(f)
            except OSError:
                pass
        return {'files': files, 'bytes': size, 'copies': len(px), 'dirs': gone, 'shared': shared, 'pc': _pc()}
    return web.json_response(await asyncio.get_running_loop().run_in_executor(None, run))

# ---------- 🗑 Reel: a cancelled take leaves nothing behind (Jordan 2026-11-26: "canceled jobs to be deleted rather than saved so we can save space") ----------
# dirs = output subfolders like Output_Render/H3Deck/h3_202611261428_llcq. Only a take's own folder: the last part must look like h3_...,
# right inside a folder named H3Deck, inside the output folder (never a ✨ hqctx_ chain folder, never the trash). Shared Dropbox output:
# deleted for real (Dropbox's Deleted files can bring it back for a while); otherwise moved into "Deleted by Render Deck".
H3_TAKE = re.compile(r'^h3_[A-Za-z0-9_-]+$')


@routes.post('/renderdeck/h3drop')
async def h3drop(request):
    try:
        body = await request.json()
    except Exception:
        body = {}
    dirs, shared = [str(d) for d in (body.get('dirs') or [])][:50], _shared()

    def run():
        root = os.path.realpath(folder_paths.get_output_directory())
        gone = files = 0
        for sub in dirs:
            try:
                parts = [x for x in sub.replace('\\', '/').split('/') if x]
                if len(parts) < 2 or parts[-2] != 'H3Deck' or not H3_TAKE.match(parts[-1]) or TRASH in parts or '..' in parts:
                    continue
                d = os.path.realpath(os.path.join(root, *parts))
                if not d.startswith(root + os.sep) or not os.path.isdir(d):
                    continue
                n, _ = _tree_size(d)
                if shared:
                    shutil.rmtree(d, ignore_errors=True)
                else:
                    dest = os.path.join(root, TRASH, os.path.relpath(d, root))
                    if os.path.exists(dest):
                        dest += '_%d' % int(time.time())
                    os.makedirs(os.path.dirname(dest), exist_ok=True)
                    shutil.move(d, dest)
                gone += 1
                files += n
            except Exception:
                pass
        return {'dropped': gone, 'files': files, 'shared': shared}
    return web.json_response(await asyncio.get_running_loop().run_in_executor(None, run))

# ---------- 📚 Character Library: a finished Character Creator character kept for later (Jordan 2026-10-27) ----------
# One folder per character in the shared output folder (Character Library/<name>, or Hidden/Character Library/<name>):
# her see-through angles named by height and turn (eye_000.png, a_little_high_022.5.png …) and character.json with her
# LoRA, its trigger word, the model and style it goes with, the prompt start, and what the 3D viewer needs (heights,
# body size, lens). The renders browser leaves these folders out.
# 🪑 Objects from the Object Creator (Jordan 2026-10-27) are kept the same way, in Object Library/<name> with object.json.
LIBRARY = 'Character Library'
OBJLIB = 'Object Library'
LIB_RINGS = {0: 'low', 1: 'eye', 2: 'high', 3: 'a_little_high', 4: 'a_little_low'}


def _lib_root(hidden, kind=None):
    top = OBJLIB if kind == 'obj' else LIBRARY
    return os.path.join(folder_paths.get_output_directory(), *((HIDDEN, top) if hidden else (top,)))


def _lib_meta(kind):
    return 'object.json' if kind == 'obj' else 'character.json'


def _lib_name(n):
    return re.sub(r'[^\w\- ]+', '', str(n or '')).strip()[:60] or 'Character'


@routes.get('/renderdeck/library')
async def library(request):
    hidden, kind = request.query.get('hidden') == '1', request.query.get('kind')
    root, out = _lib_root(hidden, kind), []
    if os.path.isdir(root):
        for d in sorted(os.listdir(root), key=str.lower):
            f = os.path.join(root, d, _lib_meta(kind))
            try:
                with open(f, encoding='utf-8') as fh:
                    c = json.load(fh)
            except Exception:
                continue
            c['subfolder'] = os.path.relpath(os.path.join(root, d), folder_paths.get_output_directory()).replace('\\', '/')
            out.append(c)
    return web.json_response({'library': 1, 'kinds': ['char', 'obj'], ('objects' if kind == 'obj' else 'characters'): out})


@routes.post('/renderdeck/library/save')
async def library_save(request):
    """{name, hidden, kind, meta:{…}, pics:[{ring, i, mid, filename, subfolder}]}: her angles copied as they are (see-through)"""
    b = await request.json()
    name, kind = _lib_name(b.get('name')), b.get('kind')
    meta_f = _lib_meta(kind)
    d = os.path.join(_lib_root(bool(b.get('hidden')), kind), name)
    views, gone = [], []
    for p in b.get('pics') or []:
        try:
            _, src = _out_path(p.get('subfolder'), p.get('filename'))
            if not os.path.exists(src):
                raise ValueError
        except Exception:
            gone.append(p.get('filename', '?'))
            continue
        deg = (int(p.get('i', 0)) * 2 + (1 if p.get('mid') else 0)) * 22.5
        views.append(dict(ring=int(p.get('ring', 1)), i=int(p.get('i', 0)), mid=bool(p.get('mid')), src=src,
                          file='%s_%s.png' % (LIB_RINGS.get(int(p.get('ring', 1)), 'r%s' % p.get('ring')), ('%03d' % deg) if deg == int(deg) else '%05.1f' % deg)))
    if gone:
        return web.json_response({'error': "%d of her angles aren't in this computer's output folder yet: %s" % (len(gone), ', '.join(gone[:3]))}, status=400)
    if not views:
        return web.json_response({'error': 'no angles to save'}, status=400)

    def write():
        os.makedirs(d, exist_ok=True)
        keep = {v['file'] for v in views} | {meta_f}
        for f in os.listdir(d):
            if f not in keep and f.lower().endswith(PICS):
                os.remove(os.path.join(d, f))
        for v in views:
            if os.path.normcase(os.path.abspath(v['src'])) != os.path.normcase(os.path.abspath(os.path.join(d, v['file']))):
                shutil.copyfile(v['src'], os.path.join(d, v['file']))
        meta = dict(b.get('meta') or {}, name=str(b.get('name') or name), saved=time.time(),
                    views=[{k: v[k] for k in ('ring', 'i', 'mid', 'file')} for v in views])
        tmp = os.path.join(d, meta_f + '.tmp')
        with open(tmp, 'w', encoding='utf-8') as fh:
            json.dump(meta, fh, indent=1)
        os.replace(tmp, os.path.join(d, meta_f))
    await asyncio.to_thread(write)
    return web.json_response({'ok': True, 'n': len(views), 'subfolder': os.path.relpath(d, folder_paths.get_output_directory()).replace('\\', '/')})


@routes.post('/renderdeck/library/delete')
async def library_delete(request):
    """Takes a character out of the library (her folder goes; in Dropbox, Deleted files can bring it back). Her LoRA stays."""
    b = await request.json()
    d = os.path.join(_lib_root(bool(b.get('hidden')), b.get('kind')), _lib_name(b.get('name')))
    if not os.path.exists(os.path.join(d, _lib_meta(b.get('kind')))):
        return web.json_response({'error': 'not in the library'}, status=404)
    await asyncio.to_thread(shutil.rmtree, d)
    return web.json_response({'ok': True})


# ---------- 🎬 Scenes: the Scene tab's saved 3D layouts (Jordan 2026-10-27), one JSON file each in Scenes/ of the shared output
# (Hidden/Scenes). A scene keeps references to Character Library characters (their folder), never copies, so re-saving a
# character changes her in every scene, as Maya's references do.
def _scene_dir(hidden):
    return os.path.join(folder_paths.get_output_directory(), *((HIDDEN, 'Scenes') if hidden else ('Scenes',)))


def _scene_file(hidden, sid):
    sid = re.sub(r'[^\w\-]+', '', str(sid or ''))[:40]
    if not sid:
        raise ValueError('no scene id')
    return os.path.join(_scene_dir(hidden), sid + '.json')


@routes.get('/renderdeck/scenes')
async def scenes(request):
    d, out = _scene_dir(request.query.get('hidden') == '1'), []
    if os.path.isdir(d):
        for f in os.listdir(d):
            if f.endswith('.json'):
                try:
                    with open(os.path.join(d, f), encoding='utf-8') as fh:
                        out.append(json.load(fh))
                except Exception:
                    pass
    return web.json_response({'scenes': sorted(out, key=lambda x: -float(x.get('saved') or 0))})


@routes.post('/renderdeck/scenes/save')
async def scenes_save(request):
    b = await request.json()
    sc = b.get('scene') or {}
    try:
        f = _scene_file(bool(b.get('hidden')), sc.get('id'))
    except ValueError as e:
        return web.json_response({'error': str(e)}, status=400)
    os.makedirs(os.path.dirname(f), exist_ok=True)
    with open(f + '.tmp', 'w', encoding='utf-8') as fh:
        json.dump(sc, fh, indent=1)
    os.replace(f + '.tmp', f)
    return web.json_response({'ok': True})


@routes.post('/renderdeck/scenes/delete')
async def scenes_delete(request):
    b = await request.json()
    try:
        f = _scene_file(bool(b.get('hidden')), b.get('id'))
    except ValueError as e:
        return web.json_response({'error': str(e)}, status=400)
    if os.path.exists(f):
        os.remove(f)
    return web.json_response({'ok': True})


# ---------- sync: copy the models and LoRAs another of your computers has onto this one ----------
def _models():
    return {k: [{'name': n.replace('\\', '/'), 'size': os.path.getsize(folder_paths.get_full_path(k, n))}
                for n in folder_paths.get_filename_list(k) if n.lower().endswith('.safetensors')] for k in KINDS if k in folder_paths.folder_names_and_paths}  # an older ComfyUI has no geometry_estimation


@routes.get('/renderdeck/models')
async def models(request):
    return web.json_response(_models())


@routes.get('/renderdeck/file')
async def model_file(request):
    """Send one model or LoRA file. Only names ComfyUI itself lists are served, so nothing outside the models folders."""
    kind, name = request.query.get('kind'), request.query.get('name') or ''
    listed = {n.replace('\\', '/'): n for n in folder_paths.get_filename_list(kind)} if kind in KINDS and kind in folder_paths.folder_names_and_paths else {}
    if name not in listed or not name.lower().endswith('.safetensors'):
        return web.json_response({'error': 'No such model'}, status=404)
    path = folder_paths.get_full_path(kind, listed[name])
    resp = web.StreamResponse(headers={'Content-Type': 'application/octet-stream', 'Content-Length': str(os.path.getsize(path))})
    await resp.prepare(request)
    loop = asyncio.get_running_loop()
    started, sent = time.time(), 0
    with open(path, 'rb') as f:  # not FileResponse: on Windows its sendfile sends nothing for files over 2 GB, and checkpoints are bigger
        while chunk := await loop.run_in_executor(None, f.read, 1 << 20):
            await resp.write(chunk)
            sent += len(chunk)
            await _pace(started, sent)  # held to the picked speed, whichever computer's helper is the newer one
    return resp


def _sync_path(kind, rel):
    """Where a copied file goes: the same subfolder it has on the other computer, cleaned part by part."""
    parts = [re.sub(r'[<>:"|?*\x00-\x1f]', '_', p).strip() for p in rel.split('/')]
    if any(p in ('', '.', '..') for p in parts):
        raise ValueError('Bad file name ' + rel)
    parts[-1] = _clean(parts[-1])
    return os.path.join(_folder(kind), *parts)


async def _sync_run(todo):
    global _SYNC_LOCK
    _SYNC_LOCK = _SYNC_LOCK or asyncio.Lock()
    async with _SYNC_LOCK:  # one file at a time, even when two syncs were asked for, so the network and the disk aren't split
        await _sync_files(todo)


async def _sync_files(todo):
    for j, url, path in todo:
        if j.get('cancel'):
            j['status'], j['error'] = 'failed', 'Stopped'
            continue
        if os.path.exists(path):  # added some other way while this one waited
            j['status'] = 'done'
            continue
        os.makedirs(os.path.dirname(path), exist_ok=True)
        await _download(j, url, path, retries=0)  # copies between computers keep their own 30-minute wait after a failure


@routes.post('/renderdeck/sync')
async def sync(request):
    try:
        body = await request.json()
        src, only = (body.get('source') or '').strip().rstrip('/'), body.get('only') or ''
        names = {os.path.basename(str(n)).lower() for n in (body.get('names') or [])}  # just these LoRAs (a fresh add, sent on at once)
        kinds = [k for k in (body.get('kinds') or SYNC_KINDS) if k in SYNC_KINDS]  # a video-only computer is sent LoRAs only
        u = urlparse(src)
        if u.scheme != 'https' or not (u.hostname or '').lower().endswith('.ts.net'):
            raise ValueError('Sync only works with your computers\' Tailscale https addresses')
        who = u.hostname.split('.')[0]
        try:
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=10)) as s:
                async with s.get(src + '/renderdeck/models') as r:
                    if r.status == 404:
                        raise ValueError(who + ' needs the newest Render Deck helper: copy it there and restart ComfyUI')
                    theirs = await r.json()
        except (aiohttp.ClientError, asyncio.TimeoutError):
            return web.json_response({'error': who + " can't be reached. Is it on, with ComfyUI running?", 'offline': True}, status=502)
        mine = _models()
        busy = {(j['kind'], j['name'].lower()) for j in JOBS.values() if j['status'] not in ('done', 'failed')}
        todo, skipped = [], []
        want = (lambda k, n: _qwen(k, n)) if only == 'qwen' else (lambda k, n: k == 'loras' and os.path.basename(n).lower() in names
                                                                   and n.lower().endswith('.safetensors')) if names else _synced
        for kind in (KINDS if only == 'qwen' else ('loras',) if names else kinds):
            if kind not in mine:
                continue
            have = {os.path.basename(m['name']).lower() for m in mine[kind]}  # same file name in any subfolder counts as having it
            for m in theirs.get(kind, []):
                name = os.path.basename(m['name'])
                if name.lower() in have or (kind, name.lower()) in busy or not want(kind, m['name']):
                    continue
                try:
                    path = _sync_path(kind, m['name'])
                except ValueError:
                    skipped.append(m['name'])
                    continue
                j = _job(name=name, kind=kind, total=int(m.get('size') or 0), source=who, title=name)
                j['status'] = 'queued'
                todo.append((j, src + '/renderdeck/file?kind=' + kind + '&name=' + quote(m['name']), path))
        need = sum(j['total'] for j, _, _ in todo)
        free = shutil.disk_usage(_folder('checkpoints')).free
        if only and need > free - 2 * 1024**3:
            for j, _, _ in todo:
                j['status'], j['error'] = 'failed', 'Not enough disk space'
            return web.json_response({'error': 'Not enough disk space: the Qwen files need %.1f GB and %s has %.1f GB free' % (need / 1024**3, 'this computer', free / 1024**3)}, status=400)
        if todo:
            asyncio.ensure_future(_sync_run(todo))
        return web.json_response({'from': who, 'queued': [j['name'] for j, _, _ in todo], 'bytes': need,
                                  'room': need <= free - 2 * 1024**3, 'skipped': skipped})
    except Exception as e:
        return web.json_response({'error': str(e)}, status=400)


# ---------- the render farm: one queue that hands renders to whichever of your computers is free ----------
# The phone adds renders here (on the computer that is always on) and can then close. Every couple of seconds this
# looks at each computer's ComfyUI; one with nothing to do gets the next render it can run. A computer missing a
# checkpoint or LoRA is asked to copy it from another (the sync above, one file at a time, at the picked speed, and only
# when Tailscale reaches the other computer directly, not through a relay). The queue is saved to render_deck_farm.json, so it
# survives a restart.
FARM_FILE = _state('render_deck_farm.json')
FARM = {'pcs': [], 'off': [], 'video': [], 'jobs': [], 'done': []}  # pcs: [{url, name}]; jobs: waiting/sent/running; done: finished or failed, newest last
# video: computers that only make videos (Jordan 2026-11-02: Main keeps just the MiniMax H3 stack, its games need the disk).
# They take only video jobs, and the model sharing never copies checkpoints or LoRAs to them.
VIDEO_NODES = re.compile(r'MiniMax|SaveVideo|VHS_VideoCombine|CreateVideo|SaveWEBM|SaveAnimated', re.I)


def _is_video(graph):
    return any(isinstance(n, dict) and VIDEO_NODES.search(str(n.get('class_type') or '')) for n in (graph or {}).values())
PCSTATE = {}  # url -> {online, running, pending, oi, oi_at, models, synced_at, copies, why}
_farm_task = None
_farm_wake = None


def _farm_load():
    try:
        with open(FARM_FILE, encoding='utf-8') as f:
            FARM.update(json.load(f))
    except (OSError, ValueError):
        pass


def _farm_save():
    try:
        tmp = FARM_FILE + '.tmp'
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump(FARM, f)
        os.replace(tmp, FARM_FILE)
    except OSError:
        pass


def _tailnet(url):
    u = urlparse(url or '')
    if u.scheme != 'https' or not (u.hostname or '').lower().endswith('.ts.net'):
        raise ValueError('Computers are reached by their Tailscale https addresses')
    return url.strip().rstrip('/')


def _st(url):
    return PCSTATE.setdefault(url, {'online': False, 'running': [], 'pending': [], 'oi': None, 'oi_at': 0, 'models': None,
                                    'lists_at': 0, 'synced_at': time.time(), 'copies': [], 'why': '', 'asked': 0})


def _combo(spec):
    if not spec:
        return []
    if isinstance(spec[0], list):
        return spec[0]
    if spec[0] == 'COMBO' and len(spec) > 1 and isinstance(spec[1], dict):
        return spec[1].get('options') or []
    return []


def _base(name):
    return re.split(r'[\\/]', str(name))[-1]


LOADERS = {('CheckpointLoaderSimple', 'ckpt_name'): 'checkpoints', ('LoraLoader', 'lora_name'): 'loras'}


def _fit(url, job):
    """Can this computer run the job? (its own copy of the graph with file names matched, models it lacks, why not)"""
    graph = json.loads(json.dumps(job['graph']))
    if job.get('pin') and url != job['pin']:
        return None, [], 'only ' + job['pin'] + ' runs this one'  # Qwen renders: never moved, never a reason to copy models
    if url == job['home']:
        return graph, [], ''  # built from this computer's own lists
    oi = _st(url)['oi']
    if not oi:
        return None, [], 'not connected'
    missing, why = [], ''
    for n in graph.values():
        d = oi.get(n.get('class_type'))
        if not d:
            why = 'has no ' + str(n.get('class_type')) + ' node'
            continue
        inp = d.get('input') or {}
        for k, v in list((n.get('inputs') or {}).items()):
            if not isinstance(v, str) or (n['class_type'] == 'LoadImage' and k == 'image'):
                continue
            spec = (inp.get('required') or {}).get(k) or (inp.get('optional') or {}).get(k)
            opts = _combo(spec)
            if v in opts or not opts and not (spec and (isinstance(spec[0], list) or spec[0] == 'COMBO')):
                continue  # not a list of files, or the file is there (an empty list means it has none of them, like no ControlNets)
            same = next((o for o in opts if _base(o).lower() == _base(v).lower()), None)
            if same:
                n['inputs'][k] = same
                continue
            kind = LOADERS.get((n['class_type'], k))
            if kind and v.lower().endswith('.safetensors'):
                missing.append({'kind': kind, 'name': _base(v)})
            else:
                why = 'has no ' + _base(v)
    return graph, missing, why


async def _get(s, url, timeout=6):
    async with s.get(url, timeout=aiohttp.ClientTimeout(total=timeout)) as r:
        if r.status != 200:
            raise aiohttp.ClientError(str(r.status))
        return await r.json(content_type=None)


async def _post(s, url, body, timeout=30):
    async with s.post(url, json=body, timeout=aiohttp.ClientTimeout(total=timeout)) as r:
        return r.status, await r.json(content_type=None)


async def _look(s, url):
    st = _st(url)
    try:
        q = await _get(s, url + '/queue')
        st['running'] = [x[1] for x in q.get('queue_running', [])]
        st['pending'] = [x[1] for x in q.get('queue_pending', [])]
        if not st['oi'] or time.time() - st['oi_at'] > 600:
            st['oi'] = await _get(s, url + '/object_info', 30)
            st['oi_at'] = time.time()
        elif time.time() - st['lists_at'] > 30:  # new models show up in the loader lists
            for node in ('CheckpointLoaderSimple', 'LoraLoader'):
                st['oi'][node] = (await _get(s, url + '/object_info/' + node)).get(node) or st['oi'].get(node)
            st['lists_at'] = time.time()
        st['online'] = True  # (no new compare when it comes back: a WiFi drop would start the copies again)
    except Exception:
        st['online'] = False
    if st['online']:
        try:
            jl = await _get(s, url + '/renderdeck/jobs')
            st['training'] = bool(jl.get('training'))
        except Exception:
            jl = None
    if st['online'] and jl is not None:
        _fresh_loras(url, jl.get('jobs', []))
    if st['online'] and st['copies'] and jl is not None:
        try:
            jobs = jl.get('jobs', [])
            before = len(st['copies'])
            st['copies'] = [{'name': x['name'], 'done': x.get('done', 0), 'total': x.get('total', 0)}
                            for x in jobs if x.get('source') and x.get('status') not in ('done', 'failed')]
            if len(st['copies']) < before:
                st['lists_at'] = 0
        except Exception:
            pass


def _fresh_loras(url, jobs):
    """A LoRA just added on one computer (⬇ Add a LoRA: a Civitai / Hugging Face link or a file from the phone, in any app) is
    noted in FARM['lpush'] so the farm sends it on to every other computer at once, instead of waiting for the half-hourly compare.
    Copies between the computers have the other computer's name as their source, so they are never sent back."""
    seen = _st(url).setdefault('lseen', set())
    for x in jobs:
        src = str(x.get('source') or '')
        if x.get('kind') != 'loras' or x.get('status') != 'done' or x.get('id') in seen or not (src == 'phone' or src.startswith('http')):
            continue
        seen.add(x.get('id'))
        name = os.path.basename(str(x.get('name') or ''))
        if name and not any(p['name'].lower() == name.lower() for p in FARM.setdefault('lpush', [])):
            FARM['lpush'].append({'name': name, 'src': url, 'got': [url], 't': time.time()})
            _farm_save()


async def _push_loras(s, on):
    """Send each freshly added LoRA to the computers that are on and don't have it yet; one that is off gets it when it comes back
    (kept for two weeks). Video-only computers get LoRAs too."""
    left = []
    for p in FARM.get('lpush') or []:
        if time.time() - p.get('t', 0) > 14 * 86400:
            continue
        for dst in on:
            if dst in p['got'] or not _st(p['src'])['online']:
                continue
            try:
                status, j = await _post(s, dst + '/renderdeck/sync', {'source': p['src'], 'names': [p['name']]})
            except Exception:
                continue
            if status == 200 and not j.get('error'):
                p['got'].append(dst)
                if j.get('queued'):
                    _st(dst)['copies'] += [{'name': n, 'done': 0, 'total': 0} for n in j['queued']]
                    _st(dst)['lists_at'] = 0
        if any(u not in p['got'] for u in [q['url'] for q in FARM['pcs']]):
            left.append(p)
    if left != (FARM.get('lpush') or []):
        FARM['lpush'] = left
        _farm_save()


_DIRECT = {}  # host -> (checked at, direct?)


async def _direct(url):
    """True unless Tailscale says the way to that computer goes through a relay (then copies would use the internet upload)."""
    host = urlparse(url).hostname or ''
    at, ok = _DIRECT.get(host, (0, True))
    if time.time() - at < 600:
        return ok
    exe = shutil.which('tailscale') or r'C:\Program Files\Tailscale\tailscale.exe'
    try:
        p = await asyncio.create_subprocess_exec(exe, 'ping', '-c', '3', '--timeout', '3s', host.split('.')[0],
                                                 stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
        out = (await asyncio.wait_for(p.communicate(), 20))[0].decode(errors='replace')
        ok = 'via DERP' not in out or 'via ' in out.replace('via DERP', '')  # a direct answer after a relayed one counts
    except Exception:
        ok = True  # no tailscale command here: the picked speed still holds
    _DIRECT[host] = (time.time(), ok)
    return ok


async def _sync_pair(s, dst, src, kinds=None):
    if not (await _direct(src) and await _direct(dst)):
        return  # relayed: a big copy would go out through the internet connection
    try:
        status, j = await _post(s, dst + '/renderdeck/sync', dict({'source': src}, **({'kinds': kinds} if kinds else {})))
        if status == 200 and j.get('queued'):
            _st(dst)['copies'] += [{'name': n, 'done': 0, 'total': 0} for n in j['queued']]
            _st(dst)['lists_at'] = 0
    except Exception:
        pass


async def _copy_pictures(s, graph, home, url, key, srcs=None):
    for nid, n in graph.items():
        if n.get('class_type') != 'LoadImage':
            continue
        src = (srcs or {}).get(nid) or home  # a step's picture comes from whichever computer made the step before it
        if src == url:
            continue
        name, kind = n['inputs']['image'], 'input'
        if name.endswith(' [output]'):
            name, kind = name[:-9], 'output'
        sub, _, file = name.rpartition('/')
        async with s.get(src + '/view', params={'filename': file, 'subfolder': sub, 'type': kind}) as r:
            if r.status != 200:
                raise ValueError('could not get the picture ' + file)
            data = await r.read()
        form = aiohttp.FormData()
        form.add_field('image', data, filename='rd-' + key + '-' + file)
        form.add_field('overwrite', 'true')
        form.add_field('type', 'input')
        async with s.post(url + '/upload/image', data=form) as r:
            u = await r.json(content_type=None)
        n['inputs']['image'] = (u['subfolder'] + '/' if u.get('subfolder') else '') + u['name']


def _finish(job, status, **kw):
    job.update(kw, state=status, t_done=time.time())
    FARM['jobs'] = [j for j in FARM['jobs'] if j is not job]
    job.pop('graph', None)
    FARM['done'] = (FARM['done'] + [job])[-200:]


_last_compare = time.time() - 1800 + 120  # the first compare two minutes after the helper starts


async def _farm_round(s):
    pcs = [p['url'] for p in FARM['pcs']]
    await asyncio.gather(*[_look(s, u) for u in pcs])
    changed = False
    # what came back from renders already handed out
    for job in list(FARM['jobs']):
        if job['state'] not in ('sent', 'running'):
            continue
        st = _st(job['srv'])
        if not st['online']:
            continue
        if job['id'] in st['running']:
            if job['state'] != 'running':
                job['state'], changed = 'running', True
            continue
        if job['id'] in st['pending']:
            continue
        try:
            h = (await _get(s, job['srv'] + '/history/' + job['id'])).get(job['id'])
        except Exception:
            continue
        if h and (h.get('status') or {}).get('completed'):
            imgs = [i for o in (h.get('outputs') or {}).values() for i in o.get('images', []) if i.get('type') == 'output']
            _finish(job, 'done', images=imgs)
        elif h and (h.get('status') or {}).get('status_str') == 'error':
            msg = next((m[1].get('exception_message') for m in (h['status'].get('messages') or []) if m[0] == 'execution_error'), '')
            _finish(job, 'failed', error=msg or 'ComfyUI hit an error while rendering')
        elif not h and time.time() - job.get('t_sent', 0) > 15:
            if job.get('resent'):
                _finish(job, 'failed', error='It disappeared from ' + job['srv'] + "'s queue twice")
            else:  # ComfyUI restarted and forgot it, or it was cancelled there: send it again once
                job.update(state='waiting', resent=True)
        else:
            continue
        changed = True
    # chained jobs (🧊 Make 3D: MiniMax moves, then the angles made from their frames): a job waits until the jobs it comes
    # after are done, then its pictures become their output pictures, fetched from whichever computer made them
    done = {j['key']: j for j in FARM['done']}
    for job in list(FARM['jobs']):
        if job['state'] != 'waiting' or not job.get('after'):
            continue
        deps = [done.get(k) for k in job['after']]
        if any(k in done and done[k]['state'] != 'done' for k in job['after']) or any(
                d is None and not any(j['key'] == k for j in FARM['jobs']) for d, k in zip(deps, job['after'])):
            _finish(job, 'failed', error='a step before it failed or was cancelled')
            changed = True
            continue
        if any(d is None for d in deps):
            continue
        srcs = {}
        for nid, (k, i) in (job.get('use') or {}).items():
            imgs = done[k].get('images') or []
            if not (0 <= i < len(imgs)) or nid not in job['graph']:
                _finish(job, 'failed', error='a step before it came back without the picture it needs')
                break
            im = imgs[i]
            job['graph'][nid]['inputs']['image'] = (im['subfolder'] + '/' if im.get('subfolder') else '') + im['filename'] + ' [output]'
            srcs[nid] = done[k]['srv']
        else:
            job['srcs'], job['after'] = srcs, []
        changed = True
    # free computers take the next render they can run
    for u in pcs:
        st = _st(u)
        st['why'] = ''
        if not st['online'] or u in FARM['off'] or st['running'] or st['pending']:
            continue
        if st.get('training') or AUTO_TRAINING['pc'] and _tailnet(AUTO_TRAINING['pc']) == u:
            st['why'] = 'training a LoRA'
            continue
        for job in FARM['jobs']:
            if job['state'] != 'waiting' or job.get('after'):
                continue
            if u in FARM['video'] and not _is_video(job.get('graph')):
                continue  # a picture job: video-only computers leave it for the others
            graph, missing, why = _fit(u, job)
            if missing and not why and u not in FARM['video'] and time.time() - st['asked'] > 1800:  # at most every half hour, so a failed copy doesn't start again at once
                st['asked'] = time.time()
                await _sync_pair(s, u, job['home'])
            if graph is None or missing or why:
                st['why'] = why or ('copying ' + ', '.join(m['name'] for m in missing) if missing else '')
                continue
            try:
                if u != job['home'] or job.get('srcs'):
                    await _copy_pictures(s, graph, job['home'], u, job['key'], job.get('srcs'))
                status, j = await _post(s, u + '/prompt', {'prompt': graph, 'client_id': job.get('client_id') or 'renderdeck-farm'})
            except Exception as e:
                st['why'] = 'could not send: ' + str(e)
                break
            if status != 200 or j.get('error'):
                err = j.get('error') or {}
                _finish(job, 'failed', error=(err.get('message') if isinstance(err, dict) else str(err)) or 'ComfyUI refused the graph',
                        node_errors=j.get('node_errors'), srv=u)
            else:
                job.update(state='sent', srv=u, id=j['prompt_id'], t_sent=time.time())
                st['pending'] = [j['prompt_id']]
            changed = True
            break
    # Every half hour (and soon after the helper starts) each computer copies the models and LoRAs the other has and it
    # lacks, one file at a time, at the picked speed, only over a direct Tailscale link. Off in ⚙ › Model downloads:
    # then copies only start when a render needs a model (above) or from the app's Check now. (A timed compare restarted
    # after each WiFi drop was the suspect when the house WiFi kept dropping on 2026-10-18, before the router fix.)
    global _last_compare
    on = [u for u in pcs if _st(u)['online']]
    if FARM.get('lpush'):
        await _push_loras(s, on)
    if (_auto_sync() and len(on) > 1 and time.time() - _last_compare > 1800
            and not any(_st(u)['copies'] for u in pcs)):
        _last_compare = time.time()
        for dst in on:
            for src in on:
                if src != dst:
                    await _sync_pair(s, dst, src, ['loras'] if dst in FARM['video'] else None)  # a video-only computer still gets every LoRA
    if changed:
        _farm_save()


async def _farm_loop():
    global _farm_wake
    _farm_wake = asyncio.Event()
    async with aiohttp.ClientSession() as s:
        while True:
            try:
                await _farm_round(s)
            except Exception as e:
                print('[Render Deck farm]', e)
            busy = FARM['jobs'] or any(_st(p['url'])['copies'] for p in FARM['pcs'])
            try:
                await asyncio.wait_for(_farm_wake.wait(), 1.5 if busy else 30)
            except asyncio.TimeoutError:
                pass
            _farm_wake.clear()


def _farm_start():
    global _farm_task
    if _farm_task is None or _farm_task.done():
        _farm_load()
        _farm_task = asyncio.ensure_future(_farm_loop())
    elif _farm_wake:
        _farm_wake.set()


def _farm_pcs(body):
    if 'pcs' in body:
        pcs = []
        for p in body['pcs']:
            url = _tailnet(p.get('url'))
            if not any(x['url'] == url for x in pcs):
                pcs.append({'url': url, 'name': str(p.get('name') or url)[:40]})
        FARM['pcs'] = pcs
    if 'off' in body:
        FARM['off'] = [u for u in body['off'] if any(p['url'] == u for p in FARM['pcs'])]
    if 'video' in body:
        FARM['video'] = [u for u in (body['video'] or []) if any(p['url'] == u for p in FARM['pcs'])]


def _farm_view(since):
    pcs = []
    for p in FARM['pcs']:
        st = _st(p['url'])
        pcs.append({'url': p['url'], 'name': p['name'], 'online': st['online'], 'off': p['url'] in FARM['off'], 'video': p['url'] in FARM['video'],
                    'load': len(st['running']) + len(st['pending']), 'copies': st['copies'], 'why': st['why']})
    jobs = [{k: v for k, v in j.items() if k != 'graph'} for j in FARM['jobs']]
    done = [j for j in FARM['done'] if j.get('t_done', 0) > since]
    return {'farm': 1, 'chain': 1, 'p3d': 1, 'vid': 1, 'pcs': pcs, 'jobs': jobs, 'done': done, 'now': time.time()}


@routes.get('/renderdeck/farm')
async def farm(request):
    _farm_start()
    try:
        since = float(request.query.get('since') or 0)
    except ValueError:
        since = 0
    return web.json_response(_farm_view(since))


@routes.post('/renderdeck/farm/add')
async def farm_add(request):
    """{pcs:[{url,name}], off:[url], jobs:[{key, graph, home, client_id, prompt, seed, ckpt, n, of, hidden, after, use}]}
    after: keys of jobs this one waits for; use: {LoadImage node id: [key, n]} = that job's nth output picture"""
    try:
        body = await request.json()
        _farm_start()
        _farm_pcs(body)
        for j in body.get('jobs', []):
            if not isinstance(j.get('graph'), dict) or not j.get('key'):
                raise ValueError('Each render needs its graph')
            home = _tailnet(j.get('home'))
            FARM['jobs'].append({'key': str(j['key'])[:40], 'graph': j['graph'], 'home': home, 'client_id': str(j.get('client_id') or '')[:60],
                                 'prompt': str(j.get('prompt') or '')[:300], 'seed': j.get('seed'), 'ckpt': str(j.get('ckpt') or '')[:200],
                                 'n': j.get('n'), 'of': j.get('of'), 'hidden': bool(j.get('hidden')), 'pin': _tailnet(j.get('pin')) if j.get('pin') else '', 'state': 'waiting', 'srv': '', 'id': '', 't_added': time.time(),
                                 'after': [str(k)[:40] for k in (j.get('after') or [])][:8],
                                 'use': {str(n): [str(u[0])[:40], int(u[1])] for n, u in (j.get('use') or {}).items()}})
        _farm_save()
        _farm_wake.set()
        return web.json_response(_farm_view(time.time()))
    except Exception as e:
        return web.json_response({'error': str(e)}, status=400)


@routes.post('/renderdeck/farm/cancel')
async def farm_cancel(request):
    """{keys:[...]}: waiting renders are dropped; one handed out is taken out of that computer's queue, or stopped."""
    try:
        keys = set((await request.json()).get('keys') or [])
        gone = [j for j in FARM['jobs'] if j['key'] in keys]
        FARM['jobs'] = [j for j in FARM['jobs'] if j['key'] not in keys]
        _farm_save()
        async with aiohttp.ClientSession() as s:
            for j in gone:
                if j['state'] in ('sent', 'running') and j.get('id'):
                    try:
                        await _post(s, j['srv'] + '/queue', {'delete': [j['id']]}, 10)
                        q = await _get(s, j['srv'] + '/queue')
                        if any(x[1] == j['id'] for x in q.get('queue_running', [])):
                            await _post(s, j['srv'] + '/interrupt', {'prompt_id': j['id']}, 10)
                    except Exception:
                        pass
        if _farm_wake:
            _farm_wake.set()
        return web.json_response({'cancelled': len(gone)})
    except Exception as e:
        return web.json_response({'error': str(e)}, status=400)


@routes.post('/renderdeck/farm/pcs')
async def farm_pcs(request):
    """{pcs:[{url,name}], off:[url]}: which computers take renders"""
    try:
        _farm_start()
        _farm_pcs(await request.json())
        _farm_save()
        _farm_wake.set()
        return web.json_response(_farm_view(time.time()))
    except Exception as e:
        return web.json_response({'error': str(e)}, status=400)


# ---------- 🧊 3Ds made here with the app closed (2026-10-24) ----------
# Fitting the rig to MiniMax's turn happens in a browser, so the phone hands the whole 3D (its state, P) to this helper and
# this helper opens the Render Deck app itself, hidden (Edge or Chrome, headless, its own profile), with ?worker=1. That copy
# takes the 3Ds and the phone's taps (/take), makes them exactly as the app does, and sends each change back (/put); the
# phone reads them (GET). The hidden browser is closed again once nothing has been left to do for a few minutes.
P3D_FILE = _state('render_deck_p3d.json')
P3D = {'jobs': {}}
P3D_APPS = ('https://jbrantner.github.io/',)  # the only app that can hand 3Ds here
P3D_APP = 'https://jbrantner.github.io/rd-ca7a819000b8/'  # served again from this computer at /renderdeck/app/ for the hidden browser:
# Edge won't let a page from github.io reach the Tailscale addresses without a permission prompt a hidden browser can't show,
# so the hidden copy comes from this computer's own address (the same place as the farm) and needs no permission
_p3d_app_cache = {}
_p3d = {'proc': None, 'seen': 0, 'idle': 0, 'task': None, 'loaded': False}


def _p3d_load():
    if _p3d['loaded']:
        return
    _p3d['loaded'] = True
    try:
        with open(P3D_FILE, encoding='utf-8') as f:
            P3D['jobs'] = json.load(f).get('jobs', {})
    except Exception:
        pass


def _p3d_save():
    try:
        tmp = P3D_FILE + '.tmp'
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump(P3D, f)
        os.replace(tmp, P3D_FILE)
    except Exception as e:
        print('[Render Deck 3D]', e)


def _p3d_browser():
    names = []
    for env in ('ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA'):
        root = os.environ.get(env)
        if root:
            names += [os.path.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), os.path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe')]
    for n in names:
        if os.path.isfile(n):
            return n
    for n in ('msedge', 'google-chrome', 'chromium', 'chromium-browser'):
        p = shutil.which(n)
        if p:
            return p
    return None


def _end_profile(prof, why=''):
    """🧹 ends every browser process still using this hidden profile (Render 2026-12-08: a hidden Edge left from 12-05 kept the
    profile, so each new hidden copy just handed its address to that old one and quit: the helper reopened it every 30 s for hours
    and the phone-away work, the 🤖 inbox included, never ran). Returns how many it ended."""
    n = 0
    try:
        import psutil
        key = ('--user-data-dir=' + prof).lower()
        for p in psutil.process_iter(['cmdline']):
            try:
                if any((a or '').replace('"', '').lower() == key for a in (p.info.get('cmdline') or [])):
                    p.kill()
                    n += 1
            except Exception:
                pass
    except Exception as e:
        print('[Render Deck 🌙]', e)
    if n:
        print('[Render Deck 🌙] ended', n, 'old hidden browser process(es)' + (': ' + why if why else ''))
    return n


def _p3d_open(job):
    import subprocess
    exe = _p3d_browser()
    if not exe:
        job['why'] = 'No Edge or Chrome on this computer'
        return
    url = job['farm'].rstrip('/') + '/renderdeck/app/?worker=1&farm=' + quote(job['farm'], safe='')
    # its own browser profile, in ComfyUI's user folder (inside custom_nodes ComfyUI tried to load it as a node pack)
    prof = os.path.join(USER_DIR, 'render_deck_worker_profile')
    _end_profile(prof, 'before opening the 3D one')
    args = [exe, '--headless=new', '--no-first-run', '--no-default-browser-check', '--mute-audio', '--disable-background-timer-throttling',
            '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--enable-unsafe-swiftshader', '--user-data-dir=' + prof, url]
    _p3d['proc'] = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    _p3d['seen'] = time.time()
    print('[Render Deck 3D] opened the app hidden to make', len([j for j in P3D['jobs'].values() if not j.get('done')]), '3D(s)')


def _p3d_close():
    p = _p3d['proc']
    _p3d['proc'] = None
    if p and p.poll() is None:
        try:
            p.terminate()
        except Exception:
            pass


async def _p3d_loop():
    while True:
        try:
            todo = [j for j in P3D['jobs'].values() if not j.get('done') or j.get('asks')]
            alive = _p3d['proc'] is not None and _p3d['proc'].poll() is None
            if todo:
                _p3d['idle'] = 0
                # opened (again) when nothing is running it, or the hidden app stopped checking in for 10 minutes (fitting the
                # rig on the software GPU can hold it up a while)
                if not alive or time.time() - _p3d['seen'] > 600:
                    _p3d_close()
                    _p3d_open(todo[0])
            elif alive:
                _p3d['idle'] = _p3d['idle'] or time.time()
                if time.time() - _p3d['idle'] > 300:
                    _p3d_close()
        except Exception as e:
            print('[Render Deck 3D]', e)
        await asyncio.sleep(20)


def _p3d_start():
    _p3d_load()
    if _p3d['task'] is None or _p3d['task'].done():
        _p3d['task'] = asyncio.ensure_future(_p3d_loop())


@routes.get('/renderdeck/app/{tail:.*}')
async def p3d_app(request):
    """the Render Deck app (and its rig pages) fetched from GitHub Pages and served from here, for the hidden browser"""
    tail = request.match_info.get('tail') or ''
    if not re.fullmatch(r'[A-Za-z0-9_\-./]*', tail) or '..' in tail or tail.endswith('sw.js'):
        return web.Response(status=404)
    if tail == '' or tail.endswith('/'):
        tail += 'index.html'
    hit = _p3d_app_cache.get(tail)
    if not hit or time.time() - hit[0] > 120:
        try:
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=30)) as s:
                async with s.get(P3D_APP + tail) as r:
                    if r.status != 200:
                        return web.Response(status=r.status)
                    hit = (time.time(), await r.read(), r.headers.get('Content-Type', 'application/octet-stream'))
                    _p3d_app_cache[tail] = hit
        except Exception as e:
            if not hit:
                return web.Response(status=502, text=str(e))
    return web.Response(body=hit[1], headers={'Content-Type': hit[2], 'Cache-Control': 'no-store'})


@routes.get('/renderdeck/p3d')
async def p3d_get(request):
    _p3d_start()
    ids = [x for x in (request.query.get('ids') or '').split(',') if x]
    jobs = {k: {'P': j['P'], 'rev': j.get('rev', 0), 'done': bool(j.get('done')) and not j.get('asks'), 'why': j.get('why', '')}
            for k, j in P3D['jobs'].items() if not ids or k in ids}
    return web.json_response({'p3d': 1, 'jobs': jobs, 'worker': bool(_p3d['proc'] and _p3d['proc'].poll() is None)})


@routes.post('/renderdeck/p3d/add')
async def p3d_add(request):
    """{id, P, hidden, servers:[{url,name}], off, app, farm}: a 🧊 to make here"""
    try:
        b = await request.json()
        _p3d_start()
        app, farm = str(b.get('app') or ''), _tailnet(b.get('farm'))
        if not app.startswith(P3D_APPS) and not os.environ.get('RENDERDECK_P3D_ANY_APP'):
            raise ValueError('Only the Render Deck app can make 3Ds here')
        if not isinstance(b.get('P'), dict) or not b.get('id') or not farm:
            raise ValueError('A 3D needs its id, its state and this computer\'s address')
        def tn(u):
            try:
                return _tailnet(u)
            except ValueError:
                return ''
        servers = [{'url': tn(x.get('url')), 'name': str(x.get('name') or '')[:40]} for x in (b.get('servers') or []) if tn(x.get('url'))]
        P3D['jobs'][str(b['id'])[:40]] = {'P': b['P'], 'rev': 1, 'done': False, 'asks': [], 'hidden': bool(b.get('hidden')), 'servers': servers,
                                          'off': [u for u in (b.get('off') or []) if any(x['url'] == u for x in servers)],
                                          'video': [u for u in (b.get('video') or []) if any(x['url'] == u for x in servers)] if isinstance(b.get('video'), list) else None, 'app': app, 'farm': farm, 't': time.time()}
        _p3d_save()
        return web.json_response({'ok': 1})
    except Exception as e:
        return web.json_response({'error': str(e)}, status=400)


@routes.post('/renderdeck/p3d/ask')
async def p3d_ask(request):
    """{id, ask:{look|show|redo|stop|go|drop}}: a tap on the phone, passed on to the hidden app"""
    try:
        b = await request.json()
        j = P3D['jobs'].get(str(b.get('id')))
        if not j:
            return web.json_response({'error': 'That 3D is not here'}, status=404)
        a = b.get('ask') or {}
        j['asks'].append({k: a[k] for k in ('look', 'show', 'redo', 'stop', 'go', 'drop') if k in a})
        j['done'] = False
        _p3d_save()
        return web.json_response({'ok': 1})
    except Exception as e:
        return web.json_response({'error': str(e)}, status=400)


@routes.post('/renderdeck/p3d/take')
async def p3d_take(request):
    """the hidden app checking in: every 3D still to make, with the taps since it last asked (a dropped one is taken out)"""
    _p3d_start()
    _p3d['seen'] = time.time()
    out, gone = [], []
    for k, j in P3D['jobs'].items():
        drop = any(a.get('drop') for a in j['asks'])
        if drop:
            gone.append(k)
            out.append({'id': k, 'drop': True})
        elif not j.get('done') or j['asks']:
            out.append({'id': k, 'P': j['P'], 'hidden': j['hidden'], 'servers': j['servers'], 'off': j['off'], 'video': j.get('video'), 'asks': j['asks']})
            j['asks'] = []
    for k in gone:
        P3D['jobs'].pop(k, None)
    _p3d_save()
    return web.json_response({'jobs': out})


@routes.post('/renderdeck/p3d/put')
async def p3d_put(request):
    """{id, P, done}: the hidden app's latest state of a 3D"""
    try:
        b = await request.json()
        _p3d['seen'] = time.time()
        j = P3D['jobs'].get(str(b.get('id')))
        if not j or not isinstance(b.get('P'), dict):
            return web.json_response({'error': 'That 3D is not here'}, status=404)
        j['P'], j['rev'], j['done'] = b['P'], j.get('rev', 0) + 1, bool(b.get('done')) and not j['asks']
        _p3d_save()
        return web.json_response({'ok': 1})
    except Exception as e:
        return web.json_response({'error': str(e)}, status=400)


# ---------- auto run: one reference picture to a finished LoRA, on this computer, with the phone app closed ----------
# The app sends the graphs it would run itself (the turnaround, one per training shot with @SIDE/@BACK for the angle
# pictures this run finds, and the quality pass with @IMG/@TAGS when it redraws) and how far to go. Here, in order:
#   turn   the turnaround clip through this ComfyUI's queue
#   angles six frames found by the silhouette's width (as the app's findSides), saved 1.5x bigger (or redrawn)
#   shots  every training shot queued at once; the two sharpest moments of each clip (a second apart), saved the same way
#   pick   15-30 pictures: near-repeats and blurry ones dropped, the angles always kept, the sharpest shot frames after
#          them; written with captions to kohya's data folder and to RenderDeck/datasets/<trigger> in the output folder
#   train  kohya sd-scripts (found next to ComfyUI) with the settings that fit the 8 GB laptops, stopped above 87 C
# The Character Creator starts at shots (`only`): its finished angles come as `given` pictures (always kept, with their
# own captions) and `front`/`side`/`back` stand in for the turnaround's angles as MiniMax's pictures.
# State lives in render_deck_auto.json, so a ComfyUI restart picks the run back up at the step it was on.
AUTO_FILE = _state('render_deck_auto.json')
AUTO = {'jobs': []}
AUTO_STEPS = ('turn', 'angles', 'shots', 'pick', 'train')
AUTO_UNTIL = {'angles': 'angles', 'shots': 'shots', 'pick': 'pick', 'lora': 'train'}
AUTO_TRAINING = {'pc': ''}  # the farm leaves this computer alone while kohya has the GPU
_auto_task = None
TV_LEN = 124
SLOTS = (('front', 'front'), ('three', 'three'), ('right', 'right'), ('back', 'back'), ('left', 'left'), ('three_b', 'three'))
VIEW_TAG = {'front': '', 'three': '', 'right': 'from side', 'left': 'from side', 'back': 'from behind'}
A_POSE = 'standing, a-pose, full body, simple background, white background'
HOT_C = 87


def _auto_load():
    try:
        with open(AUTO_FILE, encoding='utf-8') as f:
            AUTO.update(json.load(f))
    except Exception:
        pass


def _auto_save():
    tmp = AUTO_FILE + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(AUTO, f)
    os.replace(tmp, AUTO_FILE)


def _auto_view(j):
    return {k: v for k, v in j.items() if k not in ('turn_graph', 'shot_graphs', 'redraw')}


def _me():
    try:
        from comfy.cli_args import args
        return 'http://127.0.0.1:%d' % args.port
    except Exception:
        return 'http://127.0.0.1:8188'


def _say(j, step, text, prog=None):
    j.update(step=step, text=text)
    if prog is not None:
        j['prog'] = round(prog, 4)
    _auto_save()


def _outfile(f):
    return os.path.join(folder_paths.get_output_directory(), f.get('subfolder', ''), f['filename'])


async def _comfy_run(s, j, graph, save_id, label):
    """Queue a graph on this ComfyUI and wait for its first output file; returns {filename, subfolder, type}."""
    st, r = await _post(s, _me() + '/prompt', {'prompt': graph, 'client_id': 'rd-auto'})
    if st != 200 or not r.get('prompt_id'):
        raise RuntimeError(label + ': ComfyUI turned it down (' + json.dumps(r.get('error') or r)[:200] + ')')
    return await _comfy_wait(s, j, r['prompt_id'], save_id, label)


async def _comfy_wait(s, j, pid, save_id, label):
    while True:
        await asyncio.sleep(3)
        if j.get('stop'):
            raise RuntimeError('stopped')
        try:
            h = (await _get(s, _me() + '/history/' + pid, 10)).get(pid)
        except Exception:
            continue
        if not h:
            q = await _get(s, _me() + '/queue', 10)
            if any(x[1] == pid for x in q.get('queue_running', []) + q.get('queue_pending', [])):
                continue
            # a quick job can finish between the two reads: look in history again before giving up
            back = None
            for _ in range(3):
                await asyncio.sleep(1.5)
                try:
                    back = (await _get(s, _me() + '/history/' + pid, 10)).get(pid)
                except Exception:
                    back = None
                if back:
                    break
            if back:
                continue
            raise RuntimeError(label + ': it left the queue without finishing (ComfyUI restarted?)')
        stt = h.get('status') or {}
        if stt.get('status_str') == 'error':
            msg = next((m[1].get('exception_message') for m in stt.get('messages', []) if m[0] == 'execution_error'), 'ComfyUI hit an error')
            raise RuntimeError(label + ': ' + str(msg).strip()[:300])
        if not stt.get('completed'):
            continue
        o = (h.get('outputs') or {}).get(str(save_id)) or {}
        f = (o.get('images') or o.get('videos') or o.get('gifs') or [None])[0]
        if not f:
            raise RuntimeError(label + ': nothing came back')
        return {'filename': f['filename'], 'subfolder': f.get('subfolder', ''), 'type': 'output'}


def _frames(path, want=None, small=None):
    """Frames of a clip as PIL pictures: all (as `small` (w, h) when given) or just the indexes in `want`."""
    import av
    from PIL import Image
    out = {}
    with av.open(path) as c:
        for i, fr in enumerate(c.decode(video=0)):
            if want is None or i in want:
                im = fr.to_image().convert('RGB')
                out[i] = im.resize(small, Image.BILINEAR) if small else im
    return out


def _find_sides(path):
    import numpy as np
    n, W, H = TV_LEN, 144, 256
    idx = [min(n - 1, i * 2) for i in range((n + 1) // 2)]
    fr = _frames(path, set(idx), (W, H))
    n = max(fr) + 1 if fr else n
    idx = [i for i in idx if i in fr]
    rows = round(H * 0.92)
    wid = []
    for i in idx:
        a = np.asarray(fr[i])[:rows].min(axis=2) < 225
        wid.append(int((a.sum(axis=0) >= 3).sum()))

    def best(lo, hi, wide=False):
        b, bv = -1, 0
        for f, w in zip(idx, wid):
            p = f / (n - 1)
            if lo <= p <= hi:
                v = w if wide else -w
                if b < 0 or v > bv:
                    b, bv = f, v
        return b
    at = {'front': 0.03, 'three': 0.125, 'right': 0.25, 'back': 0.5, 'left': 0.75}
    right = best(0.14, 0.36)
    right = right if right >= 0 else round(at['right'] * (n - 1))
    left = best(0.64, 0.86)
    left = left if left >= 0 else round(at['left'] * (n - 1))
    mid = (right + left) / 2 / (n - 1)
    near = [(f, w) for f, w in zip(idx, wid) if abs(f / (n - 1) - mid) <= 0.06]
    top = max([w for _, w in near] or [0])
    wide = [f for f, w in near if w >= 0.97 * top]
    back = wide[len(wide) >> 1] if wide else round(at['back'] * (n - 1))
    front = best(0, 0.08, True)
    front = front if front >= 0 else round(at['front'] * (n - 1))
    return {'front': front, 'three': round((front + right) / 2), 'right': right, 'back': back, 'left': left, 'three_b': round((left + n - 1) / 2)}


def _sharp(im):
    """Edge detail (variance of a Laplacian) of a picture, on a 144x256 grey copy."""
    import numpy as np
    from PIL import Image
    g = np.asarray(im.convert('L').resize((144, 256), Image.BILINEAR), dtype=np.float32)
    lap = 4 * g[1:-1, 1:-1] - g[:-2, 1:-1] - g[2:, 1:-1] - g[1:-1, :-2] - g[1:-1, 2:]
    return float(lap.var())


def _sharpest(path, n):
    fr = _frames(path, None, (144, 256))
    last = max(fr) if fr else TV_LEN - 1
    sc = sorted(((i, _sharp(fr[i])) for i in range(12, last - 1, 4) if i in fr), key=lambda x: -x[1])
    out = []
    for f, _ in sc:
        if len(out) >= n:
            break
        if all(abs(x - f) >= 24 for x in out):
            out.append(f)
    return out


def _dhash(path):
    from PIL import Image
    g = Image.open(path).convert('L').resize((9, 8), Image.BILINEAR)
    p = list(g.getdata())
    return sum(1 << i for i in range(64) if p[(i // 8) * 9 + i % 8] > p[(i // 8) * 9 + i % 8 + 1])


async def _keep_frame(s, j, im, prefix, tags):
    """A frame as a training picture: 1.5x bigger (lanczos), or through the app's quality pass graph when it redraws."""
    from PIL import Image
    if j.get('redraw'):
        name = 'rdauto_%s_%s.png' % (j['id'], uuid.uuid4().hex[:8])
        im.save(os.path.join(folder_paths.get_input_directory(), name))
        g = json.loads(json.dumps(j['redraw']['graph']).replace('@IMG', name).replace('@TAGS', tags.replace('"', '')))
        return await _comfy_run(s, j, g, j['redraw']['save'], 'the quality pass')
    sub, base = prefix.rsplit('/', 1)
    full, _, _ = _save_path_per_pc_dir(sub)
    os.makedirs(full, exist_ok=True)
    name = '%s_%s_%s.png' % (base, time.strftime('%y%m%d%H%M%S'), uuid.uuid4().hex[:4])
    big = im.resize((round(im.width * 1.5), round(im.height * 1.5)), Image.LANCZOS)
    await asyncio.to_thread(big.save, os.path.join(full, name))
    return {'filename': name, 'subfolder': os.path.relpath(full, folder_paths.get_output_directory()).replace('\\', '/'), 'type': 'output'}


def _save_path_per_pc_dir(sub):
    """The folder a SaveImage with this subfolder would write to (this computer's own subfolder in a shared output)."""
    full, filename, counter, subfolder, _ = folder_paths.get_save_image_path(sub + '/x', folder_paths.get_output_directory())
    return full, subfolder, filename


def _input_copy(j, f, tag):
    name = 'rdauto_%s_%s.png' % (j['id'], tag)
    _flat_copy(_outfile(f), os.path.join(folder_paths.get_input_directory(), name))
    return name


def _flat_copy(src, dst):
    """A copy of a picture; a cut-out one (the Character Creator's) is put on white first, as MiniMax and kohya would
    otherwise see whatever colour hides under the see-through parts."""
    from PIL import Image
    im = Image.open(src)
    if im.mode in ('RGBA', 'LA') or (im.mode == 'P' and 'transparency' in im.info):
        im = im.convert('RGBA')
        bg = Image.new('RGB', im.size, (255, 255, 255))
        bg.paste(im, mask=im.split()[3])
        bg.save(dst)
    else:
        shutil.copyfile(src, dst)


async def _step_turn(s, j):
    if j.get('turn'):
        return
    _say(j, 'turn', 'Making the turnaround video…', 0.01)
    j['turn'] = await _comfy_run(s, j, j['turn_graph']['graph'], j['turn_graph']['save'], 'the turnaround')
    _auto_save()


async def _step_angles(s, j):
    if j.get('angles') and len(j['angles']) >= len(SLOTS) - (1 if j.get('keep_front') else 0):
        return
    _say(j, 'angles', 'Finding the six angles in the turnaround…')
    clip = _outfile(j['turn'])
    at = await asyncio.to_thread(_find_sides, clip)
    fr = await asyncio.to_thread(_frames, clip, set(at.values()))
    j['angles'] = j.get('angles') or {}
    for slot, ang in SLOTS:
        if slot in j['angles'] or (slot == 'front' and j.get('keep_front')) or at[slot] not in fr:
            continue
        _say(j, 'angles', 'Saving the ' + slot.replace('three_b', '3/4 other side').replace('three', '3/4') + ' view…')
        f = await _keep_frame(s, j, fr[at[slot]], j['angles_prefix'], A_POSE + (', ' + VIEW_TAG[ang] if VIEW_TAG[ang] else ''))
        j['angles'][slot] = dict(f, at=at[slot], angle=ang)
        _auto_save()


async def _step_shots(s, j):
    shots = j['shots']
    if all(x.get('frames') or x.get('err') for x in shots):
        return
    an = j.get('angles') or {}
    front = an.get('front') or j.get('front')
    side = an.get('right') or an.get('left') or j.get('side')
    back = an.get('back') or j.get('back')
    src = _input_copy(j, front, 'front') if front else j.get('src', '')
    ins = {'@FRONT': src, '@SIDE': _input_copy(j, side, 'side') if side else src, '@BACK': _input_copy(j, back, 'back') if back else src}
    # everything into the queue at once, so a restart of the run finds them already made or waiting
    for i, x in enumerate(shots):
        if x.get('frames') or x.get('err') or x.get('pid') or x.get('clip'):
            continue
        g = json.dumps(j['shot_graphs'][i]['graph'])
        for k, v in ins.items():
            g = g.replace(k, v)
        st, r = await _post(s, _me() + '/prompt', {'prompt': json.loads(g), 'client_id': 'rd-auto'})
        if st != 200 or not r.get('prompt_id'):
            x['err'] = 'ComfyUI turned it down'
        else:
            x['pid'] = r['prompt_id']
        _auto_save()
    for i, x in enumerate(shots):
        if x.get('frames') or x.get('err'):
            continue
        _say(j, 'shots', 'Training shot %d of %d: %s' % (i + 1, len(shots), x['say'][:60]))
        try:
            if not x.get('clip'):
                x['clip'] = await _comfy_wait(s, j, x['pid'], j['shot_graphs'][i]['save'], 'shot %d' % (i + 1))
                _auto_save()
            best = await asyncio.to_thread(_sharpest, _outfile(x['clip']), j.get('per_shot', 2))
            fr = await asyncio.to_thread(_frames, _outfile(x['clip']), set(best))
            x['frames'] = []
            for b in best:
                f = await _keep_frame(s, j, fr[b], j['shots_prefix'], x.get('tags', ''))
                x['frames'].append(dict(f, at=b))
        except RuntimeError as e:
            if str(e) == 'stopped':
                raise
            x['err'] = str(e)
        _auto_save()


def _pick(j):
    """Drop near-repeats and blurry pictures, keep the angles, fill up to the most with the sharpest shot frames."""
    lo, hi = j.get('set_min', 15), j.get('set_max', 30)
    items = [dict(f, kind='angle', cap=A_POSE + (', ' + VIEW_TAG[f['angle']] if VIEW_TAG[f['angle']] else '')) for f in (j.get('angles') or {}).values()]
    items += [dict(f, kind='angle') for f in j.get('given') or [] if os.path.exists(_outfile(f))]
    for x in j['shots']:
        for f in x.get('frames') or []:
            items.append(dict(f, kind='shot', cap=x.get('tags', '')))
    for it in items:
        from PIL import Image
        p = _outfile(it)
        it['sharp'] = _sharp(Image.open(p))
        it['hash'] = _dhash(p)
    shots = sorted([i for i in items if i['kind'] == 'shot'], key=lambda i: -i['sharp'])
    med = sorted(i['sharp'] for i in shots)[len(shots) // 2] if shots else 0
    keep = [i for i in items if i['kind'] == 'angle']
    for i in shots:
        if len(keep) >= hi:
            break
        if med and i['sharp'] < 0.35 * med:
            continue
        if any(bin(i['hash'] ^ k['hash']).count('1') <= 6 for k in keep):
            continue
        keep.append(i)
    j['picks'] = [{'filename': i['filename'], 'subfolder': i['subfolder'], 'cap': i['cap']} for i in keep]
    j['pick_note'] = '' if len(keep) >= lo else 'Only %d good pictures (aim %d-%d): add more training shots for a better LoRA.' % (len(keep), lo, hi)


_KOHYA = []


def _kohya():
    """kohya sd-scripts next to ComfyUI and the Python of its own venv (looked up once)."""
    if not _KOHYA or not _KOHYA[0][0]:
        _KOHYA[:] = [_kohya_find()]
    return _KOHYA[0]


def _kohya_find():
    import glob
    base = os.path.abspath(getattr(folder_paths, 'base_path', os.getcwd()))
    roots = [base, os.path.dirname(base), os.path.dirname(os.path.dirname(base)), os.path.join(os.environ.get('LOCALAPPDATA', ''), 'Comfy-Desktop')]
    for r in roots:
        sd = os.path.join(r, 'kohya', 'sd-scripts')
        if os.path.exists(os.path.join(sd, 'sdxl_train_network.py')):
            for py in (os.path.join(sd, 'venv', 'Scripts', 'python.exe'), os.path.join(sd, 'venv', 'bin', 'python'), os.path.join(r, 'kohya', 'venv', 'Scripts', 'python.exe')):
                if os.path.exists(py):
                    return sd, py
            for py in glob.glob(os.path.join(r, 'kohya', '**', 'python.exe'), recursive=True) + glob.glob(os.path.join(r, 'kohya', '**', 'bin', 'python'), recursive=True):
                if 'venv' in py.lower() and os.path.exists(os.path.join(os.path.dirname(os.path.dirname(py)), 'pyvenv.cfg')):  # not the template inside a bundled Python's Lib\\venv
                    return sd, py
    return None, None


def _write_set(j):
    trig, who = j['trigger'], j.get('who', '')
    sd, py = _kohya()
    dirs = [os.path.join(folder_paths.get_output_directory(), j['dataset_dir'])]
    if sd:
        dirs.append(os.path.join(os.path.dirname(sd), 'data', trig, '10_' + trig))
    for d in dirs:
        if os.path.isdir(d):
            for f in os.listdir(d):
                if f.lower().endswith(PICS + ('.txt', '.npz')):
                    os.remove(os.path.join(d, f))
        os.makedirs(d, exist_ok=True)
        for n, p in enumerate(j['picks']):
            stem = '%s_%02d' % (trig, n + 1)
            _flat_copy(_outfile(p), os.path.join(d, stem + '.png'))
            cap = ', '.join(x for x in [trig, who, 'solo', p['cap']] if x)
            with open(os.path.join(d, stem + '.txt'), 'w', encoding='utf-8') as f:
                f.write(cap)
    j['kohya_data'] = os.path.dirname(dirs[-1]) if sd else ''


async def _style_ckpt(j, sd, py, ckpt, env):
    st = folder_paths.get_full_path('loras', j['style_lora'])
    if not st:
        raise RuntimeError('this computer has no LoRA ' + j['style_lora'])
    m = float(j.get('style_mult', 1.0))
    tag = re.sub(r'[^\w]+', '_', os.path.splitext(os.path.basename(j['style_lora']))[0]).strip('_')
    out = os.path.join(os.path.dirname(sd), 'merged', '%s_%s_%g.safetensors' % (os.path.splitext(os.path.basename(ckpt))[0], tag, m))
    if not os.path.exists(out):
        os.makedirs(os.path.dirname(out), exist_ok=True)
        part = out[:-len('.safetensors')] + '_part.safetensors'
        _say(j, 'train', 'Mixing the style LoRA into the checkpoint…')
        cmd = [py, os.path.join(sd, 'networks', 'sdxl_merge_lora.py'), '--sd_model', ckpt, '--save_to', part,
               '--models', st, '--ratios', str(m), '--precision', 'float', '--save_precision', 'fp16']
        why = await asyncio.to_thread(_train_blocking, j, cmd, env, sd)
        if why or not os.path.exists(part):
            raise RuntimeError('mixing the style in: ' + (why or 'no file came out'))
        os.replace(part, out)
    return out


def _retrain_set(j, sd):
    """A retrain uses an earlier run's training pictures: copied to kohya's folder for the new trigger word, with the old
    trigger swapped for the new one at the start of each caption."""
    src, old = j['retrain_from'], j.get('retrain_trigger', '')
    if not os.path.isdir(src):
        raise RuntimeError("the earlier run's training pictures aren't in " + src + ' any more')
    trig = j['trigger']
    d = os.path.join(os.path.dirname(sd), 'data', trig, '10_' + trig)
    if os.path.abspath(d) != os.path.abspath(src):
        if os.path.isdir(d):
            shutil.rmtree(d)
        os.makedirs(d)
        n = 0
        for f in sorted(os.listdir(src)):
            stem, ext = os.path.splitext(f)
            if ext.lower() not in PICS:
                continue
            n += 1
            new = '%s_%02d' % (trig, n)
            shutil.copyfile(os.path.join(src, f), os.path.join(d, new + ext))
            cap = ''
            if os.path.exists(os.path.join(src, stem + '.txt')):
                cap = open(os.path.join(src, stem + '.txt'), encoding='utf-8').read().strip()
            parts = [x.strip() for x in cap.split(',') if x.strip()]
            if parts and parts[0] == old:
                parts = parts[1:]
            with open(os.path.join(d, new + '.txt'), 'w', encoding='utf-8') as fh:
                fh.write(', '.join([trig] + parts))
        if not n:
            raise RuntimeError('no training pictures in ' + src)
    j['kohya_data'] = os.path.dirname(d)


async def _step_pick(s, j):
    if j.get('picks') is None:
        _say(j, 'pick', 'Picking the training set…')
        await asyncio.to_thread(_pick, j)
    await asyncio.to_thread(_write_set, j)
    _auto_save()


def _gpu_c():
    import subprocess
    try:
        out = subprocess.run(['nvidia-smi', '--query-gpu=temperature.gpu', '--format=csv,noheader,nounits'], capture_output=True, text=True, timeout=10).stdout
        return int(out.strip().splitlines()[0])
    except Exception:
        return 0


def _train_blocking(j, cmd, env, cwd):
    import subprocess
    p = subprocess.Popen(cmd, cwd=cwd, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    j['_pid'] = p.pid
    buf, hot, tail, last_t = b'', 0, [], 0
    while True:
        ch = p.stdout.read(256)
        if not ch:
            break
        buf = (buf + ch)[-4000:]
        txt = buf.decode('utf-8', 'replace')
        m = re.findall(r'(\d+)/(\d+) \[', txt)
        if m:
            a, b = map(int, m[-1])
            if b == int(j.get('steps', 1600)):  # the training bar, not the caching ones
                j['train_step'], j['train_steps'] = a, b
        tail = txt.splitlines()[-12:]
        if time.time() - last_t > 20:
            last_t = time.time()
            c = _gpu_c()
            j['gpu_c'] = c
            hot = hot + 1 if c > HOT_C else 0
            if hot >= 2:
                p.kill()
                p.wait()
                return 'The GPU went over %d C, so training stopped to protect the laptop.' % HOT_C
            if j.get('stop'):
                p.kill()
                p.wait()
                return 'stopped'
    p.wait()
    if p.returncode:
        return 'kohya stopped with an error: ' + ' | '.join(tail)[-400:]
    return ''


async def _step_train(s, j):
    if j.get('lora'):
        return
    sd, py = _kohya()
    if not sd:
        raise RuntimeError("kohya sd-scripts isn't next to ComfyUI (looked for kohya\\sd-scripts with its venv)")
    if j.get('retrain_from') and not j.get('kohya_data'):
        await asyncio.to_thread(_retrain_set, j, sd)
    ckpt = folder_paths.get_full_path('checkpoints', j['ckpt'])
    if not ckpt:
        raise RuntimeError('this computer has no ' + j['ckpt'])
    loras = folder_paths.get_folder_paths('loras')[0]
    # one file, named after the trigger word (Jordan 2026-10-20): Librarian_rd.safetensors, then _v2, _v3 for later runs
    name, n = j['trigger'], 1
    while os.path.exists(os.path.join(loras, name + '.safetensors')):
        n += 1
        name = '%s_v%d' % (j['trigger'], n)
    j['lora_name'] = name
    # kohya needs the whole card: let anything already in this ComfyUI's queue (an orbit sent straight here) finish first
    for _ in range(360):
        try:
            q = await _get(s, _me() + '/queue', 10)
            if not q.get('queue_running') and not q.get('queue_pending'):
                break
        except Exception:
            break
        _say(j, 'train', 'Waiting for the graphics card: something else is rendering on this computer…')
        await asyncio.sleep(10)
        if j.get('stop'):
            raise RuntimeError('stopped')
    _say(j, 'train', 'Freeing the graphics card for training…')
    try:
        await _post(s, _me() + '/free', {'unload_models': True, 'free_memory': True})
    except Exception:
        pass
    AUTO_TRAINING['pc'] = j.get('pc', '')
    steps = int(j.get('steps', 1600))
    # stronger than the first runs (Jordan 2026-10-20: the Librarian's shirt came out right only ~40% of the time): rank 32, and
    # the text encoders learn the trigger word too, so its text outputs can't be cached
    env = dict(os.environ, PYTHONIOENCODING='utf-8', PYTHONUTF8='1')
    cmd = [py, os.path.join(sd, 'sdxl_train_network.py'), '--pretrained_model_name_or_path', ckpt, '--train_data_dir', j['kohya_data'],
           '--output_dir', loras, '--output_name', name, '--save_model_as', 'safetensors', '--network_module', 'networks.lora',
           '--network_dim', '32', '--network_alpha', '16', '--text_encoder_lr', '5e-5', '--resolution', '1024,1024', '--enable_bucket',
           '--min_bucket_reso', '512', '--max_bucket_reso', '1536', '--bucket_reso_steps', '64', '--caption_extension', '.txt',
           '--optimizer_type', 'Adafactor', '--optimizer_args', 'scale_parameter=False', 'relative_step=False', 'warmup_init=False',
           '--learning_rate', '1e-4', '--lr_scheduler', 'constant_with_warmup', '--lr_warmup_steps', '50', '--max_train_steps', str(steps),
           '--train_batch_size', '1', '--mixed_precision', 'bf16', '--save_precision', 'fp16',
           '--fp8_base', '--cache_latents', '--cache_latents_to_disk', '--gradient_checkpointing', '--sdpa',
           '--max_data_loader_n_workers', '0', '--seed', '42']
    # a style LoRA mixed into the checkpoint while training: the character LoRA then learns only what's left over, so later
    # both can be on at full strength without the style redrawing the character's design
    # (kohya's --base_weights crashed on Render with a CPU/GPU mismatch, 2026-10-20, so the style is baked into a copy of the
    # checkpoint with kohya's merge tool first, kept in kohya\merged for the next run)
    if j.get('style_lora'):
        cmd[cmd.index('--pretrained_model_name_or_path') + 1] = await _style_ckpt(j, sd, py, ckpt, env)
    _say(j, 'train', 'Training the LoRA with kohya…')
    j['train_t0'] = time.time()
    try:
        why = await asyncio.to_thread(_train_blocking, j, cmd, env, sd)
    finally:
        AUTO_TRAINING['pc'] = ''
    if why:
        raise RuntimeError(why)
    j['lora'] = name + '.safetensors'
    _auto_save()


AUTO_FN = {'turn': _step_turn, 'angles': _step_angles, 'shots': _step_shots, 'pick': _step_pick, 'train': _step_train}


def _auto_prog(j):
    w = {'turn': 300, 'angles': 30, 'shots': 330 * max(1, len(j.get('shots', []))), 'pick': 30, 'train': 2400}
    upto = j.get('only') or AUTO_STEPS[:AUTO_STEPS.index(AUTO_UNTIL[j['until']]) + 1]
    total = sum(w[x] for x in upto)
    done = sum(w[x] for x in upto[:upto.index(j['step'])]) if j.get('step') in upto else 0
    part = 0
    if j.get('step') == 'shots':
        sh = j.get('shots', [])
        part = w['shots'] * sum(1 for x in sh if x.get('frames') or x.get('err')) / max(1, len(sh))
    elif j.get('step') == 'train' and j.get('train_steps'):
        part = w['train'] * j['train_step'] / j['train_steps']
    elif j.get('step') == 'turn' and j.get('t_step'):
        part = min(0.95, (time.time() - j['t_step']) / w['turn']) * w['turn']
    return min(0.99, (done + part) / total)


async def _auto_loop():
    async with aiohttp.ClientSession() as s:
        while True:
            j = next((x for x in AUTO['jobs'] if x['state'] == 'running'), None)
            if not j:
                return
            try:
                upto = j.get('only') or AUTO_STEPS[:AUTO_STEPS.index(AUTO_UNTIL[j['until']]) + 1]
                for st in upto:
                    if j.get('stop'):
                        raise RuntimeError('stopped')
                    j['step'], j['t_step'] = st, time.time()
                    j['prog'] = _auto_prog(j)
                    _auto_save()
                    await AUTO_FN[st](s, j)
                    j.setdefault('done', [])
                    if st not in j['done']:
                        j['done'].append(st)
                j.update(state='done', text='Finished', prog=1, ended=time.time())
            except Exception as e:
                stopped = str(e) == 'stopped'
                j.update(state='stopped' if stopped else 'error', text='Stopped' if stopped else str(e)[:500], ended=time.time())
                print('[Render Deck auto]', e)
            _auto_save()


async def _auto_tick():
    while True:
        await asyncio.sleep(5)
        for j in AUTO['jobs']:
            if j['state'] == 'running':
                j['prog'] = _auto_prog(j)


_auto_ticker = None


def _auto_start():
    global _auto_task, _auto_ticker
    if _auto_task is None or _auto_task.done():
        _auto_task = asyncio.ensure_future(_auto_loop())
    if _auto_ticker is None or _auto_ticker.done():
        _auto_ticker = asyncio.ensure_future(_auto_tick())


@routes.get('/renderdeck/auto')
async def auto_state(request):
    if _auto_task is None and any(x['state'] == 'running' for x in AUTO['jobs']):
        _auto_start()  # a run left going when ComfyUI restarted
    return web.json_response({'jobs': [_auto_view(j) for j in AUTO['jobs'][-10:]], 'kohya': bool(_kohya()[0]), 'busy': any(x['state'] == 'running' for x in AUTO['jobs'])})


@routes.post('/renderdeck/auto/start')
async def auto_start(request):
    b = await request.json()
    if any(x['state'] == 'running' for x in AUTO['jobs']):
        return web.json_response({'error': 'An auto run is already going on this computer.'}, status=409)
    if b.get('until') not in AUTO_UNTIL:
        return web.json_response({'error': 'until must be one of ' + ', '.join(AUTO_UNTIL)}, status=400)
    if b['until'] == 'lora' and not _kohya()[0]:
        return web.json_response({'error': "kohya sd-scripts isn't next to ComfyUI on this computer, so it can't train the LoRA here."}, status=400)
    only = [x for x in AUTO_STEPS if x in (b.get('only') or [])]
    if b.get('only') and (not only or 'turn' in only or ('angles' in only and 'shots' in only)):
        return web.json_response({'error': 'only takes later steps: shots, pick, train'}, status=400)
    pics = [f for f in [b.get('front'), b.get('side'), b.get('back')] + list(b.get('given') or []) if f]
    gone = [f.get('filename', '?') for f in pics if not (isinstance(f, dict) and f.get('filename') and os.path.exists(_outfile(f)))]
    if gone:
        return web.json_response({'error': "%d of her pictures aren't in this computer's output folder yet: %s" % (len(gone), ', '.join(gone[:3]))}, status=400)
    j = {'id': uuid.uuid4().hex[:10], 'state': 'running', 'started': time.time(), 'prog': 0, 'step': (only or AUTO_STEPS)[0], 'text': 'Starting…', 'done': []}
    for k in ('char', 'until', 'turn_graph', 'shot_graphs', 'redraw', 'src', 'keep_front', 'angles_prefix', 'shots_prefix', 'trigger', 'who',
              'dataset_dir', 'ckpt', 'steps', 'per_shot', 'set_min', 'set_max', 'pc', 'style_lora', 'style_mult', 'front', 'side', 'back', 'given'):
        if k in b:
            j[k] = b[k]
    if only:
        j['only'] = only
    j['shots'] = [{'say': x.get('say', ''), 'tags': x.get('tags', '')} for x in b.get('shots', [])]
    j['trigger'] = re.sub(r'[^\w]+', '_', j.get('trigger') or 'character').strip('_') or 'character'
    AUTO['jobs'] = AUTO['jobs'][-9:] + [j]
    _auto_save()
    _auto_start()
    return web.json_response({'id': j['id']})


@routes.post('/renderdeck/auto/retrain')
async def auto_retrain(request):
    """Train the LoRA again from an earlier run's training pictures: a new trigger word, checkpoint or style LoRA,
    without making the turnaround and shots again."""
    b = await request.json()
    if any(x['state'] == 'running' for x in AUTO['jobs']):
        return web.json_response({'error': 'An auto run is already going on this computer.'}, status=409)
    if not _kohya()[0]:
        return web.json_response({'error': "kohya sd-scripts isn't next to ComfyUI on this computer, so it can't train the LoRA here."}, status=400)
    old = next((x for x in AUTO['jobs'] if x['id'] == b.get('from') and x.get('kohya_data')), None) \
        or next((x for x in reversed(AUTO['jobs']) if x.get('char') == b.get('char') and x.get('kohya_data')), None)
    if not old:
        return web.json_response({'error': "This computer has no earlier run with training pictures for that character."}, status=404)
    ot = old['trigger']
    j = {'id': uuid.uuid4().hex[:10], 'state': 'running', 'started': time.time(), 'prog': 0, 'step': 'train', 'text': 'Starting…', 'done': [],
         'char': old.get('char', ''), 'until': 'lora', 'only': ['train'], 'pc': b.get('pc') or old.get('pc', ''),
         'retrain_from': os.path.join(old['kohya_data'], '10_' + ot), 'retrain_trigger': ot}
    for k in ('ckpt', 'steps', 'style_lora', 'style_mult'):
        if b.get(k) not in (None, ''):
            j[k] = b[k]
    j.setdefault('ckpt', old.get('ckpt'))
    j['trigger'] = re.sub(r'[^\w]+', '_', b.get('trigger') or ot).strip('_') or ot
    AUTO['jobs'] = AUTO['jobs'][-9:] + [j]
    _auto_save()
    _auto_start()
    return web.json_response({'id': j['id']})


@routes.post('/renderdeck/auto/stop')
async def auto_stop(request):
    b = await request.json()
    for j in AUTO['jobs']:
        if j['id'] == b.get('id') and j['state'] == 'running':
            j['stop'] = True
            # clips still waiting in the queue go too
            pids = [x['pid'] for x in j.get('shots', []) if x.get('pid') and not x.get('clip')]
            if pids:
                try:
                    async with aiohttp.ClientSession() as s:
                        await _post(s, _me() + '/queue', {'delete': pids})
                except Exception:
                    pass
            _auto_save()
    return web.json_response({'ok': True})


_auto_load()
if any(x['state'] == 'running' for x in AUTO['jobs']):  # a run left going when ComfyUI restarted carries on
    try:
        PromptServer.instance.loop.call_soon_threadsafe(_auto_start)
    except Exception as e:
        print('[Render Deck auto] resume later:', e)

# the job line carries on by itself after ComfyUI restarts (a crash wipes ComfyUI's own queue; the line resends what it lost),
# without waiting for an app to ask for it (H3 Film's pictures, 2026-11-02)
_farm_load()
if FARM.get('jobs'):
    try:
        PromptServer.instance.loop.call_soon_threadsafe(_farm_start)
    except Exception as e:
        print('[Render Deck farm] resume later:', e)



# ---------- 🌙 H3 Deck keeps going with the phone away (Jordan 2026-11-13) ----------
# "I'd like it to run fully autonomously if possible with the phone off": the phone says it's here (POST /renderdeck/h3run/beat,
# every 15 s while H3 Deck is on screen) and whether anything is still running. When it has been gone a while with work left,
# this helper opens H3 Deck itself, hidden (Edge or Chrome, headless, like the 3D maker above), served from this computer with
# ?worker=1. That copy starts from the phone's last copy of everything (ComfyUI's user file h3deck_run.json) and carries the work
# on: ✨, 🎭, the 🧵 seams, retries. When the phone is back, the hidden copy is told to stop (go: false), saves its last copy, says
# bye and is closed; the phone then takes that copy over. Only one hidden copy runs at a time (its id, wid).
H3RUN_FILE = _state('render_deck_h3run.json')
H3RUN_APP = 'https://jbrantner.github.io/h3-a875336252cb/'
H3RUN_GONE = 90     # s without a word from the phone before the hidden copy opens
H3RUN_AWAY = 90     # ... when the phone said it was going into the background (was 20: QA 2026-11-14, Render opened the hidden copy
                    # 59 times in 13 h, often for 7-30 s while Jordan switched apps; she OK'd 90 s)
H3RUN = {'want': False, 'farm': '', 'wid': ''}
_h3r = {'proc': None, 'phone': 0.0, 'away': False, 'seen': 0.0, 'opened': 0.0, 'yield': 0.0, 'bye': False, 'task': None, 'loaded': False}
_h3r_cache = {}


def _h3r_load():
    if _h3r['loaded']:
        return
    _h3r['loaded'] = True
    try:
        with open(H3RUN_FILE, encoding='utf-8') as f:
            H3RUN.update(json.load(f))
    except Exception:
        pass
    _h3r['phone'] = time.time()  # (after a restart, the phone gets its 90 s again before anything opens)


def _h3r_save():
    try:
        tmp = H3RUN_FILE + '.tmp'
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump(H3RUN, f)
        os.replace(tmp, H3RUN_FILE)
    except Exception as e:
        print('[Render Deck 🌙]', e)


def _h3r_alive():
    p = _h3r['proc']
    if p is not None and p.poll() is None:
        return True
    # a copy opened before this helper restarted: alive while it still checks in
    return bool(H3RUN.get('wid')) and time.time() - _h3r['seen'] < 30


def _h3r_prof():
    return os.path.join(USER_DIR, 'render_deck_h3_worker_profile')


def _h3r_open():
    import subprocess
    exe = _p3d_browser()
    if not exe or not H3RUN.get('farm'):
        return False
    wid = 'w' + uuid.uuid4().hex[:10]
    url = H3RUN['farm'].rstrip('/') + '/renderdeck/h3app/?worker=1&wid=' + wid
    prof = _h3r_prof()
    _end_profile(prof, 'before opening a new hidden copy')
    # (it reaches the other PC by its Tailscale address too: no local-network prompt, which a hidden browser can't answer)
    args = [exe, '--headless=new', '--no-first-run', '--no-default-browser-check', '--mute-audio', '--disable-background-timer-throttling',
            '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--autoplay-policy=no-user-gesture-required',
            '--disable-features=PrivateNetworkAccessSendPreflights,PrivateNetworkAccessRespectPreflightResults,BlockInsecurePrivateNetworkRequests,LocalNetworkAccessChecks',
            '--user-data-dir=' + prof, url]
    _h3r['proc'] = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    H3RUN['wid'] = wid
    _h3r.update(opened=time.time(), seen=time.time(), bye=False, **{'yield': 0.0})
    _h3r_save()
    print('[Render Deck 🌙] the phone is away with work left: H3 Deck opened hidden to carry it on')
    return True


def _h3r_close(why=''):
    p = _h3r['proc']
    _h3r['proc'] = None
    if p is not None and p.poll() is None:
        try:
            p.terminate()
        except Exception:
            pass
    _end_profile(_h3r_prof())  # (and anything it left running)
    if H3RUN.get('wid'):
        H3RUN['wid'] = ''
        _h3r_save()
    _h3r['seen'] = 0.0
    if why:
        print('[Render Deck 🌙] hidden H3 Deck closed:', why)


def _h3r_step(now=None):
    """one look at things: open, tell to stop, or close the hidden copy. Returns what it did (for the tests)"""
    now = now or time.time()
    gone = now - _h3r['phone'] > (H3RUN_AWAY if _h3r['away'] else H3RUN_GONE)
    if _h3r_alive():
        if _h3r['bye']:
            _h3r_close('its work is done or the phone is back')
            return 'closed'
        if not gone:  # the phone is back: the copy stops at its next check-in; closed when it says bye, or after 40 s
            _h3r['yield'] = _h3r['yield'] or now
            if now - _h3r['yield'] > 40:
                _h3r_close('the phone is back')
                return 'closed'
            return 'yield'
        if now - max(_h3r['seen'], _h3r['opened']) > 600:  # stopped checking in: opened again on the next look
            _h3r_close('it stopped checking in')
            return 'closed'
        return 'running'
    if H3RUN.get('want') and gone:
        return 'opened' if _h3r_open() else 'no browser'
    return 'idle'


async def _h3r_loop():
    while True:
        try:
            _h3r_step()
        except Exception as e:
            print('[Render Deck 🌙]', e)
        await asyncio.sleep(10)


def _h3r_start():
    _h3r_load()
    if _h3r['task'] is None or _h3r['task'].done():
        _h3r['task'] = asyncio.ensure_future(_h3r_loop())


@routes.post('/renderdeck/h3run/beat')
async def h3run_beat(request):
    _h3r_start()
    try:
        b = await request.json()
    except Exception:
        b = {}
    now = time.time()
    if b.get('who') == 'worker':
        wid = str(b.get('wid') or '')
        if H3RUN.get('wid') and wid != H3RUN['wid']:
            return web.json_response({'go': False, 'push': False})  # an older copy: it stops without saving over the current one
        if not H3RUN.get('wid'):
            H3RUN['wid'] = wid
        _h3r['seen'] = now
        H3RUN['want'] = bool(b.get('want'))
        back = _h3r['yield'] or now - _h3r['phone'] <= (H3RUN_AWAY if _h3r['away'] else H3RUN_GONE)
        return web.json_response({'go': not back})
    _h3r['phone'] = now
    _h3r['away'] = bool(b.get('away'))
    H3RUN['want'] = bool(b.get('want'))
    if b.get('farm') and re.fullmatch(r'https?://[A-Za-z0-9.\-:\[\]]+', str(b['farm'])):
        H3RUN['farm'] = str(b['farm'])
    if b.get('back') and _h3r_alive():
        _h3r['yield'] = _h3r['yield'] or now
    _h3r_save()
    return web.json_response({'ok': True, 'worker': _h3r_alive()})


@routes.post('/renderdeck/h3run/bye')
async def h3run_bye(request):
    try:
        b = await request.json()
    except Exception:
        b = {}
    if str(b.get('wid') or '') == H3RUN.get('wid'):
        H3RUN['want'] = bool(b.get('want')) and not _h3r['yield']
        _h3r['bye'] = True
        _h3r_step()
    return web.json_response({'ok': True})


@routes.get('/renderdeck/h3run')
async def h3run_get(request):
    _h3r_start()
    return web.json_response({'h3run': 1, 'worker': _h3r_alive(), 'want': H3RUN.get('want', False), 'phone_ago': round(time.time() - _h3r['phone'])})


@routes.get('/renderdeck/h3app/{tail:.*}')
async def h3run_app(request):
    """H3 Deck (and its Films page) fetched from GitHub Pages and served from here, for the hidden copy"""
    tail = request.match_info.get('tail') or ''
    if not re.fullmatch(r'[A-Za-z0-9_\-./]*', tail) or '..' in tail or tail.endswith('sw.js'):
        return web.Response(status=404)
    if tail == '' or tail.endswith('/'):
        tail += 'index.html'
    hit = _h3r_cache.get(tail)
    if not hit or time.time() - hit[0] > 120:
        try:
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=30)) as ss:
                async with ss.get(H3RUN_APP + tail) as r:
                    if r.status != 200:
                        return web.Response(status=r.status)
                    hit = (time.time(), await r.read(), r.headers.get('Content-Type', 'application/octet-stream'))
                    _h3r_cache[tail] = hit
        except Exception as e:
            if not hit:
                return web.Response(status=502, text=str(e))
    return web.Response(body=hit[1], headers={'Content-Type': hit[2], 'Cache-Control': 'no-store'})


_h3r_load()
if H3RUN.get('want'):  # work was left going when ComfyUI restarted: the phone gets its 90 s, then the hidden copy opens
    try:
        PromptServer.instance.loop.call_soon_threadsafe(_h3r_start)
    except Exception as e:
        print('[Render Deck 🌙] resume later:', e)


# ---------- 🧍 Character Creator: the dress colour held to the front (Jordan 2026-10-25, "version B") ----------
# A mean/std colour match in Lab, measured and applied only on her (the white round her left out, where a whole-frame match
# darkened the side views to maroon), at a strength, with a soft 1 px edge. Both pictures are her on white.
class RenderDeckCutoutColorMatch:
    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'image': ('IMAGE',), 'image_ref': ('IMAGE',), 'strength': ('FLOAT', {'default': 0.6, 'min': 0.0, 'max': 1.0, 'step': 0.05})}}
    RETURN_TYPES = ('IMAGE',)
    FUNCTION = 'match'
    CATEGORY = 'Render Deck'

    @staticmethod
    def _lab(a):
        import torch
        lin = torch.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
        M = torch.tensor([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]], dtype=a.dtype, device=a.device)
        W = torch.tensor([0.95047, 1.0, 1.08883], dtype=a.dtype, device=a.device)
        xyz = lin @ M.T / W
        f = torch.where(xyz > 0.008856, xyz.clamp(min=0) ** (1 / 3), 7.787 * xyz + 16 / 116)
        return torch.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)

    @staticmethod
    def _rgb(l):
        import torch
        fy = (l[..., 0] + 16) / 116
        f = torch.stack([fy + l[..., 1] / 500, fy, fy - l[..., 2] / 200], -1)
        W = torch.tensor([0.95047, 1.0, 1.08883], dtype=l.dtype, device=l.device)
        xyz = torch.where(f > 0.206893, f ** 3, (f - 16 / 116) / 7.787) * W
        M = torch.tensor([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]], dtype=l.dtype, device=l.device)
        lin = xyz @ torch.linalg.inv(M).T
        return torch.where(lin <= 0.0031308, lin * 12.92, 1.055 * lin.clamp(min=0) ** (1 / 2.4) - 0.055).clamp(0, 1)

    def match(self, image, image_ref, strength):
        import torch
        import torch.nn.functional as F
        ref = image_ref[0].double()
        rh = ref.min(-1).values < 0.94
        if rh.sum() < 50 or strength <= 0:
            return (image,)
        rl = self._lab(ref)[rh]
        rm, rs = rl.mean(0), rl.std(0).clamp(min=1e-4)
        out = []
        for a in image.double():
            hard = a.min(-1).values < 0.94
            if hard.sum() < 50:
                out.append(a)
                continue
            soft = -F.max_pool2d(-hard.double()[None, None], 3, 1, 1)  # shrunk by a pixel
            k = torch.tensor([0.0545, 0.2442, 0.4026, 0.2442, 0.0545], dtype=a.dtype, device=a.device)  # a 1 px gaussian
            soft = F.conv2d(F.conv2d(soft, k.view(1, 1, 1, 5), padding=(0, 2)), k.view(1, 1, 5, 1), padding=(2, 0))[0, 0]
            lab = self._lab(a)
            m, s = lab[hard].mean(0), lab[hard].std(0).clamp(min=1e-4)
            matched = self._rgb((lab - m) / s * rs + rm)
            out.append((a + (matched - a) * strength * soft[..., None]).clamp(0, 1))
        return (torch.stack(out).to(image.dtype),)


# ---------- 🎨 Reel: colour match a clip to another (Jordan 2026-11-29, "have it based on one of the clips and have the rest mimic it") ----------
# One grade for the whole clip, not one per frame: the clip's colours (Lab, sampled over its frames) and the reference clip's are
# each summed up as a mean and a 3x3 spread, and the one linear move that takes the first onto the second (Monge-Kantorovich, as
# the 'mkl' match does for a single picture) is worked out once and put on every frame the same way. So nothing flickers, and light
# that changes inside the clip (a lamp coming on) still changes. light False = colour only (a, b), the brightness is left alone.
class RenderDeckClipColorMatch:
    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'image': ('IMAGE',), 'image_ref': ('IMAGE',), 'strength': ('FLOAT', {'default': 1.0, 'min': 0.0, 'max': 1.0, 'step': 0.05}),
                             'light': ('BOOLEAN', {'default': True}),
                             'stat_start': ('INT', {'default': 0, 'min': 0, 'max': 100000}), 'stat_count': ('INT', {'default': 0, 'min': 0, 'max': 100000})}}
    RETURN_TYPES = ('IMAGE',)
    FUNCTION = 'match'
    CATEGORY = 'Render Deck'

    @staticmethod
    def _stats(frames, idx):
        import torch
        import torch.nn.functional as F
        px = []
        for i in idx:
            a = frames[i][..., :3].float()
            h, w = a.shape[:2]
            k = max(1, int(round(max(h, w) / 256)))
            if k > 1:
                a = F.avg_pool2d(a.permute(2, 0, 1)[None], k)[0].permute(1, 2, 0)
            px.append(RenderDeckCutoutColorMatch._lab(a.clamp(0, 1)).reshape(-1, 3))
        x = torch.cat(px).double()
        m = x.mean(0)
        c = (x - m).T @ (x - m) / max(1, x.shape[0] - 1)
        return m, c

    @staticmethod
    def _sqrt(c, floor):
        import torch
        e, v = torch.linalg.eigh(c)
        e = e.clamp(min=floor)
        return v @ torch.diag(e.sqrt()) @ v.T, v @ torch.diag(1 / e.sqrt()) @ v.T

    def match(self, image, image_ref, strength, light=True, stat_start=0, stat_count=0):
        import torch
        n = image.shape[0]
        if strength <= 0 or n == 0 or image_ref.shape[0] == 0:
            return (image,)
        a = min(max(0, stat_start), n - 1)
        b = n if stat_count <= 0 else min(n, a + stat_count)
        step = max(1, (b - a) // 40)
        ms, cs = self._stats(image, range(a, b, step))
        rstep = max(1, image_ref.shape[0] // 40)
        mr, cr = self._stats(image_ref, range(0, image_ref.shape[0], rstep))
        ch = [0, 1, 2] if light else [1, 2]
        ms, mr = ms[ch], mr[ch]
        cs, cr = cs[ch][:, ch], cr[ch][:, ch]
        floor = 1e-2 * float(max(cs.diagonal().max(), cr.diagonal().max(), 1e-6))
        s_h, s_ih = self._sqrt(cs, floor)
        mid, _ = self._sqrt(s_h @ cr @ s_h, floor * floor)
        A = (s_ih @ mid @ s_ih).float()
        ms, mr = ms.float(), mr.float()
        print('[Render Deck 🎨] clip colour match: %d frames, stats from %d-%d, ref %d frames, light %s, strength %.2f' % (n, a, b, image_ref.shape[0], light, strength))
        out = torch.empty_like(image)
        for i in range(n):
            x = image[i][..., :3].float()
            lab = RenderDeckCutoutColorMatch._lab(x)
            moved = lab.clone()
            moved[..., ch] = (lab[..., ch] - ms) @ A.T + mr
            moved[..., 0] = moved[..., 0].clamp(0, 100)
            y = RenderDeckCutoutColorMatch._rgb(moved)
            y = (x + (y - x) * strength).clamp(0, 1)
            out[i] = image[i]
            out[i][..., :3] = y.to(image.dtype)
        return (out,)


# ---------- ⬆ Redraw upscale: colours held to the picture before it (Jordan 2026-10-27, "upscales wash out the colour") ----------
# The tiles are redrawn by the base model with no LoRAs at a low CFG, so they drift to its flatter palette, each tile a little
# differently. The wavelet colour fix (as in StableSR): split both pictures into fine detail and broad colour and shading,
# keep the redraw's fine detail and take the broad part from the picture before upscaling (resized to fit). That also evens
# out tile-to-tile brightness.
class RenderDeckUpscaleColorFix:
    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'image': ('IMAGE',), 'image_ref': ('IMAGE',), 'strength': ('FLOAT', {'default': 1.0, 'min': 0.0, 'max': 1.0, 'step': 0.05}),
                             'levels': ('INT', {'default': 5, 'min': 1, 'max': 8})}}
    RETURN_TYPES = ('IMAGE',)
    FUNCTION = 'fix'
    CATEGORY = 'Render Deck'

    @staticmethod
    def _split(x, levels):
        import torch
        import torch.nn.functional as F
        k = torch.tensor([[1 / 16, 1 / 8, 1 / 16], [1 / 8, 1 / 4, 1 / 8], [1 / 16, 1 / 8, 1 / 16]], dtype=x.dtype, device=x.device)
        k = k[None, None].repeat(x.shape[1], 1, 1, 1)
        high, low = torch.zeros_like(x), x
        for i in range(levels):
            r = 2 ** i
            blur = F.conv2d(F.pad(low, (r, r, r, r), mode='replicate'), k, groups=x.shape[1], dilation=r)
            high, low = high + low - blur, blur
        return high, low

    def fix(self, image, image_ref, strength, levels=5):
        import torch.nn.functional as F
        if strength <= 0:
            return (image,)
        out = []
        for i, a in enumerate(image):
            r = image_ref[min(i, len(image_ref) - 1)][..., :3].permute(2, 0, 1)[None].float()
            x = a[..., :3].permute(2, 0, 1)[None].float()
            if r.shape[-2:] != x.shape[-2:]:
                r = F.interpolate(r, size=x.shape[-2:], mode='bicubic', align_corners=False).clamp(0, 1)
            fixed = self._split(x, levels)[0] + self._split(r, levels)[1]
            out.append((x + (fixed - x) * strength).clamp(0, 1)[0].permute(1, 2, 0))
        import torch
        return (torch.stack(out).to(image.dtype),)


class RenderDeckUpscaleFit:
    """🔍 bigger (Jordan 2026-11-07, "do the 4k pass in place of the 1.5 upscale"): every frame through a 4x picture upscaler
    (Real-ESRGAN, the 4K finish's models), then straight down to the size MiniMax renders at (x1.5, short side <= 768), one
    frame at a time, so a whole clip at 4x never sits in memory. The regenerate then repaints from these sharp frames
    instead of the latent upscaler's blurrier ones."""

    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'image': ('IMAGE',), 'model_name': (folder_paths.get_filename_list('upscale_models'),),
                             'width': ('INT', {'default': 960, 'min': 64, 'max': 4096, 'step': 8}), 'height': ('INT', {'default': 544, 'min': 64, 'max': 4096, 'step': 8})}}

    RETURN_TYPES = ('IMAGE',)
    FUNCTION = 'fit'
    CATEGORY = 'Render Deck'

    def fit(self, image, model_name, width, height):
        import torch
        import torch.nn.functional as F
        import comfy.model_management as mm
        from spandrel import ModelLoader
        dev = mm.get_torch_device()
        d = ModelLoader().load_from_file(folder_paths.get_full_path('upscale_models', model_name))
        net = d.model.eval().to(dev)
        half = dev.type == 'cuda' and d.supports_half
        if half:
            net = net.half()
        out = torch.empty((image.shape[0], height, width, 3), dtype=image.dtype)
        try:
            with torch.no_grad():
                for i in range(image.shape[0]):
                    x = image[i:i + 1].permute(0, 3, 1, 2).to(dev)
                    y = net(x.half() if half else x).float()
                    y = F.interpolate(y, size=(height, width), mode='bicubic', align_corners=False, antialias=True).clamp(0, 1)
                    out[i] = y[0].permute(1, 2, 0).cpu()
        finally:
            del net
            mm.soft_empty_cache()
        return (out,)


class RenderDeckH3Join:
    """H3 Deck: the last piece of a split clip joins every piece as the final step of its own render, so the
    stitch never waits in ComfyUI's queue behind other renders. The earlier pieces are found by name when it runs
    (not when it is queued, which is why a Load Video node can't do it): the newest piece_NN_*.mp4 in the take's folder."""

    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'video': ('VIDEO',), 'folder': ('STRING', {'default': ''}), 'before': ('INT', {'default': 1, 'min': 1, 'max': 99}),
                             'filename_prefix': ('STRING', {'default': 'H3Deck/joined'})}}

    RETURN_TYPES = ()
    FUNCTION = 'join'
    OUTPUT_NODE = True
    CATEGORY = 'Render Deck'

    def join(self, video, folder, before, filename_prefix):
        # never fails the render: if joining goes wrong the piece is still kept, and H3 Deck joins it the old way
        try:
            return self._join(video, folder, before, filename_prefix)
        except Exception as e:
            print('[Render Deck] H3 join:', e)
            return {'ui': {'h3join_error': [str(e)]}}

    def _join(self, video, folder, before, filename_prefix):
        from comfy_api.latest import InputImpl, Types
        root = os.path.realpath(folder_paths.get_output_directory())
        sub = folder.replace('\\', '/').strip('/')
        # the take's folder can sit under either PC's subfolder (both PCs share the Dropbox output folder)
        cands = [sub, _pc() + '/' + sub] + [x + '/' + sub for x in sorted(os.listdir(root)) if os.path.isdir(os.path.join(root, x))]
        dirs = []
        for cand in cands:
            d = os.path.realpath(os.path.join(root, cand))
            if d.startswith(root + os.sep) and os.path.isdir(d) and d not in dirs:
                dirs.append(d)
        if not dirs:
            raise FileNotFoundError('no folder %s in the output folder' % folder)
        parts = []
        for i in range(1, int(before) + 1):
            tag = 'piece_%02d_' % i
            files = [os.path.join(d, f) for d in dirs for f in os.listdir(d) if f.startswith(tag) and f.lower().endswith('.mp4')]
            if not files:
                raise FileNotFoundError('piece %d is missing in %s' % (i, folder))
            parts.append(InputImpl.VideoFromFile(max(files, key=os.path.getmtime)))
        joined = InputImpl.VideoFromList(parts + [video], None, Types.VideoCodec.AUTO)
        out, filename, counter, subfolder, _ = folder_paths.get_save_image_path(filename_prefix, folder_paths.get_output_directory())
        name = '%s_%05d_.mp4' % (filename, counter)
        joined.save_to(os.path.join(out, name), format=Types.VideoContainer('mp4'), codec=Types.VideoCodec.AUTO)
        return {'ui': {'images': [{'filename': name, 'subfolder': subfolder, 'type': 'output'}], 'animated': (True,)}}


# ---------------------------------------------------------------------------------------------------------------------
# 🎬 H3 Film export (Jordan 2026-11-03, "a video editor for placing clips together"): the timeline becomes one mp4.
# Not a ComfyUI graph: that would hold every frame of the film in memory as float pictures, too much for Render's
# 16 GB. Here one frame (and a few seconds of sound) is held at a time, read from the clips and written straight out.
EXPORTS = {}


def _ex_find(f):
    """The clip's file. Its subfolder starts with the PC that rendered it; both PCs share the Dropbox output folder,
    and a PC may keep its own output folder, so the same path is also tried under each subfolder of this one."""
    root = os.path.realpath(folder_paths.get_output_directory())
    sub = str(f.get('subfolder') or '').replace('\\', '/').strip('/')
    name = os.path.basename(str(f.get('filename') or ''))
    tail = sub.split('/', 1)[1] if '/' in sub else ''
    subs = [x for x in sorted(os.listdir(root)) if os.path.isdir(os.path.join(root, x))]
    for cand in [sub] + [x + '/' + sub for x in subs] + ([tail] + [x + '/' + tail for x in subs] if tail else []):
        p = os.path.realpath(os.path.join(root, cand, name))
        if p.startswith(root + os.sep) and os.path.isfile(p) and p.lower().endswith(('.mp4', '.webm', '.mov', '.mkv')):
            return p
    raise FileNotFoundError('%s is not in the output folder' % name)


def _ex_xf(x):
    """⧉ a picture-in-picture track's size / turn / place (H3 Deck Films, 2026-11-13): s = size (1 = fitted inside the frame),
    r = turn in degrees clockwise, x / y = its middle as a share of the frame's width / height from the frame's middle,
    snd = its sound is mixed in. None = a full-frame clip (covers the tracks below)."""
    if not isinstance(x, dict):
        return None
    try:
        return {'s': max(0.05, min(2.0, float(x.get('s', 1)))), 'r': float(x.get('r', 0)) % 360.0,
                'x': max(-1.0, min(1.0, float(x.get('x', 0)))), 'y': max(-1.0, min(1.0, float(x.get('y', 0)))),
                'snd': x.get('snd') is not False}
    except Exception:
        return None


def _ex_plan(clips):
    """[(start, end, clip or None, overlays)] over the whole film: where full-frame clips overlap the upper track (lower
    number) wins, and stretches with no clip are black and silent. overlays = the ⧉ clips (with xf) on tracks above that
    full-frame clip, bottom one first; a full-frame clip on a track above an overlay covers it."""
    cs = []
    for c in clips:
        a, i, o = float(c['at']), float(c['in']), float(c['out'])
        if o - i > 0.01:
            cs.append(dict(c, at=max(0.0, a), in_=i, end=max(0.0, a) + o - i, track=int(c.get('track') or 0), xf=_ex_xf(c.get('xf'))))
    cs.sort(key=lambda c: c['track'])
    cuts = sorted({0.0} | {c['at'] for c in cs} | {c['end'] for c in cs})
    segs = []
    for a, b in zip(cuts, cuts[1:]):
        if b - a < 1e-4:
            continue
        m = (a + b) / 2
        base, ov = None, []
        for c in cs:
            if c['at'] <= m < c['end']:
                if c['xf']:
                    ov.append(c)
                else:
                    base = c
                    break
        ov = tuple(reversed(ov))
        if segs and segs[-1][2] is base and [id(x) for x in segs[-1][3]] == [id(x) for x in ov]:
            segs[-1][1] = b
        else:
            segs.append([a, b, base, ov])
    return segs


def _ex_pics(c, t0, n, tw, th, fps, mode):
    """n frames of clip c as PIL pictures of tw x th, cropped first when it has a ✂ crop."""
    k = c.get('crop')
    if not k:
        for fr in _ex_video(c['path'], t0, n, tw, th, fps, fmt='rgba' if mode == 'RGBA' else 'rgb24'):
            yield None if fr is None else fr.to_image().convert(mode)
        return
    from PIL import Image
    cw, ch = c['dims']
    box = (int(round(k['l'] * cw)), int(round(k['t'] * ch)), int(round(cw * (1 - k['r']))), int(round(ch * (1 - k['b']))))
    for fr in _ex_video(c['path'], t0, n, cw, ch, fps, fmt='rgb24'):
        yield None if fr is None else fr.to_image().crop(box).resize((tw, th), Image.BICUBIC).convert(mode)


def _ex_dims(c):
    """the clip's size after its ✂ crop"""
    cw, ch = c.get('dims') or (16, 9)
    k = c.get('crop')
    return (cw * (1 - k['l'] - k['r']), ch * (1 - k['t'] - k['b'])) if k else (cw, ch)


def _ex_fit(c, t0, n, W, H, fps):
    """🖼 a full-frame clip on the film's canvas (2026-11-13): a clip of another shape is scaled to fit inside it, with black
    bars, never stretched."""
    import av
    from PIL import Image
    cw, ch = _ex_dims(c) if c.get('dims') else (W, H)
    ca, fa = cw / float(max(1, ch)), W / float(H)
    if abs(ca / fa - 1) <= 0.02 and not c.get('crop'):
        yield from _ex_video(c['path'], t0, n, W, H, fps)
        return
    fw, fh = (W, W / ca) if ca > fa else (H * ca, H)
    fw, fh = max(2, int(round(fw))), max(2, int(round(fh)))
    if abs(ca / fa - 1) <= 0.02:
        fw, fh = W, H
    for pic in _ex_pics(c, t0, n, fw, fh, fps, 'RGB'):
        if pic is None:
            yield None
            continue
        im = Image.new('RGB', (W, H))
        im.paste(pic, ((W - fw) // 2, (H - fh) // 2))
        yield av.VideoFrame.from_image(im).reformat(format='yuv420p')


def _ex_over(o, t0, n, W, H, fps):
    """n frames of a ⧉ overlay clip as (PIL RGBA picture, left, top) to paste on a W x H frame: fitted inside the frame,
    sized by xf.s, turned by xf.r (clockwise, see-through corners) and centred at the frame's middle + (x * W, y * H)."""
    from PIL import Image
    xf, (cw, ch) = o['xf'], _ex_dims(o)
    fa, ca = W / float(H), cw / float(max(1, ch))
    fw, fh = (W, W / ca) if ca > fa else (H * ca, H)
    ow, oh = max(2, int(round(fw * xf['s']))), max(2, int(round(fh * xf['s'])))
    cx, cy = W / 2.0 + xf['x'] * W, H / 2.0 + xf['y'] * H
    r = xf['r']
    for im in _ex_pics(o, t0, n, ow, oh, fps, 'RGBA'):
        if im is None:
            yield None
            continue
        if abs(r) > 1e-3:
            im = im.rotate(-r, resample=Image.BICUBIC, expand=True)
        yield im, int(round(cx - im.width / 2.0)), int(round(cy - im.height / 2.0))


def _ex_video(path, t0, n, w, h, fps, fmt='yuv420p'):
    """n frames from t0 seconds into the clip, sized to the film. Runs out early = the last frame is held."""
    import av
    last = None
    with av.open(path) as src:
        vs = src.streams.video[0]
        if t0 > 0.5:
            src.seek(int(max(0.0, t0 - 1) / vs.time_base), stream=vs)
        got = 0
        for fr in src.decode(vs):
            if fr.time is not None and fr.time < t0 - 0.5 / fps:
                continue
            last = fr.reformat(width=w, height=h, format=fmt)
            yield last
            got += 1
            if got >= n:
                return
    for _ in range(n - got):
        yield last


def _ex_audio(path, t0, ns, rate):
    """ns samples of stereo sound from t0 seconds in, as a float32 (2, ns) array; silence where the clip has none."""
    import av, numpy as np
    out, have = [], 0
    try:
        with av.open(path) as src:
            if not src.streams.audio:
                return np.zeros((2, ns), np.float32)
            st = src.streams.audio[0]
            if t0 > 0.5:
                src.seek(int(max(0.0, t0 - 1) / st.time_base), stream=st)
            rs = av.AudioResampler(format='fltp', layout='stereo', rate=rate)
            skip = None
            for fr in src.decode(st):
                if skip is None:  # samples before t0 in the first decoded frame (seeking lands on a packet before it)
                    skip = max(0, int(round((t0 - (fr.time or 0.0)) * rate)))
                for r in rs.resample(fr):
                    a = r.to_ndarray().astype(np.float32).reshape(2, -1)
                    if skip:
                        k = min(skip, a.shape[1])
                        a, skip = a[:, k:], skip - k
                    out.append(a)
                    have += a.shape[1]
                if have >= ns:
                    break
    except Exception as e:
        print('[Render Deck] H3 export sound:', e)
    a = np.concatenate(out, axis=1)[:, :ns] if out else np.zeros((2, 0), np.float32)
    return np.pad(a, ((0, 0), (0, ns - a.shape[1]))) if a.shape[1] < ns else a


def _ex_run(job, clips):
    import av, numpy as np
    from fractions import Fraction
    try:
        segs = _ex_plan(clips)
        if not any(s[2] or s[3] for s in segs):
            raise ValueError('The timeline has no clips')
        for s in segs:
            for c in ([s[2]] if s[2] else []) + list(s[3]):
                if 'path' not in c:
                    c['path'] = _ex_find(c)
                if 'dims' not in c:
                    with av.open(c['path']) as src:
                        cc = src.streams.video[0].codec_context
                        c['dims'] = (cc.width or 16, cc.height or 9)
        with av.open(next((s[2]['path'] for s in segs if s[2]), None) or next(s[3][0]['path'] for s in segs if s[3])) as first:
            v0 = first.streams.video[0]
            fps = Fraction(v0.average_rate or 24).limit_denominator(1001)
            w, h = v0.codec_context.width // 2 * 2, v0.codec_context.height // 2 * 2
            cv = job.get('canvas')
            if cv:  # 🖼 the film's own shape (wide / tall / square), its long side as long as the first clip's
                L = max(w, h)
                w, h = (L, L * cv[1] / cv[0]) if cv[0] >= cv[1] else (L * cv[0] / cv[1], L)
                w, h = max(2, int(round(w)) // 2 * 2), max(2, int(round(h)) // 2 * 2)
            if job.get('preview'):
                w, h = max(2, int(w * 0.5) // 2 * 2), max(2, int(h * 0.5) // 2 * 2)
        rate, T = 48000, segs[-1][1]
        job['total'] = int(round(T * fps))
        if job.get('preview'):
            subfolder = 'H3Film/_preview'
            out = os.path.join(folder_paths.get_output_directory(), subfolder)
            name = job['name'] + '_' + job['id'][:6] + '.mp4'
            os.makedirs(out, exist_ok=True)
            for old in os.listdir(out):  # only the newest preview of each film is kept
                if old.startswith(job['name'] + '_') and old.endswith('.mp4') and len(old) == len(name):
                    try:
                        os.remove(os.path.join(out, old))
                    except Exception:
                        pass
        else:
            out, filename, counter, subfolder, _ = folder_paths.get_save_image_path('H3Film/' + job['name'], folder_paths.get_output_directory())
            os.makedirs(out, exist_ok=True)
            name = '%s_%05d_.mp4' % (filename, counter)
        full = os.path.join(out, name)
        with av.open(full + '.part', 'w', format='mp4', options={'movflags': 'faststart'}) as dst:
            codec = next(c for c in ('libx264', 'h264', 'libopenh264', 'mpeg4') if c in av.codecs_available)
            vo = dst.add_stream(codec, rate=fps)
            vo.width, vo.height, vo.pix_fmt = w, h, 'yuv420p'
            if codec == 'libx264':
                vo.options = {'crf': '26', 'preset': 'veryfast'} if job.get('preview') else {'crf': '17', 'preset': 'medium'}
            ao = dst.add_stream('aac', rate=rate)
            ao.layout = 'stereo'
            black = av.VideoFrame.from_ndarray(np.zeros((h, w, 3), np.uint8), format='rgb24').reformat(format='yuv420p')
            vi, si = 0, 0
            for a, b, c, ovs in segs:
                if job.get('cancel'):
                    raise RuntimeError('Stopped')
                n = int(round(b * fps)) - vi
                frames = (_ex_fit(c, c['in_'] + a - c['at'], n, w, h, float(fps)) if job.get('canvas') or c.get('crop') else _ex_video(c['path'], c['in_'] + a - c['at'], n, w, h, float(fps))) if c else (black for _ in range(n))
                overs = [_ex_over(o, o['in_'] + a - o['at'], n, w, h, float(fps)) for o in ovs]
                for fr in frames:
                    fr = fr or black
                    if overs:  # ⧉ picture-in-picture tracks drawn over the full-frame picture, bottom one first
                        im = fr.to_image().convert('RGB')
                        for g in overs:
                            p = next(g, None)
                            if p:
                                im.paste(p[0], (p[1], p[2]), p[0])
                        fr = av.VideoFrame.from_image(im).reformat(format='yuv420p')
                    fr.pts, fr.time_base = vi, Fraction(1) / fps
                    for p in vo.encode(fr):
                        dst.mux(p)
                    vi += 1
                    job['done'] = vi
                    if job.get('cancel'):
                        raise RuntimeError('Stopped')
                ns = int(round(b * rate)) - si
                snd = _ex_audio(c['path'], c['in_'] + a - c['at'], ns, rate) if c else np.zeros((2, ns), np.float32)
                for o in ovs:
                    if o['xf']['snd']:
                        snd = snd + _ex_audio(o['path'], o['in_'] + a - o['at'], ns, rate)
                if ovs:
                    snd = np.clip(snd, -1.0, 1.0).astype(np.float32)
                for k in range(0, ns, 4096):
                    af = av.AudioFrame.from_ndarray(np.ascontiguousarray(snd[:, k:k + 4096]), format='fltp', layout='stereo')
                    af.sample_rate, af.pts, af.time_base = rate, si + k, Fraction(1, rate)
                    for p in ao.encode(af):
                        dst.mux(p)
                si += ns
            for st in (vo, ao):
                for p in st.encode(None):
                    dst.mux(p)
        os.replace(full + '.part', full)
        job.update(state='done', file={'filename': name, 'subfolder': subfolder, 'type': 'output'}, t_done=time.time())
    except Exception as e:
        print('[Render Deck] H3 export:', e)
        job.update(state='failed', error=str(e), t_done=time.time())
        try:
            if 'full' in locals() and os.path.exists(full + '.part'):
                os.remove(full + '.part')
        except Exception:
            pass


# ---------------------------------------------------------------------------------------------------------------------
# ⚡ scrub copies (Jordan 2026-11-14, "Is there any way to improve the playback and scrubbing for the video edits?"):
# the phone plays and scrubs a small copy of each clip instead of the full one over Tailscale. Long side 640, a keyframe
# every 6 frames (any spot is at most 5 frames from one, so a seek is instant), same frame rate, length and sound as the
# clip, moov at the front. Made once, kept in user/render_deck_h3proxy next to the helper (newest 400 kept), then the
# phone keeps its own copy too. GET /renderdeck/h3proxy?filename&subfolder&type = the copy (made first if it's new).
PX_DIR = os.path.join(USER_DIR, 'render_deck_h3proxy')
PX_LONG, PX_GOP, PX_KEEP = 640, 6, 400
_px_busy = {}
_px_sem = None


def _px_path(src):
    import hashlib
    st = os.stat(src)
    k = hashlib.sha1(('%s|%d|%d|v1' % (os.path.realpath(src), st.st_size, int(st.st_mtime))).encode('utf-8')).hexdigest()[:24]
    return os.path.join(PX_DIR, k + '.mp4')


def _px_make(src, out):
    import av, numpy as np
    from fractions import Fraction
    with av.open(src) as f:
        vs = f.streams.video[0]
        fps = Fraction(vs.average_rate or 24).limit_denominator(1001)
        cw, ch = vs.codec_context.width or 16, vs.codec_context.height or 9
        dur = float(vs.duration * vs.time_base) if vs.duration else (f.duration / 1e6 if f.duration else 0.0)
        n = int(vs.frames or 0) or max(1, int(round(dur * float(fps))))
        snd = bool(f.streams.audio)
    k = PX_LONG / float(max(cw, ch))
    w, h = (cw, ch) if k >= 1 else (cw * k, ch * k)
    w, h = max(2, int(round(w)) // 2 * 2), max(2, int(round(h)) // 2 * 2)
    rate = 48000
    os.makedirs(PX_DIR, exist_ok=True)
    with av.open(out + '.part', 'w', format='mp4', options={'movflags': 'faststart'}) as dst:
        codec = next(c for c in ('libx264', 'h264', 'libopenh264', 'mpeg4') if c in av.codecs_available)
        vo = dst.add_stream(codec, rate=fps)
        vo.width, vo.height, vo.pix_fmt = w, h, 'yuv420p'
        vo.codec_context.gop_size = PX_GOP
        if codec == 'libx264':
            vo.options = {'crf': '27', 'preset': 'veryfast', 'keyint_min': str(PX_GOP), 'sc_threshold': '0', 'bf': '0'}
        ao = None
        if snd:  # (every stream is added before anything is written)
            ao = dst.add_stream('aac', rate=rate)
            ao.layout = 'stereo'
        for i, fr in enumerate(_ex_video(src, 0.0, n, w, h, float(fps))):
            if fr is None:
                break
            fr.pts, fr.time_base = i, Fraction(1) / fps
            for p in vo.encode(fr):
                dst.mux(p)
        for p in vo.encode(None):
            dst.mux(p)
        if ao:
            ns = int(round(n / float(fps) * rate))
            a = _ex_audio(src, 0.0, ns, rate)
            for k0 in range(0, ns, 4096):
                af = av.AudioFrame.from_ndarray(np.ascontiguousarray(a[:, k0:k0 + 4096]), format='fltp', layout='stereo')
                af.sample_rate, af.pts, af.time_base = rate, k0, Fraction(1, rate)
                for p in ao.encode(af):
                    dst.mux(p)
            for p in ao.encode(None):
                dst.mux(p)
    os.replace(out + '.part', out)
    try:  # keep the newest PX_KEEP copies
        old = sorted((os.path.join(PX_DIR, x) for x in os.listdir(PX_DIR) if x.endswith('.mp4')), key=os.path.getmtime)
        for x in old[:-PX_KEEP]:
            os.remove(x)
    except Exception:
        pass


@routes.get('/renderdeck/h3proxy')
async def h3proxy(request):
    global _px_sem
    try:
        q = request.query
        src = _ex_find({'filename': q.get('filename') or '', 'subfolder': q.get('subfolder') or ''})
        out = _px_path(src)
        if not os.path.isfile(out):
            if _px_sem is None:
                _px_sem = asyncio.Semaphore(2)  # (two at a time: the CPU stays free for ComfyUI)
            fut = _px_busy.get(out)
            if fut is None:
                async def run():
                    async with _px_sem:
                        if not os.path.isfile(out):
                            await asyncio.get_event_loop().run_in_executor(None, _px_make, src, out)
                fut = _px_busy[out] = asyncio.ensure_future(run())
                fut.add_done_callback(lambda _f: _px_busy.pop(out, None))
            await asyncio.shield(fut)
        return web.FileResponse(out, headers={'Content-Type': 'video/mp4', 'Cache-Control': 'max-age=31536000, immutable', 'X-H3-Proxy': '1'})
    except FileNotFoundError as e:
        return web.json_response({'error': str(e)}, status=404)
    except Exception as e:
        print('[Render Deck] scrub copy:', e)
        return web.json_response({'error': str(e)}, status=500)



# ---------------------------------------------------------------------------------------------------------------------
# 🎞 scrub frames (Jordan 2026-11-19, "Optimize the hell out of the video scrubbing and playback"): every frame of a clip as a
# small JPEG (long side 384), all in one file, so the phone draws the frame under the needle straight onto a canvas while a finger
# swipes the timeline: no video seeking at all until the finger stops. Made from the ⚡ scrub copy when it's there (quicker to
# read), else from the clip. Long videos (a ⚡ preview of a whole film) keep every 2nd/3rd… frame, at most ST_MAX frames.
# GET /renderdeck/h3strip?filename&subfolder&type = b'H3S1' + uint32 LE length of a JSON head {fps, n, w, h, offs} + the JPEGs
# (frame i = data[offs[i]:offs[i+1]], counted from the end of the head; fps = frames per second of the strip itself).
ST_DIR = os.path.join(USER_DIR, 'render_deck_h3strip')
ST_LONG, ST_Q, ST_MAX, ST_KEEP = 384, 72, 720, 400
_st_busy = {}
_st_sem = None


def _st_path(src):
    return os.path.join(ST_DIR, os.path.basename(_px_path(src))[:-4] + '.h3s')


def _st_make(src, out):
    import av, io, json, struct
    from fractions import Fraction
    px = _px_path(src)
    rd = px if os.path.isfile(px) else src
    with av.open(rd) as f:
        vs = f.streams.video[0]
        vs.thread_type = 'AUTO'
        fps = float(Fraction(vs.average_rate or 24).limit_denominator(1001)) or 24.0
        cw, ch = vs.codec_context.width or 16, vs.codec_context.height or 9
        dur = float(vs.duration * vs.time_base) if vs.duration else (f.duration / 1e6 if f.duration else 0.0)
        n0 = int(vs.frames or 0) or max(1, int(round(dur * fps)))
        step = max(1, -(-n0 // ST_MAX), 2 if fps > 31 else 1)
        k = min(1.0, ST_LONG / float(max(cw, ch)))
        w, h = max(2, int(round(cw * k))), max(2, int(round(ch * k)))
        jpgs, i = [], 0
        for fr in f.decode(vs):
            if i % step == 0:
                b = io.BytesIO()
                fr.reformat(width=w, height=h, format='rgb24').to_image().save(b, 'JPEG', quality=ST_Q)
                jpgs.append(b.getvalue())
            i += 1
    if not jpgs:
        raise ValueError('no frames in ' + os.path.basename(src))
    offs, at = [], 0
    for j in jpgs:
        offs.append(at)
        at += len(j)
    offs.append(at)
    head = json.dumps({'fps': fps / step, 'n': len(jpgs), 'w': w, 'h': h, 'offs': offs}).encode('utf-8')
    os.makedirs(ST_DIR, exist_ok=True)
    with open(out + '.part', 'wb') as o:
        o.write(b'H3S1' + struct.pack('<I', len(head)) + head)
        for j in jpgs:
            o.write(j)
    os.replace(out + '.part', out)
    try:  # keep the newest ST_KEEP
        old = sorted((os.path.join(ST_DIR, x) for x in os.listdir(ST_DIR) if x.endswith('.h3s')), key=os.path.getmtime)
        for x in old[:-ST_KEEP]:
            os.remove(x)
    except Exception:
        pass


@routes.get('/renderdeck/h3strip')
async def h3strip(request):
    global _st_sem
    try:
        q = request.query
        src = _ex_find({'filename': q.get('filename') or '', 'subfolder': q.get('subfolder') or ''})
        out = _st_path(src)
        if not os.path.isfile(out):
            if _st_sem is None:
                _st_sem = asyncio.Semaphore(2)
            fut = _st_busy.get(out)
            if fut is None:
                async def run():
                    async with _st_sem:
                        if not os.path.isfile(out):
                            await asyncio.get_event_loop().run_in_executor(None, _st_make, src, out)
                fut = _st_busy[out] = asyncio.ensure_future(run())
                fut.add_done_callback(lambda _f: _st_busy.pop(out, None))
            await asyncio.shield(fut)
        return web.FileResponse(out, headers={'Content-Type': 'application/octet-stream', 'Cache-Control': 'max-age=31536000, immutable', 'X-H3-Strip': '1'})
    except FileNotFoundError as e:
        return web.json_response({'error': str(e)}, status=404)
    except Exception as e:
        print('[Render Deck] scrub frames:', e)
        return web.json_response({'error': str(e)}, status=500)

def _ex_crop(x):
    """✂ the share cut off each edge {l, t, r, b} (0..0.45 each); None = no crop."""
    if not isinstance(x, dict):
        return None
    try:
        k = {e: max(0.0, min(0.45, float(x.get(e) or 0))) for e in 'ltrb'}
        return k if any(k.values()) else None
    except Exception:
        return None


def _ex_canvas(x):
    """🖼 the film's canvas shape [w, h] (e.g. [16, 9], [9, 16], [1, 1]); None = the first clip's size, as before."""
    try:
        a, b = float(x[0]), float(x[1])
        return (a, b) if a > 0 and b > 0 and 0.2 < a / b < 5 else None
    except Exception:
        return None


@routes.post('/renderdeck/h3export')
async def h3export(request):
    """{name, clips:[{filename, subfolder, in, out, at, track, xf?}], canvas?:[w, h]} (seconds; track 0 is the top one; xf = ⧉ size/turn/place,
    see _ex_xf) -> {id, ov:1, cv:1} (ov / cv tell the app this helper draws picture-in-picture tracks / fits clips into the canvas)"""
    try:
        import threading
        body = await request.json()
        clips = [{'filename': str(c['filename']), 'subfolder': str(c.get('subfolder') or ''), 'in': float(c['in']), 'out': float(c['out']),
                  'at': float(c['at']), 'track': int(c.get('track') or 0), 'xf': _ex_xf(c.get('xf')), 'crop': _ex_crop(c.get('crop'))} for c in body.get('clips', [])][:500]
        if not clips:
            raise ValueError('The timeline has no clips')
        name = re.sub(r'[^\w\- ]+', '_', str(body.get('name') or 'film')).strip()[:60] or 'film'
        for k in [k for k, j in EXPORTS.items() if j.get('t_done') and time.time() - j['t_done'] > 86400]:
            EXPORTS.pop(k, None)
        jid = uuid.uuid4().hex[:12]
        EXPORTS[jid] = job = {'id': jid, 'name': name, 'state': 'working', 'done': 0, 'total': 0, 't_added': time.time(),
                              'ov': 1, 'cv': 1, 'canvas': _ex_canvas(body.get('canvas')), 'preview': bool(body.get('preview'))}  # ⚡ H3 Deck's playback preview: half size, fast encode, one file per film (overwritten)
        threading.Thread(target=_ex_run, args=(job, clips), daemon=True).start()
        return web.json_response(job)
    except Exception as e:
        return web.json_response({'error': str(e)}, status=400)


@routes.get('/renderdeck/h3export')
async def h3export_get(request):
    j = EXPORTS.get(request.query.get('id') or '')
    return web.json_response(j if j else {'error': 'No such export (ComfyUI restarted?)'}, status=200 if j else 404)


@routes.post('/renderdeck/h3export/cancel')
async def h3export_cancel(request):
    j = EXPORTS.get((await request.json()).get('id') or '')
    if j:
        j['cancel'] = True
    return web.json_response({'ok': bool(j)})

# ---------------------------------------------------------------------------------------------------------------------
# ✨ 4K finish (Jordan 2026-11-07, "the really crisp almost 4k video look"): an exported film is
#  1. smoothed to twice the frame rate with RIFE (ComfyUI-VFI's IFNet, v4.26 weights), skipping hard cuts,
#  2. sharpened 4x with Real-ESRGAN's anime video model (realesr-animevideov3: clean lines, no fake skin texture),
#     then sized so the long side is 3840,
#  3. written as a high-bitrate HEVC (NVENC on the card when it can, else x265 / x264), sound copied as it is.
# One frame at a time, like the export (a 4K film as float pictures would not fit in 16 GB). The block between the
# >>> / <<< marks needs only torch, av and spandrel, so it can be tried outside ComfyUI too.
# >>> finish4k
FIN_UP_URL = 'https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesr-animevideov3.pth'
# the upscaler per look (Jordan 2026-11-07: "the videos i make are usually live action"): Real-ESRGAN's general model is the same small,
# fast video-friendly kind as the anime one, but trained on real photos, so skin and hair stay photographic instead of painted
FIN_UPS = {'live': ('realesr-general-x4v3.pth', 'https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesr-general-x4v3.pth'),
           'anime': ('realesr-animevideov3.pth', FIN_UP_URL)}
FIN_RIFE_URL = 'https://huggingface.co/hzwer/RIFE/resolve/main/RIFEv4.26_0921.zip'


def fin_rife(vfi_dir, dev):
    """ComfyUI-VFI's RIFE IFNet with flownet.pkl (in rife/train_log), or raise."""
    import sys, torch
    ck = os.path.join(vfi_dir, 'rife', 'train_log', 'flownet.pkl')
    if not os.path.isfile(ck):
        raise FileNotFoundError('no RIFE weights (flownet.pkl)')
    if vfi_dir not in sys.path:
        sys.path.insert(0, vfi_dir)
    from rife.train_log.IFNet_HDv3 import IFNet
    sd = torch.load(ck, map_location='cpu', weights_only=True)
    sd = {(k[7:] if k.startswith('module.') else k): v for k, v in sd.items()}
    net = IFNet()
    r = net.load_state_dict(sd, strict=False)
    if r.missing_keys:  # a silent strict=False miss would leave random weights
        raise RuntimeError('RIFE weights did not fit (%d missing, e.g. %s)' % (len(r.missing_keys), r.missing_keys[0]))
    return net.eval().to(dev)


def fin_codec(W, H, fps):
    """the best encoder that really opens at this size: NVENC HEVC, x265, x264"""
    import av, io, numpy as np
    for name, opts in (('hevc_nvenc', {'preset': 'p5', 'tune': 'hq', 'rc': 'vbr', 'cq': '18', 'b': '0', 'profile': 'main'}),
                       ('libx265', {'crf': '17', 'preset': 'medium'}),
                       ('libx264', {'crf': '15', 'preset': 'medium'})):
        if name not in av.codecs_available:
            continue
        try:
            with av.open(io.BytesIO(), 'w', format='mp4') as t:
                s = t.add_stream(name, rate=fps)
                s.width, s.height, s.pix_fmt, s.options = W, H, 'yuv420p', opts
                f = av.VideoFrame.from_ndarray(np.zeros((H, W, 3), np.uint8), format='rgb24').reformat(format='yuv420p')
                for p in s.encode(f):
                    t.mux(p)
                for p in s.encode(None):
                    t.mux(p)
            return name, opts
        except Exception as e:
            print('[Render Deck] 4K finish: %s did not open (%s)' % (name, e))
    raise RuntimeError('no video encoder opened')


def fin_run(src, dst, up_path, vfi_dir=None, long_side=3840, smooth=True, job=None, temp=None, out_fps=None, loop=False, a=None, b=None, audio=True, noup=False):
    """src mp4 -> dst mp4 (4K, smoothed, sharpened). job: dict for done/total/note/cancel; temp(): GPU degrees C or None.
    out_fps: the smoothed frame rate (None = twice the clip's; 60 for 24 fps clips = 2.5x, Jordan 2026-11-07 "the 60fps 4k look"):
    each new frame sits at its own moment between two of the clip's frames and RIFE paints it at that moment.
    loop: the clip plays on repeat (H3 Deck 🔁, Jordan 2026-11-17 "it stutters at the end"): the frames after its last one are painted
    toward its FIRST frame instead of holding the last one, so the turn moves like every other frame.
    a / b: only the stretch from a to b seconds (🏭 Reel splits a finish at its cuts over both PCs, Jordan 2026-11-30); the part's
    last frame is held (it ends on a cut). audio=False leaves the sound out (the join puts the whole film's sound back)."""
    import av, numpy as np, torch
    import torch.nn.functional as F
    from fractions import Fraction
    from spandrel import ModelLoader
    job = job if job is not None else {}
    dev = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
    # noup (Jordan 2026-12-01: "just the frame rate increase without the terrible looking 4k upscale"): RIFE only, the clip's own size, no ESRGAN
    up, half = None, False
    if not noup:
        d = ModelLoader().load_from_file(up_path)
        up, k_up = d.model.eval().to(dev), int(d.scale or 4)
        half = dev.type == 'cuda' and d.supports_half
        if half:
            up = up.half()
    rife = None
    if smooth:
        try:
            rife = fin_rife(vfi_dir or '', dev)
        except Exception as e:
            job['note'] = 'not smoothed: ' + str(e)
            print('[Render Deck] 4K finish:', job['note'])
    with av.open(src) as s:
        vs = s.streams.video[0]
        fps = Fraction(vs.average_rate or 24).limit_denominator(1001)
        w0, h0 = vs.codec_context.width, vs.codec_context.height
        n0 = vs.frames or (int(round(float(vs.duration * vs.time_base) * fps)) if vs.duration else 0)
    k = 1.0 if noup else long_side / max(w0, h0)
    W, H = int(round(w0 * k / 2)) * 2, int(round(h0 * k / 2)) * 2
    ofps = (Fraction(out_fps).limit_denominator(1001) if out_fps and out_fps > fps else fps * 2) if rife else fps
    step = fps / ofps  # how far through the clip each new frame moves, in the clip's frames
    a_f = max(0, int(round(float(a) * fps))) if a else 0
    b_f = int(round(float(b) * fps)) if b else None
    if b_f is not None and n0:
        b_f = min(b_f, n0)
    loop = loop and b_f is None and not a_f
    job['total'] = int(round(max(0, (b_f if b_f is not None else (n0 or 0)) - a_f) / step))
    job['size'] = '%dx%d' % (W, H)
    job['fps'] = float(ofps)
    codec, opts = fin_codec(W, H, ofps)
    job['codec'] = codec
    m = 128  # RIFE wants sizes in steps of 128 (zero padding right and bottom, cropped after)
    ph, pw = (h0 + m - 1) // m * m, (w0 + m - 1) // m * m

    def mid(a, b, t=0.5):
        if float((a - b).abs().mean()) > 0.18:  # a hard cut: no blend across it
            return a if t < 0.5 else b
        x = F.pad(torch.cat((a, b), 1), (0, pw - w0, 0, ph - h0))
        with torch.autocast(dev.type, dtype=torch.float16, enabled=dev.type == 'cuda'):
            merged = rife(x, float(t), [16, 8, 4, 2, 1])[2]
        return merged[-1][:, :, :h0, :w0].float().clamp(0, 1)

    def big(t):
        if up is None:
            y = t if (t.shape[2], t.shape[3]) == (H, W) else F.interpolate(t, size=(H, W), mode='bicubic', align_corners=False, antialias=True)
            return (y.clamp(0, 1)[0].permute(1, 2, 0) * 255 + 0.5).byte().cpu().numpy()
        y = up(t.half() if half else t).float()
        y = F.interpolate(y, size=(H, W), mode='bicubic', align_corners=False, antialias=True).clamp(0, 1)
        return (y[0].permute(1, 2, 0) * 255 + 0.5).byte().cpu().numpy()

    with av.open(src) as s, av.open(dst, 'w', format='mp4', options={'movflags': 'faststart'}) as o:
        vs = s.streams.video[0]
        vo = o.add_stream(codec, rate=ofps)
        vo.width, vo.height, vo.pix_fmt, vo.options = W, H, 'yuv420p', opts
        if codec != 'libx264':
            try:
                vo.codec_tag = 'hvc1'  # so iPhone Photos plays HEVC
            except Exception:
                pass
        aud = s.streams.audio[0] if s.streams.audio and audio else None
        ao = o.add_stream_from_template(aud) if aud is not None else None
        n = [0]

        def put(arr):
            fr = av.VideoFrame.from_ndarray(arr, format='rgb24').reformat(format='yuv420p')
            fr.pts, fr.time_base = n[0], Fraction(1) / ofps
            for p in vo.encode(fr):
                o.mux(p)
            n[0] += 1
            job['done'] = n[0]
            if n[0] % 24 == 0 and temp:  # Render: cool off rather than pass 85 C
                t = temp()
                while t and t > 84 and not job.get('cancel'):
                    job['note'] = 'cooling down (GPU %d C)' % t
                    time.sleep(5)
                    t = temp()
                if job.get('note', '').startswith('cooling'):
                    job['note'] = ''
            if job.get('cancel'):
                raise RuntimeError('Stopped')

        prev, i, k, first = None, 0, [0], None  # i: the clip frame prev is; k: the next new frame, at clip time k * step

        def span(a, b, lo):  # the new frames between clip frames lo and lo + 1
            while k[0] * step < lo + 1:
                f = k[0] * step - lo
                put(big(a) if f == 0 or b is None else big(mid(a, b, f)))
                k[0] += 1
        with torch.no_grad():
            fi = -1
            for fr in s.decode(vs):
                fi += 1
                if fi < a_f:
                    continue
                if b_f is not None and fi >= b_f:
                    break
                cur = torch.from_numpy(fr.to_ndarray(format='rgb24')).to(dev).permute(2, 0, 1)[None].float() / 255
                if prev is not None:
                    span(prev, cur if rife is not None else None, i)
                    i += 1
                elif loop:
                    first = cur
                prev = cur
            if prev is not None:
                span(prev, first if rife is not None else None, i)  # the last frame is held (a loop: painted on into its first)
        for p in vo.encode(None):
            o.mux(p)
        if ao is not None:  # the sound as it is, no re-encode
            s.seek(0)
            for p in s.demux(aud):
                if p.dts is None:
                    continue
                p.stream = ao
                o.mux(p)
    job['total'] = n[0]
    return {'size': job['size'], 'fps': job['fps'], 'frames': n[0], 'codec': codec, 'smoothed': rife is not None}
# <<< finish4k


FINISHES = {}
# (Jordan 2026-11-29, Reel 📺 Finish: "it just needs to wait its turn") a finish runs on the GPU in a thread of ComfyUI's own process, so
# a render ComfyUI started beside it crashed the NVIDIA driver (Render 19:38: finish began 6 s after an H3 render was taken off the line).
# While FIN_HOLD is set, ComfyUI's worker takes nothing new off its line: those jobs wait (shown as waiting) and start when it's done.
FIN_HOLD = {'on': False}


def _fin_hold_install():
    q = PromptServer.instance.prompt_queue
    if getattr(q, '_rd_fin_hold', False):
        return
    orig = q.get

    def get(*a, **kw):
        if FIN_HOLD['on']:
            t = kw.get('timeout', a[0] if a else None)
            time.sleep(1.0 if t is None else max(0.05, min(float(t), 1.0)))
            return None
        return orig(*a, **kw)
    q.get = get
    q._rd_fin_hold = True


def _fin_temp():
    try:
        import subprocess
        r = subprocess.run(['nvidia-smi', '--query-gpu=temperature.gpu', '--format=csv,noheader,nounits'], capture_output=True, text=True, timeout=5)
        return int(r.stdout.strip().splitlines()[0])
    except Exception:
        return None


def _fin_fetch(url, path, member=None):
    """download url to path (member: the file to take out of a zip)"""
    import urllib.request, zipfile, tempfile
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + '.part'
    with urllib.request.urlopen(url, timeout=60) as r, open(tmp, 'wb') as f:
        shutil.copyfileobj(r, f, 1 << 20)
    if member:
        with zipfile.ZipFile(tmp) as z:
            name = next((n for n in z.namelist() if n.replace('\\', '/').endswith('/' + member) or n == member), None)
            if not name:
                raise FileNotFoundError(member + ' is not in ' + url)
            with z.open(name) as a, open(path + '.x', 'wb') as b:
                shutil.copyfileobj(a, b, 1 << 20)
        os.remove(tmp)
        tmp = path + '.x'
    os.replace(tmp, path)


def _fin_job(job, src):
    try:
        import comfy.model_management as mm
        job['note'] = 'waiting for ComfyUI to finish what it is rendering'
        try:
            _fin_hold_install()
        except Exception as e:
            print('[Render Deck] 4K finish: could not hold the queue:', e)

        def left():
            try:
                return PromptServer.instance.prompt_queue.get_tasks_remaining()  # waiting + the one running
            except Exception:
                return 0
        while not job.get('cancel'):  # the card is shared: start once ComfyUI's queue is empty, then hold it
            if left() == 0:
                FIN_HOLD['on'] = True
                if left() == 0:  # (nothing slipped in between: the worker may have just taken one)
                    break
                FIN_HOLD['on'] = False
            time.sleep(3)
        if job.get('cancel'):
            raise RuntimeError('Stopped')
        job['note'] = 'getting ready'
        upn, upu = FIN_UPS.get(job.get('look') or 'live', FIN_UPS['live'])
        up = folder_paths.get_full_path('upscale_models', upn)
        if not up and not job.get('noup'):
            up = os.path.join(folder_paths.get_folder_paths('upscale_models')[0], upn)
            job['note'] = 'downloading the upscaler (' + upn + ')'
            _fin_fetch(upu, up)
        vfi = os.path.join(os.path.dirname(os.path.realpath(__file__)), 'ComfyUI-VFI')
        if job.get('smooth') and os.path.isdir(os.path.join(vfi, 'rife', 'train_log')) and not os.path.isfile(os.path.join(vfi, 'rife', 'train_log', 'flownet.pkl')):
            job['note'] = 'downloading the RIFE smoothing model'
            try:
                _fin_fetch(FIN_RIFE_URL, os.path.join(vfi, 'rife', 'train_log', 'flownet.pkl'), 'flownet.pkl')
            except Exception as e:
                print('[Render Deck] 4K finish RIFE download:', e)
        mm.unload_all_models()
        mm.soft_empty_cache()
        job['note'] = ''
        part = job.get('part')
        out = os.path.join(os.path.dirname(src), os.path.splitext(os.path.basename(src))[0] + ('_smooth' if job.get('noup') else '_4K') + ('_p%d' % part if part is not None else '') + '.mp4')
        r = fin_run(src, out + '.part.mp4', up, vfi, int(job.get('long') or 3840), bool(job.get('smooth')), job, _fin_temp, job.get('fps_out'), bool(job.get('loop')),
                    job.get('a'), job.get('b'), part is None, bool(job.get('noup')))
        os.replace(out + '.part.mp4', out)
        root = os.path.realpath(folder_paths.get_output_directory())
        sub = os.path.relpath(os.path.dirname(out), root).replace('\\', '/')
        job.update(r, state='done', file={'filename': os.path.basename(out), 'subfolder': sub, 'type': 'output'}, t_done=time.time())
    except Exception as e:
        print('[Render Deck] 4K finish:', e)
        job.update(state='failed', error=str(e), t_done=time.time())
        try:
            if 'out' in locals() and os.path.exists(out + '.part.mp4'):
                os.remove(out + '.part.mp4')
        except Exception:
            pass
    finally:
        FIN_HOLD['on'] = False  # the line moves again
        try:
            import torch
            torch.cuda.empty_cache()
        except Exception:
            pass


@routes.post('/renderdeck/h3finish')
async def h3finish(request):
    """{filename, subfolder, long?, smooth?} (an exported film) -> {id}; the 4K file lands next to it as <name>_4K.mp4"""
    try:
        import threading
        body = await request.json()
        src = _ex_find({'filename': str(body['filename']), 'subfolder': str(body.get('subfolder') or '')})
        for k in [k for k, j in FINISHES.items() if j.get('t_done') and time.time() - j['t_done'] > 86400]:
            FINISHES.pop(k, None)
        if any(j['state'] == 'working' for j in FINISHES.values()):
            raise ValueError('A 4K finish is already running on this PC')
        jid = uuid.uuid4().hex[:12]
        FINISHES[jid] = job = {'id': jid, 'state': 'working', 'done': 0, 'total': 0, 'note': '', 't_added': time.time(),
                               'long': max(1280, min(3840, int(body.get('long') or 3840))), 'smooth': body.get('smooth', True) is not False,
                               'look': 'anime' if body.get('look') == 'anime' else 'live',
                               'fps_out': 60 if int(body.get('fps') or 0) == 60 else None, 'loop': body.get('loop') is True,
                               'noup': body.get('up') is False}  # (frame rate only: no ESRGAN, the export's own size)
        if body.get('part') is not None:  # 🏭 one stretch of a finish split over both PCs: <name>_4K_p<part>.mp4, no sound
            job.update(part=int(body['part']), a=max(0.0, float(body.get('a') or 0)), b=float(body['b']) if body.get('b') not in (None, '') else None)
        threading.Thread(target=_fin_job, args=(job, src), daemon=True).start()
        return web.json_response(job)
    except Exception as e:
        return web.json_response({'error': str(e)}, status=400)


@routes.get('/renderdeck/h3finish')
async def h3finish_get(request):
    j = FINISHES.get(request.query.get('id') or '')
    return web.json_response(j if j else {'error': 'No such 4K finish (ComfyUI restarted?)'}, status=200 if j else 404)


@routes.post('/renderdeck/h3finish/cancel')
async def h3finish_cancel(request):
    j = FINISHES.get((await request.json()).get('id') or '')
    if j:
        j['cancel'] = True
    return web.json_response({'ok': bool(j)})


# 🏭 (Jordan 2026-11-30, Reel "Split the work" stage 2) a 📺 finish split at the film's cuts: each PC finishes its stretch
# (<name>_4K_p0.mp4, _p1 … without sound), then one PC joins them into <name>_4K.mp4 with the film's own sound. The parts are put
# end to end as they are when they were encoded alike, else they are decoded and encoded once more (same encoder choice).
def fin_join(paths, src, dst, job=None):
    import av
    from fractions import Fraction
    job = job if job is not None else {}
    ins = [av.open(p) for p in paths]
    try:
        vs = [i.streams.video[0] for i in ins]
        cc = [v.codec_context for v in vs]
        same = len({(c.name, c.width, c.height, c.pix_fmt, bytes(c.extradata or b'')) for c in cc}) == 1
        fps = Fraction(vs[0].average_rate or 48).limit_denominator(1001)
        job['total'] = sum(int(v.frames or 0) for v in vs) or 0
        job['done'] = 0
        with av.open(src) as s0, av.open(dst, 'w', format='mp4', options={'movflags': 'faststart'}) as o:
            aud = s0.streams.audio[0] if s0.streams.audio else None
            if same:
                vo = o.add_stream_from_template(vs[0])
                if cc[0].name == 'hevc':
                    try:
                        vo.codec_tag = 'hvc1'
                    except Exception:
                        pass
            else:
                codec, opts = fin_codec(cc[0].width, cc[0].height, fps)
                vo = o.add_stream(codec, rate=fps)
                vo.width, vo.height, vo.pix_fmt, vo.options = cc[0].width, cc[0].height, 'yuv420p', opts
                if codec != 'libx264':
                    try:
                        vo.codec_tag = 'hvc1'
                    except Exception:
                        pass
            ao = o.add_stream_from_template(aud) if aud is not None else None
            off, n, last = 0.0, 0, None  # seconds of film already written; frames written; the last decode time written (s)
            for i, v in zip(ins, vs):
                end, sh = off, None
                if same:
                    for pk in i.demux(v):
                        if pk.dts is None or pk.pts is None:
                            continue
                        tb = pk.time_base or v.time_base
                        if sh is None:  # (a part that starts with B-frames decodes a hair early: nudge it past the part before)
                            sh = int(round(off / tb))
                            if last is not None and float((pk.dts + sh) * tb) <= last:
                                sh += int((last - float((pk.dts + sh) * tb)) / tb) + 1
                        pk.pts += sh
                        pk.dts += sh
                        last = float(pk.dts * tb)
                        end = max(end, float((pk.pts + (pk.duration or 0)) * tb))
                        pk.stream = vo
                        o.mux(pk)
                        n += 1
                        job['done'] = n
                        if job.get('cancel'):
                            raise RuntimeError('Stopped')
                else:
                    for fr in i.decode(v):
                        f2 = av.VideoFrame.from_ndarray(fr.to_ndarray(format='rgb24'), format='rgb24').reformat(format='yuv420p')
                        f2.pts, f2.time_base = n, Fraction(1) / fps
                        for p in vo.encode(f2):
                            o.mux(p)
                        n += 1
                        job['done'] = n
                        if job.get('cancel'):
                            raise RuntimeError('Stopped')
                    end = n / float(fps)
                off = end
            if not same:
                for p in vo.encode(None):
                    o.mux(p)
            if ao is not None:  # the film's sound as it is
                s0.seek(0)
                for p in s0.demux(aud):
                    if p.dts is None:
                        continue
                    p.stream = ao
                    o.mux(p)
        job['total'] = n
        return {'frames': n, 'codec': cc[0].name if same else codec, 'remux': same}
    finally:
        for i in ins:
            try:
                i.close()
            except Exception:
                pass


def _finjoin_job(job, src, parts):
    try:
        job['note'] = 'waiting for the parts'
        paths, t0 = [], time.time()
        while not job.get('cancel'):
            try:
                paths = [_ex_find(p) for p in parts]
                break
            except FileNotFoundError:
                if time.time() - t0 > 1800:
                    raise
                time.sleep(5)
        if job.get('cancel'):
            raise RuntimeError('Stopped')
        sz = [-1] * len(paths)
        while True:  # a part still being copied in grows: wait until each one's size holds for 10 s
            now = [os.path.getsize(p) for p in paths]
            if now == sz:
                break
            sz = now
            time.sleep(10)
        job['note'] = ''
        out = os.path.join(os.path.dirname(src), os.path.splitext(os.path.basename(src))[0] + '_4K.mp4')
        r = fin_join(paths, src, out + '.part.mp4', job)
        os.replace(out + '.part.mp4', out)
        root = os.path.realpath(folder_paths.get_output_directory())
        sub = os.path.relpath(os.path.dirname(out), root).replace('\\', '/')
        job.update(r, state='done', file={'filename': os.path.basename(out), 'subfolder': sub, 'type': 'output'}, t_done=time.time())
    except Exception as e:
        print('[Render Deck] 4K finish join:', e)
        job.update(state='failed', error=str(e), t_done=time.time())
        try:
            if 'out' in locals() and os.path.exists(out + '.part.mp4'):
                os.remove(out + '.part.mp4')
        except Exception:
            pass


@routes.post('/renderdeck/h3finjoin')
async def h3finjoin(request):
    """{filename, subfolder (the exported film), parts:[{filename, subfolder}]} -> {id}; <name>_4K.mp4 lands next to the film"""
    try:
        import threading
        body = await request.json()
        src = _ex_find({'filename': str(body['filename']), 'subfolder': str(body.get('subfolder') or '')})
        parts = [{'filename': str(p['filename']), 'subfolder': str(p.get('subfolder') or '')} for p in body.get('parts') or []]
        if not parts:
            raise ValueError('no parts to join')
        jid = 'j' + uuid.uuid4().hex[:11]
        FINISHES[jid] = job = {'id': jid, 'state': 'working', 'done': 0, 'total': 0, 'note': '', 't_added': time.time(), 'join': True}
        threading.Thread(target=_finjoin_job, args=(job, src, parts), daemon=True).start()
        return web.json_response(job)
    except Exception as e:
        return web.json_response({'error': str(e)}, status=400)


@routes.get('/renderdeck/h3finjoin')
async def h3finjoin_get(request):
    if request.query.get('probe'):  # (Reel asks before it splits a finish: an older helper would finish the whole film as a part)
        return web.json_response({'ok': True, 'split': 1})
    j = FINISHES.get(request.query.get('id') or '')
    return web.json_response(j if j else {'error': 'No such join (ComfyUI restarted?)'}, status=200 if j else 404)


# ---------------------------------------------------------------------------------------------------------------------
# 👁 Touch up (Jordan 2026-11-01, "swap character eyes with an image"; realism first): on every frame of a clip, put her
# picture into a masked part (the irises) or recolour it (lipstick), keeping the photo's own light, texture and shine.
# The masks come from core nodes (MediaPipe face mesh for real faces, SAM 3 for anything named or tapped).
def _tu_ellipse(m):
    """centre, half-width, half-height, tilt of a mask (moments, widened to the mask's visible extent: lids hide
    the top and bottom of an iris, so its width is the honest size). Tilt within +-90 degrees of upright."""
    import numpy as np
    ys, xs = np.nonzero(m)
    cx, cy = xs.mean(), ys.mean()
    if len(xs) < 3:
        return cx, cy, 1.0, 1.0, 0.0
    ev, evec = np.linalg.eigh(np.cov(np.stack([xs - cx, ys - cy])))
    a, b = 2 * np.sqrt(max(ev[1], 1e-6)), 2 * np.sqrt(max(ev[0], 1e-6))
    ang = float(np.arctan2(evec[1, 1], evec[0, 1]))
    u = (xs - cx) * np.cos(ang) + (ys - cy) * np.sin(ang)
    v = -(xs - cx) * np.sin(ang) + (ys - cy) * np.cos(ang)
    a = max(a, (np.percentile(u, 99) - np.percentile(u, 1)) / 2)
    b = max(b, (np.percentile(v, 99) - np.percentile(v, 1)) / 2)
    if abs(np.cos(ang)) < abs(np.sin(ang)):
        a, b, ang = b, a, ang - np.pi / 2
    ang = (ang + np.pi / 2) % np.pi - np.pi / 2
    return float(cx), float(cy), float(a), float(b), float(ang)


def _tu_blur(a, r):
    from PIL import Image, ImageFilter
    import numpy as np
    return np.asarray(Image.fromarray(np.clip(a * 255, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(float(max(0.5, r)))), np.float32) / 255


def _tu_place(img, pic, vis, cx, cy, hw, hh, ang, strength, keep_detail, keep_light=0.85):
    """warp the square picture onto the ellipse, cut by the visible mask, under the photo's own shading/catchlights"""
    import numpy as np
    from PIL import Image
    H, W = vis.shape
    R = max(hw, hh)
    x0, x1, y0, y1 = int(max(0, cx - R - 4)), int(min(W, cx + R + 5)), int(max(0, cy - R - 4)), int(min(H, cy + R + 5))
    if x1 - x0 < 3 or y1 - y0 < 3:
        return img
    px = int(max(8, min(pic.shape[0], 2 * R * 1.5)))  # the picture at the iris's own size: the photo's softness, not vector-sharp
    p = np.asarray(Image.fromarray((pic * 255).astype(np.uint8)).resize((px, px), Image.LANCZOS), np.float32) / 255 if px < pic.shape[0] else pic
    yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
    dx, dy = xx - cx, yy - cy
    u = (dx * np.cos(ang) + dy * np.sin(ang)) / max(hw, 1e-3)
    v = (-dx * np.sin(ang) + dy * np.cos(ang)) / max(hh, 1e-3)
    ih, iw = p.shape[:2]
    sx, sy = np.clip((u + 1) / 2 * (iw - 1), 0, iw - 1), np.clip((v + 1) / 2 * (ih - 1), 0, ih - 1)
    xa, ya = np.floor(sx).astype(int), np.floor(sy).astype(int)
    xb, yb = np.minimum(xa + 1, iw - 1), np.minimum(ya + 1, ih - 1)
    fx, fy = (sx - xa)[..., None], (sy - ya)[..., None]
    smp = p[ya, xa] * (1 - fx) * (1 - fy) + p[ya, xb] * fx * (1 - fy) + p[yb, xa] * (1 - fx) * fy + p[yb, xb] * fx * fy
    col, alpha = smp[..., :3], smp[..., 3] * ((u * u + v * v) <= 1.0)
    vm = vis[y0:y1, x0:x1].astype(np.float32)
    if vm.sum() < 3:
        return img
    a = alpha * _tu_blur(vm, max(0.6, 0.04 * min(hw, hh))) * strength
    patch = img[y0:y1, x0:x1]
    lum = patch @ np.array([0.299, 0.587, 0.114], np.float32)
    mm = vm > 0.5
    mean = float(lum[mm].mean()) if mm.any() else float(lum.mean())
    shade = np.clip(_tu_blur(lum, max(1.0, 0.25 * min(hw, hh))) / max(mean, 1e-3), 0.35, 1.6) ** keep_light
    detail = (lum - _tu_blur(lum, max(0.8, 0.06 * min(hw, hh))))[..., None] * keep_detail
    sat = patch.max(-1) - patch.min(-1)
    hi = (np.clip((lum - (np.percentile(lum[mm], 92) if mm.any() else 1.0)) * 6, 0, 1) * np.clip(1 - sat * 2.5, 0, 1))[..., None]
    new = np.clip(col * shade[..., None] + detail, 0, 1)
    new = new * (1 - hi) + patch * hi  # catchlights stay on top
    out = img.copy()
    out[y0:y1, x0:x1] = patch * (1 - a[..., None]) + new * a[..., None]
    return out


def _tu_colour(img, m, rgb, strength):
    """recolour a soft mask keeping the photo's shading and shine; teeth (pale) and the open mouth (dark) are spared"""
    import numpy as np
    if m.max() < 0.05:
        return img
    lum = img @ np.array([0.299, 0.587, 0.114], np.float32)
    hard = m > 0.5
    med = float(np.median(lum[hard])) if hard.any() else float(lum.mean())
    sat = img.max(-1) - img.min(-1)
    spare = np.clip((lum - med - 0.18) * 6, 0, 1) * np.clip(1 - sat * 3, 0, 1) + np.clip((0.35 * med - lum) * 8, 0, 1)
    shade = np.clip(lum / max(med, 1e-3), 0.25, 2.0)
    tgt = np.asarray(rgb, np.float32)
    new = np.clip(tgt[None, None] * shade[..., None], 0, 1)
    hi = np.clip((lum - (np.percentile(lum[hard], 93) if hard.any() else 1.0)) * 8, 0, 1)[..., None]
    new = new * (1 - hi) + img * hi
    a = (m * strength * (1 - np.clip(spare, 0, 1)))[..., None]
    return img * (1 - a) + new * a


class RenderDeckTouchUp:
    """H3 Deck 👁 Touch up: picture → into each masked part (irises), following its position, size and tilt through the
    clip (smoothed over a few frames so it doesn't jitter); or colour → recolours the masked part (lipstick).
    fit_mask (optional) is the WHOLE part even where it is hidden (MediaPipe's iris circles), clip_mask what is visible
    (the eye openings): the picture is sized by the first and cut by the second."""

    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'images': ('IMAGE',), 'mask': ('MASK',), 'mode': (['picture', 'colour'],),
                             'strength': ('FLOAT', {'default': 1.0, 'min': 0.0, 'max': 1.0, 'step': 0.05}),
                             'keep_detail': ('FLOAT', {'default': 0.6, 'min': 0.0, 'max': 1.5, 'step': 0.05}),
                             'smooth': ('INT', {'default': 5, 'min': 1, 'max': 31}),
                             'max_parts': ('INT', {'default': 2, 'min': 1, 'max': 8}),
                             'colour': ('STRING', {'default': '#9e1030'}),
                             'grow': ('FLOAT', {'default': 1.08, 'min': 0.8, 'max': 1.5, 'step': 0.01})},
                'optional': {'picture': ('IMAGE',), 'fit_mask': ('MASK',), 'clip_mask': ('MASK',)}}

    RETURN_TYPES = ('IMAGE',)
    FUNCTION = 'run'
    CATEGORY = 'Render Deck'

    def run(self, images, mask, mode, strength, keep_detail, smooth, max_parts, colour, grow, picture=None, fit_mask=None, clip_mask=None):
        import numpy as np
        import torch
        import torch.nn.functional as F
        from scipy import ndimage
        N, H, W, _ = images.shape

        def fit(mk):  # any mask batch → N x H x W numpy floats at the frames' size
            if mk is None:
                return None
            mk = mk.float()
            if mk.dim() == 2:
                mk = mk[None]
            if mk.shape[-2:] != (H, W):
                mk = F.interpolate(mk[:, None], size=(H, W), mode='bilinear', align_corners=False)[:, 0]
            a = mk.cpu().numpy()
            if a.shape[0] < N:
                a = np.concatenate([a, np.repeat(a[-1:], N - a.shape[0], 0)], 0)
            return a[:N]
        M, FM, CM = fit(mask), fit(fit_mask), fit(clip_mask)
        vis_all = M if CM is None else M * (CM > 0.5)
        out = images.clone()
        rad = max(0, (int(smooth) - 1) // 2)
        if mode == 'colour':
            h = colour.lstrip('#')
            rgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)] if len(h) == 6 else [0.62, 0.06, 0.19]
            for i in range(N):
                lo, hi_ = max(0, i - min(rad, 1)), min(N, i + min(rad, 1) + 1)  # a light blend over neighbours: no flicker at the edge
                m = _tu_blur(vis_all[lo:hi_].mean(0), 1.2)
                img = images[i, ..., :3].cpu().numpy().astype(np.float32)
                out[i, ..., :3] = torch.from_numpy(_tu_colour(img, m, rgb, strength))
            return (out,)
        if picture is None:
            raise ValueError('Touch up: picture mode needs a picture')
        pic = picture[0].cpu().numpy().astype(np.float32)
        pic = np.concatenate([pic[..., :3], pic[..., 3:4] if pic.shape[-1] > 3 else np.ones_like(pic[..., :1])], -1)
        ph, pw = pic.shape[:2]
        s = min(ph, pw)
        pic = pic[(ph - s) // 2:(ph - s) // 2 + s, (pw - s) // 2:(pw - s) // 2 + s]
        src = FM if FM is not None else vis_all
        scale = 1.0 if FM is not None else float(grow)
        # find the parts on each frame (largest blobs), left to right
        parts = []
        for i in range(N):
            lab, n = ndimage.label(src[i] > 0.5)
            got = []
            if n:
                sizes = ndimage.sum(np.ones_like(lab), lab, range(1, n + 1))
                for k in np.argsort(-sizes)[:max_parts]:
                    if sizes[k] < 12:
                        continue
                    cx, cy, hw, hh, ang = _tu_ellipse(lab == k + 1)
                    got.append([cx, cy, hw * scale, hh * scale, ang])
            parts.append(sorted(got, key=lambda p: p[0]))
        # follow each part through the clip: same count → same order; else nearest to the last place seen
        K = max([len(p) for p in parts] + [0])
        track = np.full((N, K, 5), np.nan, np.float32)
        last = [None] * K
        for i, got in enumerate(parts):
            if len(got) == K:
                for k, g in enumerate(got):
                    track[i, k] = g
                    last[k] = g
            else:
                free = list(range(K))
                for g in got:
                    k = min(free, key=lambda k: (1e9 if last[k] is None else (last[k][0] - g[0]) ** 2 + (last[k][1] - g[1]) ** 2))
                    free.remove(k)
                    track[i, k] = g
                    last[k] = g
        # the head's roll (between the first two parts) is the tilt for round parts, whose own tilt is noise
        roll = np.zeros(N, np.float32)
        if K >= 2:
            ok = ~np.isnan(track[:, 0, 0]) & ~np.isnan(track[:, 1, 0])
            roll[ok] = np.arctan2(track[ok, 1, 1] - track[ok, 0, 1], track[ok, 1, 0] - track[ok, 0, 0])
        def avg(a, i):  # centred moving average over the frames that have it
            w = a[max(0, i - rad):i + rad + 1]
            w = w[~np.isnan(w)]
            return float(w.mean()) if len(w) else float('nan')
        for i in range(N):
            img = images[i, ..., :3].cpu().numpy().astype(np.float32)
            if np.isnan(track[i, :, 0]).all():
                continue
            r = avg(np.where(np.isnan(track[:, 0, 0]), np.nan, roll), i) if K >= 2 else 0.0
            for k in range(K):
                if np.isnan(track[i, k, 0]):
                    continue
                cx, cy, hw, hh = (avg(track[:, k, j], i) for j in range(4))
                ang = track[i, k, 4]
                if max(hw, hh) / max(1e-3, min(hw, hh)) < 1.15:
                    ang = r if not np.isnan(r) else 0.0
                else:
                    ang = avg(track[:, k, 4], i)
                img = _tu_place(img, pic, vis_all[i] > 0.5, cx, cy, hw, hh, ang, strength, keep_detail)
            out[i, ..., :3] = torch.from_numpy(img)
        return (out,)


NODE_CLASS_MAPPINGS = {'RenderDeckUpscaleFit': RenderDeckUpscaleFit, 'RenderDeckClipColorMatch': RenderDeckClipColorMatch, 'RenderDeckCutoutColorMatch': RenderDeckCutoutColorMatch, 'RenderDeckUpscaleColorFix': RenderDeckUpscaleColorFix, 'RenderDeckH3Join': RenderDeckH3Join, 'RenderDeckTouchUp': RenderDeckTouchUp}
NODE_DISPLAY_NAME_MAPPINGS = {'RenderDeckClipColorMatch': 'Colour match a clip to another clip, one grade (Render Deck)', 'RenderDeckUpscaleFit': 'Upscale 4x then fit to size, frame by frame (Render Deck)', 'RenderDeckCutoutColorMatch': 'Colour match on her cut-out (Render Deck)', 'RenderDeckUpscaleColorFix': 'Upscale colour fix (Render Deck)', 'RenderDeckH3Join': 'Join the H3 pieces (Render Deck)', 'RenderDeckTouchUp': 'Touch up: picture into eyes / colour a part (Render Deck)'}
