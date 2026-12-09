"""📶 live step progress: the helper keeps the running job's latest step from ComfyUI's own messages and GET /renderdeck/progress gives it
to anyone (the Render Deck board, Render's hidden Reel), not only the copy that queued it. Run: python3 tests/t_progress.py (needs aiohttp)"""
import asyncio, os, sys, types
from aiohttp import web
from aiohttp.test_utils import TestServer, TestClient

fp = types.ModuleType('folder_paths')
fp.get_save_image_path = lambda *a, **k: None
fp.get_output_directory = lambda: '/tmp'
fp.get_folder_paths = lambda k: ['/tmp']
fp.get_filename_list = lambda k: []
sys.modules['folder_paths'] = fp
sent = []
inst = types.SimpleNamespace(routes=web.RouteTableDef(), loop=None)
inst.send_sync = lambda event, data, sid=None: sent.append((event, sid))
srv = types.ModuleType('server')
srv.PromptServer = types.SimpleNamespace(instance=inst)
sys.modules['server'] = srv
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'comfyui'))
import render_deck_models as H

fails = 0


def ok(c, m):
    global fails
    print(('PASS ' if c else 'FAIL ') + m)
    if not c:
        fails += 1


async def main():
    app = web.Application(); app.add_routes([r for r in H.routes if r.path == '/renderdeck/progress'])
    cl = TestClient(TestServer(app)); await cl.start_server()
    J = lambda: cl.get('/renderdeck/progress')
    p0 = await (await J()).json()
    ok(p0['progress'] == 1 and p0['prompt_id'] is None, 'nothing running: no job (%s)' % p0)
    ps = H.PromptServer.instance
    ps.send_sync('execution_start', {'prompt_id': 'p1'}, 'phone')
    ps.send_sync('progress', {'prompt_id': 'p1', 'value': 7, 'max': 20, 'node': '42'}, 'phone')
    p1 = await (await J()).json()
    ok(p1['prompt_id'] == 'p1' and p1['value'] == 7 and p1['max'] == 20, 'a job queued by the phone: anyone sees step 7/20 (%s)' % p1)
    ok(sent[-1] == ('progress', 'phone'), 'ComfyUI still sends it to the phone as before')
    ps.send_sync('executing', {'prompt_id': 'p1', 'node': None}, 'phone')
    p2 = await (await J()).json()
    ok(p2['prompt_id'] is None and 'p1' in H.LIVE['done'], 'when it ends, nothing is shown running')
    ps.send_sync('progress', {'prompt_id': 'p2', 'value': 3, 'max': 8}, None)
    p3 = await (await J()).json()
    ok(p3['prompt_id'] == 'p2' and p3['value'] == 3 and p3['max'] == 8, 'a job whose start was missed shows from its first step (%s)' % p3)
    ps.send_sync('execution_interrupted', {'prompt_id': 'p2'}, None)
    ok((await (await J()).json())['prompt_id'] is None, 'a cancelled job is cleared')
    await cl.close()


asyncio.run(main())
print('ALL PASS' if not fails else '%d FAILED' % fails)
sys.exit(1 if fails else 0)
