// 🤝 Shared work (Jordan 2026-12-04: "just go back to whatever machine is available that's the one that takes an idle job"): with two PCs every
// job goes to the less busy one and an idle PC takes the next job waiting on the other; only a ✨ chain's later clips stay put. Fake PCs with real queues.
// Run: CLIP=<a ~5 s video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_lanes.js
const { chromium } = require('playwright');
const path = require('path'), http = require('http'), fs = require('fs');
const R = 'http://render.test', M = 'http://main.test', CLIP = process.env.CLIP;
if(!CLIP || !fs.existsSync(CLIP)){ console.log('set CLIP to a short video'); process.exit(2); }
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if(!c) fails++; };
const SCHEMA = {
  UNETLoader:{input:{required:{unet_name:[['minimax_h3_ref2va_pruned_int8_convrot.safetensors', 'minimax_h3_fl2va_pruned_int8_convrot.safetensors', 'singularityV2X10eros_prismPIKA.safetensors']], weight_dtype:[['default']]}}},
  LoraLoaderModelOnly:{input:{required:{lora_name:[['minimax_h3_ref2v_turbo_4step.safetensors', 'open_regenerate_h3_ref2va.safetensors']], strength_model:['FLOAT', {default:1}]}}},
  MiniMaxH3MotionContext:{input:{required:{}, optional:{context_frames:['IMAGE'], context_latent:['LATENT'], audio_vae:['VAE'], context_audio:['AUDIO']}}},
  CLIPLoader:{input:{required:{clip_name:[['minimax_h3_text_encoder.safetensors']], type:[['minimax']], device:[['default']]}}},
  VAELoader:{input:{required:{vae_name:[['minimax_h3_video_vae_fp16.safetensors', 'minimax_h3_audio_vae.safetensors']]}}},
  ImageBatch:{input:{required:{image1:['IMAGE'], image2:['IMAGE']}}},
  MinimaxH3LatentUpscaler3D:{input:{required:{model_name:[['minimax_h3_latent_upscaler_3d_bf16.safetensors']]}}},
};
const OTHER = ['ColorMatch','ConditioningSetTimestepRange','ConditioningCombine','MiniMaxH3ReferenceToVideo','NAGGuiderMiniMaxH3','CLIPTextEncode','MiniMaxH3MotionContextTrim','MiniMaxH3MotionContextSaveLatent','MiniMaxH3MotionContextLoadLatent','MiniMaxH3AddGuide','MMH3FitReferences','RenderDeckH3Join',
  'LoadImage','LoadVideo','BasicGuider','BasicScheduler','KSamplerSelect','RandomNoise','SamplerCustomAdvanced','VAEDecodeTiled','VAEDecodeAudio','CreateVideo','SaveVideo','ConcatenateVideo','GetVideoComponents','ImageScale',
  'SplitSigmas','DisableNoise','Video Slice','ImageFromBatch','TrimAudioDuration','VAEEncode','LTXVSeparateAVLatent','LTXVConcatAVLatent','ManualSigmas','RepeatImageBatch','ReverseImageBatch','ImageUpscaleWithModel','UpscaleModelLoader','RenderDeckClipColorMatch','BatchImagesNode','MiniMaxH3ImageToVideo'];
(async () => {
  const root = path.join(__dirname, '..', '..'); const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream'}); r.end(b); }); }).listen(8067);
  const br = await chromium.launch(), ctx = await br.newContext({viewport:{width:390, height:844}, deviceScaleFactor:1}); const page = await ctx.newPage();
  page.on('pageerror', e => { console.log('PAGE ERROR', e.message); fails++; });
  // a ComfyUI line per PC: pending in order, one running; /history only for finished ones
  const Q = {[R]:{run:[], pend:[]}, [M]:{run:[], pend:[]}}, HIST = {}, sent = []; let N = 0; const HIDE = new Set(); // (files not reached through Dropbox yet)
  const fake = async rt => { const u = new URL(rt.request().url()), p = u.pathname, H = u.origin, J = o => rt.fulfill({status:200, contentType:'application/json', headers:{'Access-Control-Allow-Origin':'*'}, body:JSON.stringify(o)});
    if(p==='/system_stats') return J({devices:[]});
    if(p==='/object_info' || p.startsWith('/object_info/')){ const c = decodeURIComponent(p.slice(13)); if(!c){ const all = Object.assign({}, SCHEMA); OTHER.forEach(o => all[o] = {input:{required:{}}}); return J(all); } return J(SCHEMA[c] ? {[c]:SCHEMA[c]} : OTHER.includes(c) ? {[c]:{input:{required:{}}}} : {}); }
    if(p==='/agent/status') return J({agent:1, comfy:'up', wanted:true});
    if(p==='/queue' && rt.request().method()==='POST'){ const b = JSON.parse(rt.request().postData() || '{}'); if(b.delete) Q[H].pend = Q[H].pend.filter(x => !b.delete.includes(x[1])); return J({}); }
    if(p==='/queue') return J({queue_running:Q[H].run.slice(), queue_pending:Q[H].pend.slice()});
    if(p==='/free') return J({});
    if(p==='/renderdeck/images') return J({shared:true, pc:'Output_Render', images:[]});
    if(p.startsWith('/userdata/')) return rt.request().method()==='GET' ? rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}) : J({});
    if(p.startsWith('/renderdeck/h3run')) return J({});
    if(p==='/view'){ if(HIDE.has(H + '|' + u.searchParams.get('filename'))) return rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}); return rt.fulfill({status:200, contentType:'video/webm', headers:{'Access-Control-Allow-Origin':'*'}, body:fs.readFileSync(CLIP)}); }
    if(p==='/upload/image') return J({name:'up_' + Date.now() + '.png', subfolder:'h3deck', type:'input'});
    if(p==='/prompt'){ const b = JSON.parse(rt.request().postData()), pid = 'p' + (++N); sent.push({pid, host:H, g:b.prompt}); const e = [N, pid]; if(b.front) Q[H].pend.unshift(e); else Q[H].pend.push(e); return J({prompt_id:pid}); }
    if(p.startsWith('/history/')){ const id = p.slice(9); return J(HIST[id] ? {[id]:HIST[id]} : {}); }
    if(p.startsWith('/history')) return J({});
    return rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}); };
  await page.route(R + '/**', fake); await page.route(M + '/**', fake);
  // a PC starts its next waiting job / finishes the one it's on (its video saved under the take's own folder)
  const start = H => { if(!Q[H].run.length && Q[H].pend.length) Q[H].run.push(Q[H].pend.shift()); return (Q[H].run[0] || [])[1]; };
  const finishJob = (H, name) => { const x = Q[H].run.shift(); if(!x) return null; const g = (sent.find(s => s.pid===x[1]) || {}).g || {}, sv = Object.entries(g).find(([k, n]) => n.class_type==='SaveVideo');
    HIST[x[1]] = {status:{completed:true, status_str:'success'}, outputs:{[sv ? sv[0] : '1']:{images:[{filename:(name || x[1]) + '.mp4', subfolder:'H3Deck/x', type:'output'}]}}}; return x[1]; };
  const line = H => Q[H].run.map(x => '*' + x[1]).concat(Q[H].pend.map(x => x[1])).join(' ');
  const PNG = fs.readFileSync(path.join(root, 'reel-5b1e7c94d2a0', 'icon-violet-180.png')).toString('base64');
  const PCS = [{name:'Render', url:R, on:true, speed:1}, {name:'Main', url:M, on:true, speed:1.26}];
  const DECK = {pcs:PCS, f:{model:'', aspect:'16:9', mp:0.41, turbo:true}, takes:[],
    lib:[{id:'Lmia', kind:'char', name:'Mia', stand:'woman', desc:'red hair', pics:['mPic'], keep:'exact', what:''}], media:{mPic:{id:'mPic', kind:'img', name:'mia.png', type:'image/png', w:180, h:180, thumb:'data:image/png;base64,' + PNG}}, up:{['mPic|' + R]:'h3deck/h3deck_mPic.png', ['mPic|' + M]:'h3deck/h3deck_mPic.png'}};
  await page.addInitScript(([deck, pcs]) => { if(!sessionStorage.getItem('init')){ localStorage.clear(); localStorage.setItem('h3deck', JSON.stringify(deck)); sessionStorage.setItem('init', '1'); } window.H3_PCS = pcs; }, [DECK, PCS]);
  await page.goto('http://127.0.0.1:8067/reel-5b1e7c94d2a0/');
  await page.waitForFunction(() => window.REEL && REEL.E() && REEL.E().ready(), null, {timeout:30000});
  await page.waitForTimeout(800);
  const eng = page.frames().find(f => /engine=1/.test(f.url()));
  await eng.evaluate(() => { REBAL_AT = 1e15; }); // (⇄ run by hand below)
  const T = id => eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id); return t ? {pc:t.pc, state:t.state, pids:(t.pieces || []).map(x => x.pid)} : null; }, id);
  const rebal = () => eng.evaluate(async () => { MOVING = false; return await rebalance(); });
  const sweep = () => eng.evaluate(async () => { ROLE_AT = 0; MOVING = false; return await roleSweep(true); });
  const mk = async w => page.evaluate(async w => { const E = REEL.E(), r = await E.make({words:w, who:['Lmia'], secs:5, n:1}); const c = REEL.addClip(REEL.clips().length, {kind:'new', words:w}); c.takes = r.ids.slice(); c.pick = r.ids[0]; return r.ids[0]; }, w);
  const done = (id, pc, name) => eng.evaluate(([id, pc, name]) => { const t = H3.S.takes.find(x => x.id===id); t.state = 'done'; t.pc = pc; t.pieces.forEach(p => { p.state = 'done'; p.file = {filename:name, subfolder:'H3Deck/' + id, type:'output'}; }); t.final = t.pieces[0].file; }, [id, pc, name]);
  const grade = (src, ref) => page.evaluate(async ([s, r]) => { const x = await REEL.E().grade({ref:{take:r, a:0, b:4}, clips:[{take:s, a:0, b:4}], str:1, light:true}); return x.ids ? x.ids[0] : null; }, [src, ref]);
  const reset = () => { for(const H of [R, M]){ Q[H].run = []; Q[H].pend = []; } };
  const settle = () => eng.evaluate(() => { for(const t of H3.S.takes){ if(t.state==='working') t.state = 'done'; (t.pieces || []).forEach(p => p.state = 'done'); } for(const p of H3.S.pcs) pcOf(p.url).queue = {queue_running:[], queue_pending:[]}; });
  const sheet = () => page.evaluate(() => { setSheet(); const r = {lane:!!document.querySelector('#stLane'), laneFin:!!document.querySelector('#stLaneFin'), split:!!document.querySelector('#stRole'), on:(document.querySelector('#stLane .on') || {}).textContent || ''}; closeSheet(); return r; });
  const busyR = async () => { Q[R].run = [[900, 'busyR']]; await eng.evaluate(r => { pcOf(r).queue = {queue_running:[[900, 'busyR']], queue_pending:[]}; }, R); };
  const busyM = async () => { Q[M].run = [[901, 'busyM']]; await eng.evaluate(m => { pcOf(m).queue = {queue_running:[[901, 'busyM']], queue_pending:[]}; }, M); };
  const upNow = async () => (await page.evaluate(async t => REEL.E().final({clips:[{take:t, a:0, b:4}], den:0.5}), v0)).ids[0];
  const queueUp = async id => { for(let i = 0; i < 8 && !(await eng.evaluate(id => H3.S.takes.find(x => x.id===id).upPid, id)); i++){ await eng.evaluate(async () => { MOVING = false; await tick(); }); await page.waitForTimeout(150); } };
  const P = async id => (await T(id)).pc;

  // 0. Teamwork on by default; ⚙ shows only the switch (no "Final renders go to" / 🙋 Help rows)
  const r0 = await page.evaluate(() => REEL.E().roles());
  ok(r0.lanes && r0.lanesActive && !r0.active, 'Teamwork on, no split routing (' + JSON.stringify(r0) + ')');
  const s0 = await sheet(); ok(s0.lane && !s0.laneFin && !s0.split && !(await page.evaluate(() => { setSheet(); const h = !!document.querySelector('#stHelp'); closeSheet(); return h; })), '⚙ shows 🤝 Teamwork alone (' + JSON.stringify(s0) + ')');
  const u0 = await mk('Mia walks in'); ok((await P(u0))===R, 'both idle: a shot goes to the faster PC, Render (' + (await P(u0)) + ')');
  reset(); await done(u0, R, 'u0.mp4'); const v0 = await mk('Mia sits'); reset(); await done(v0, M, 'v0.mp4'); await settle();

  // 1. Render busy: shots and final passes both go to Main; Main busy: both go to Render
  await busyR(); const u1 = await mk('Mia waves'); ok((await P(u1))===M, 'Render busy: a shot goes to Main (' + (await P(u1)) + ')');
  reset(); await settle(); await busyR(); const g1 = await grade(v0, u0); ok((await P(g1))===M, 'Render busy: a final pass goes to Main (' + (await P(g1)) + ')');
  reset(); await settle(); await busyM(); const u2 = await mk('Mia laughs'); ok((await P(u2))===R, 'Main busy: a shot goes to Render (' + (await P(u2)) + ')');
  reset(); await settle(); await busyM(); const g2 = await grade(v0, u0); ok((await P(g2))===R, 'Main busy: a final pass goes to Render (' + (await P(g2)) + ')');

  // 2. four ⬆ Upscale versions of one clip, sent one after another, are shared between the PCs
  reset(); await settle(); const ups = []; for(let k = 0; k < 4; k++) ups.push(await upNow());
  const upc = []; for(const id of ups) upc.push(await P(id));
  ok(upc.filter(u => u===M).length >= 1 && upc.filter(u => u===R).length >= 1, '4 upscales of one clip are shared between Render and Main (' + upc.map(u => u===R ? 'R' : 'M').join('') + ')');

  // 3. an idle PC takes the next waiting job from the other, whatever kind it is
  // (both PCs busy when it's sent, so it waits in one line; then the other PC frees up)
  const idleTakes = async (make, what) => { reset(); await settle(); await busyR(); await busyM();
    const id = await make(), from = await P(id), to = from===R ? M : R; Q[to].run = []; await eng.evaluate(u => { pcOf(u).queue = {queue_running:[], queue_pending:[]}; }, to);
    await rebal(); await sweep(); const now = await P(id);
    ok(now===to, 'idle ' + (to===R ? 'Render' : 'Main') + ' takes ' + what + ' waiting on ' + (from===R ? 'Render' : 'Main') + ' (' + now + ' · ' + line(R) + ' | ' + line(M) + ')'); };
  for(const [mkr, what] of [[() => grade(v0, u0), 'a final pass'], [() => mk('Mia hums'), 'a shot'], [() => grade(v0, u0), 'a final pass'], [() => mk('Mia jumps'), 'a shot']]) await idleTakes(mkr, what);
  reset(); await settle(); await busyR(); const w1 = await upNow(); await eng.evaluate(([id, r]) => { const t = H3.S.takes.find(x => x.id===id); t.pc = r; t.up.chain.pc = ''; }, [w1, R]); await queueUp(w1);
  await eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id); if(t.upStage==='running') t.upStage = 'queued'; }, w1); await rebal();
  ok((await P(w1))===M, 'idle Main takes an upscale waiting on Render (' + (await P(w1)) + ' · ' + line(R) + ' | ' + line(M) + ')');

  // 4. a ✨ chain's later clip (it reads the clip before's saved ending) stays where it is
  reset(); await settle(); await busyR(); const w2 = await upNow(); await eng.evaluate(([id, r]) => { const t = H3.S.takes.find(x => x.id===id); t.pc = r; t.up.chain.idx = 1; }, [w2, R]); await queueUp(w2);
  await eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id); if(t.upStage==='running') t.upStage = 'queued'; }, w2); await rebal();
  ok((await P(w2))===R, 'a chain\'s later ✨ clip stays on its PC (' + (await P(w2)) + ')');

  // 5. a PC switched off: everything goes to the other
  reset(); await settle(); await eng.evaluate(r => { H3.S.pcs.find(p => p.url===r).on = false; }, R);
  const g5 = await grade(v0, u0), u5 = await mk('Mia spins'); ok((await P(g5))===M && (await P(u5))===M, 'Render off: everything goes to Main (' + [await P(g5), await P(u5)].join() + ')');
  await eng.evaluate(r => { H3.S.pcs.find(p => p.url===r).on = true; }, R);
  await br.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
