// 🤝 Teamwork (Jordan 2026-12-01, her pages for two-PC ▶ Run it all): Render puts final renders first, Main does her shots and helps only with
// 🙋 Help on; the 🔧 failure steps; ⏸ pause / ▶ / 🗑; one run at a time. Fake PCs. Run: CLIP=<a ~5 s video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_team.js
const { chromium } = require('playwright');
const path = require('path'), http = require('http'), fs = require('fs');
const R = 'http://render.test', M = 'http://main.test', CLIP = process.env.CLIP; let AGENTV = 2; const agentCalls = [], awakes = [];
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
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream'}); r.end(b); }); }).listen(8076);
  const br = await chromium.launch(), ctx = await br.newContext({viewport:{width:390, height:844}, deviceScaleFactor:1}); const page = await ctx.newPage();
  page.on('pageerror', e => { console.log('PAGE ERROR', e.message); fails++; });
  // a ComfyUI line per PC: pending in order, one running; /history only for finished ones
  const Q = {[R]:{run:[], pend:[]}, [M]:{run:[], pend:[]}}, HIST = {}, sent = []; let N = 0; const HIDE = new Set(); // (files not reached through Dropbox yet)
  const fake = async rt => { const u = new URL(rt.request().url()), p = u.pathname, H = u.origin, J = o => rt.fulfill({status:200, contentType:'application/json', headers:{'Access-Control-Allow-Origin':'*'}, body:JSON.stringify(o)});
    if(p==='/system_stats') return J({devices:[]});
    if(p==='/object_info' || p.startsWith('/object_info/')){ const c = decodeURIComponent(p.slice(13)); if(!c){ const all = Object.assign({}, SCHEMA); OTHER.forEach(o => all[o] = {input:{required:{}}}); if(H===R) all.ExtraOnRender = {input:{required:{}}}; return J(all); } return J(SCHEMA[c] ? {[c]:SCHEMA[c]} : OTHER.includes(c) ? {[c]:{input:{required:{}}}} : {}); }
    if(p==='/agent/status') return J({agent:1, v:AGENTV, comfy:'up', wanted:true});
    if(p==='/agent/restart'){ agentCalls.push({host:H, body:JSON.parse(rt.request().postData() || '{}')}); return J({message:'Starting ComfyUI'}); }
    if(p==='/agent/awake'){ awakes.push(H); return J({awake:900}); }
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
  await page.goto('http://127.0.0.1:8076/reel-5b1e7c94d2a0/');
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

  const g = (src, ref) => grade(src, ref);
  const sweepAll = () => eng.evaluate(async () => { ROLE_AT = 0; MOVING = false; return await roleSweep(true); });
  const queueOf = H => eng.evaluate(h => { pcOf(h).queue = null; }, H);
  const syncQ = () => eng.evaluate(([r, m, qr, qm]) => { pcOf(r).queue = {queue_running:qr.run, queue_pending:qr.pend}; pcOf(m).queue = {queue_running:qm.run, queue_pending:qm.pend}; }, [R, M, Q[R], Q[M]]);

  // 0. 🤝 on by default, 🙋 off; ⚙ shows Teamwork, the Help switch and the 🔁 same-setup check (Render has one node Main lacks)
  const r0 = await page.evaluate(() => REEL.E().roles());
  ok(r0.lanes && r0.lanesActive && !r0.help && r0.fin===R && r0.user===M, '🤝 teamwork on by default, Render does final renders, 🙋 off (' + JSON.stringify(r0) + ')');
  await page.evaluate(() => setSheet()); await page.waitForTimeout(1500); const st0 = await page.evaluate(() => { const x = {help:!!document.querySelector('#stHelp'), helpOn:(document.querySelector('#stHelp .on') || {}).textContent, txt:document.querySelector('.sheet, #sheet') ? document.querySelector('.sheet, #sheet').textContent : document.body.textContent}; closeSheet(); return {help:x.help, helpOn:x.helpOn, team:/🤝 Teamwork/.test(x.txt), sync:/1 difference/.test(x.txt) && /ExtraOnRender/.test(x.txt)}; });
  ok(st0.help && st0.helpOn==='Off' && st0.team && st0.sync, '⚙ shows 🤝 Teamwork, 🙋 Help (Off) and 🔁 the one node only Render has (' + JSON.stringify(st0) + ')');
  const u0 = await mk('Mia walks in'); reset(); await done(u0, M, 'u0.mp4'); const v0 = await mk('Mia sits'); reset(); await done(v0, M, 'v0.mp4'); await settle();

  // 1. 🙋 off: Render busy, Main idle → a final step still waits on Render
  reset(); await settle(); Q[R].run = [[900, 'x']]; Q[R].pend = [[901, 'y'], [902, 'z']]; await syncQ();
  const g1 = await g(v0, u0); ok((await T(g1)).pc===R, '🙋 off: a final step waits on the busy Render, not the idle Main (' + (await T(g1)).pc + ')');
  // 🙋 on (from ⚙): the same final step goes to the idle Main
  await page.evaluate(() => { setSheet(); document.querySelector('#stHelp [data-h="1"]').click(); closeSheet(); });
  ok((await page.evaluate(() => REEL.E().roles())).help, '🙋 On in ⚙ turns Help on');
  reset(); await settle(); Q[R].run = [[900, 'x']]; Q[R].pend = [[901, 'y'], [902, 'z']]; await syncQ();
  const g2 = await g(v0, u0); ok((await T(g2)).pc===M, '🙋 on: a final step goes to the idle Main while Render is busy (' + (await T(g2)).pc + ')');
  // ⇄ an idle Main takes a final step waiting on Render only with 🙋 on
  reset(); await settle(); Q[R].run = [[910, 'busy']]; await syncQ(); await page.evaluate(() => REEL.E().setRoles({help:false}));
  const g3 = await g(v0, u0), g4 = await g(v0, u0); await page.evaluate(() => REEL.E().setRoles({help:true})); await rebal();
  ok((await T(g3)).pc===M || (await T(g4)).pc===M, '🙋 on: ⇄ the idle Main takes a final step waiting on Render (' + line(R) + ' | ' + line(M) + ')');
  // with one of her shots on Main, Main doesn't take final steps even with 🙋 on
  reset(); await settle(); const s1 = await mk('Mia dances'); start(M); await syncQ(); Q[R].run = [[930, 'busy']]; Q[R].pend = [[931, 'y'], [932, 'z']]; await syncQ();
  const g5 = await g(v0, u0); ok((await T(s1)).pc===M && (await T(g5)).pc===R, '🙋 on but Main is on her shot: the final step goes to Render (' + (await T(g5)).pc + ')');

  // 1b. (Jordan 2026-12-01: Help went off with no shot of hers) a render already on Main from BEFORE Help went on doesn't turn it off
  reset(); await settle(); await page.evaluate(() => REEL.E().setRoles({help:false})); const old = await mk('Mia waits'); await syncQ();
  await new Promise(r => setTimeout(r, 20)); await page.evaluate(() => REEL.E().setRoles({help:true})); Q[R].run = [[930, 'busy']]; Q[R].pend = [[931, 'y'], [932, 'z']]; await syncQ();
  const o1 = await g(v0, u0); await syncQ(); const o2 = await g(v0, u0); await syncQ(); await sweepAll(); await syncQ();
  const ro = await page.evaluate(() => REEL.E().roles());
  ok(ro.help && (await T(old)).pc===M, '🙋 stays on: a render that was already on Main before Help went on is not a new shot (' + JSON.stringify({help:ro.help, M:line(M), o:[(await T(o1)).pc, (await T(o2)).pc]}) + ')');
  await eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id); if(t) t.state = 'done'; }, old);
  // 2. a new shot while Main helps: Main keeps the step it's on, does her shot next, the waiting final steps go to Render, 🙋 turns itself off
  reset(); await settle(); Q[R].run = [[940, 'busy']]; Q[R].pend = [[941, 'y'], [942, 'z'], [943, 'w']]; await syncQ();
  const h1 = await g(v0, u0); start(M); await syncQ(); const h2 = await g(v0, u0); await syncQ();
  ok((await T(h1)).pc===M && (await T(h2)).pc===M, 'two final steps on the helping Main (one running, one waiting) (' + line(M) + ')');
  const s2 = await mk('Mia jumps'); await syncQ(); ok((await T(s2)).pc===M, 'her new shot goes to Main (' + line(M) + ')');
  await sweepAll(); await syncQ();
  const rr = await page.evaluate(() => REEL.E().roles());
  ok(!rr.help && rr.helpOffAt > 0 && (await T(h1)).pc===M && (await T(h2)).pc===R && (await T(s2)).pc===M, '🙋 turned itself off: Main keeps its running step and her shot, the waiting final step went to Render (' + JSON.stringify({help:rr.help, R:line(R), M:line(M)}) + ')');

  // 3. Main off: on Render the final render goes first, her shot waits behind it
  await page.evaluate(() => REEL.E().setRoles({help:false})); reset(); await settle(); await eng.evaluate(m => { H3.S.pcs.find(p => p.url===m).on = false; }, M);
  Q[R].run = [[950, 'busy']]; await syncQ(); const f1 = await g(v0, u0), s3 = await mk('Mia waves'), f2 = await g(v0, u0); await syncQ();
  ok((await T(s3)).pc===R, 'Main off: her shot goes to Render (' + line(R) + ')');
  await sweepAll(); await syncQ(); const pend = Q[R].pend.map(x => x[1]), pf = id => T(id).then(t => pend.indexOf(t.pids[0]));
  ok(await pf(s3) > await pf(f1) && await pf(s3) > await pf(f2), 'Main off: her shot now waits behind both final steps on Render (' + line(R) + ')');
  await eng.evaluate(m => { H3.S.pcs.find(p => p.url===m).on = true; }, M);
  // Render off: on Main her shots go first, the final render waits
  reset(); await settle(); await eng.evaluate(r => { H3.S.pcs.find(p => p.url===r).on = false; }, R);
  Q[M].run = [[960, 'busy']]; await syncQ(); const f3 = await g(v0, u0), s4 = await mk('Mia hops'); await syncQ();
  ok((await T(f3)).pc===M && (await T(s4)).pc===M, 'Render off: the final step and her shot both on Main (' + line(M) + ')');
  await sweepAll(); await syncQ(); const pm = Q[M].pend.map(x => x[1]);
  ok(pm.indexOf((await T(s4)).pids[0]) < pm.indexOf((await T(f3)).pids[0]), 'Render off: her shot goes ahead of the final step on Main (' + line(M) + ')');
  await eng.evaluate(r => { H3.S.pcs.find(p => p.url===r).on = true; }, R);

  // 4. 🔧 a send forced to one PC, a quiet restart through the agent, the same-setup check
  reset(); await settle(); await page.evaluate(m => REEL.E().force(m), M); const f4 = await g(v0, u0); await page.evaluate(() => REEL.E().force(''));
  ok((await T(f4)).pc===M, '🔧 a final step forced to Main goes to Main (' + (await T(f4)).pc + ')');
  AGENTV = 1; const ra = await page.evaluate(m => REEL.E().restartPc(m), M); AGENTV = 2; const rb = await page.evaluate(m => REEL.E().restartPc(m), M);
  ok(ra.err && /too old/.test(ra.err) && rb.ok && agentCalls.length===1 && agentCalls[0].host===M && agentCalls[0].body.clean===false, '🔧 restart: an old agent is left alone; agent v2 restarts ComfyUI without closing her apps (' + JSON.stringify({ra, rb, agentCalls}) + ')');
  for(let i = 0; i < 20 && !(await page.evaluate(() => REEL.E().pcs().every(p => p.online))); i++) await page.waitForTimeout(500);
  const sd = await page.evaluate(() => REEL.E().syncDiff()); ok(sd && sd.onlyA.includes('node ExtraOnRender') && !sd.onlyB.length, '🔁 the same-setup check finds the node only Render has (' + JSON.stringify(sd) + ')');

  // 5. 🔌 a ✨ pass on a PC that's been gone 4 min starts over on the other one
  reset(); await settle(); const up1 = await page.evaluate(async ([a]) => { const x = await REEL.E().final({clips:[{take:a, a:0, b:4}], den:0.9, lstr:0, sl:[], hm:'minimax'}); return x.ids && x.ids[0]; }, [v0]);
  const ux = await eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id); return t ? {pc:t.pc, st:t.upStage} : null; }, up1);
  ok(ux && ux.pc===R, 'a ✨ pass goes to Render (' + JSON.stringify(ux) + ')');
  const resc = await eng.evaluate(async ([id, r]) => { const t = H3.S.takes.find(x => x.id===id); t.upStage = 'queued'; t.upPid = 'pX'; pcOf(r).online = false; const L = JSON.parse(localStorage.getItem(DOWNK) || '{}'); L[r] = Date.now() - 5 * 60e3; localStorage.setItem(DOWNK, JSON.stringify(L));
    RESCUING = false; MOVING = false; const n = await rescueDown(); pcOf(r).online = true; const L2 = JSON.parse(localStorage.getItem(DOWNK) || '{}'); delete L2[r]; localStorage.setItem(DOWNK, JSON.stringify(L2)); return {n, pc:t.pc, st:t.upStage, pid:t.upPid}; }, [up1, R]);
  ok(resc.n===1 && resc.pc===M && resc.st==='start' && !resc.pid, '🔌 Render gone 5 min: its ✨ pass starts over on Main (' + JSON.stringify(resc) + ')');
  await page.evaluate(id => REEL.E().stop(id), up1).catch(() => {});


  // 6. 🤝 ▶ Run it all as the teamwork line, with the 🔧 failure steps, ⏸ pause / ▶, a clip redone mid-run, one run at a time
  reset(); await settle(); await page.evaluate(() => REEL.E().setRoles({help:false}));
  const finishAll = async () => { await eng.evaluate(() => { H3.S.takes.forEach(t => { if(t.state!=='working') return; t.state = 'done'; t.selfAt = 0; (t.pieces || []).forEach(p => { p.state = 'done'; p.file = {filename:t.name + '_p.webm', subfolder:'Output_Render/' + t.dir, type:'output'}; }); t.final = {filename:t.name + '.webm', subfolder:'Output_Render/' + t.dir, type:'output'}; if(t.up){ t.upStage = 'done'; delete t.upErr; } }); H3.saveNow(); });
    await page.evaluate(() => REEL.refresh()); await page.waitForTimeout(400); };
  const failTake = id => eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id); if(!t) return null; t.state = 'failed'; t.selfAt = 0; t.selfTries = 9; if(t.up){ t.upErr = 'boom'; t.upStage = 'done'; } (t.pieces || []).forEach(p => { if(p.state!=='done'){ p.state = 'failed'; p.err = 'boom'; } }); if(!t.up) t.pieces[0].state = 'failed', t.pieces[0].err = 'boom'; H3.saveNow(); return t.pc; }, id);
  const tick = async () => { for(let i = 0; i < 120 && await page.evaluate(() => REEL.pipeBusy0()); i++) await page.waitForTimeout(250); await page.evaluate(async () => { REEL.refresh(); await REEL.pipeTick(); }); await page.waitForTimeout(300); };
  const LS = () => page.evaluate(() => { const r = REEL.R(), P = r.pipe, L = P && P.L; return P ? {state:P.state, err:P.err, steps:P.steps, i:P.i, lock:!!P.lock, L:L ? {sm:L.sm.map(x => ({cid:x.cid, id:x.id, need:!!x.need, from:x.from})), k:L.k, ups:L.order.map(id => L.ups[id] || null), tries:L.tries, hold:L.hold, force:L.force} : null} : null; });
  const pcOfTake = id => eng.evaluate(id => (H3.S.takes.find(x => x.id===id) || {}).pc, id);
  const a1 = await mk('Mia opens the door'), a2 = await mk('Mia steps out'); reset(); await done(a1, R, 'a1.webm'); await done(a2, R, 'a2.webm'); await settle();
  await page.evaluate(([a1, a2]) => { const S = REEL.S(); S.reels.push({id:'rT', name:'Team', clips:[], cur:0, t:Date.now(), cast:['Lmia']}); S.open = 'rT'; REEL.refresh();
    [a1, a2].forEach((id, i) => { const c = REEL.addClip(i, {kind:'new', words:'Mia ' + i, who:['Lmia']}); c.takes = [id]; c.pick = id; if(i) c.link = true; }); REEL.save(); REEL.refresh(); }, [a1, a2]); // (clip 2 joined to clip 1: one ✨ chain)
  await page.waitForTimeout(500);
  await page.evaluate(() => { REEL.S().pipe = {sm:true, up:true, seam:false, exp:false, k4:false}; REEL.pipeStart(); });
  for(let k = 0; k < 240; k++){ await page.waitForTimeout(500); const x = await LS(); if(x && x.L && x.L.sm.every(y => y.id) && !(await page.evaluate(() => REEL.pipeBusy0()))) break; }
  let L0 = await LS(); ok(L0.steps.join()==='line' && L0.lock && L0.L.sm.length===2 && L0.L.sm.every(y => y.id && !y.need), '▶ teamwork Run it all is the line: both smoothings out at once, settings locked (' + JSON.stringify(L0) + ')');
  { await page.waitForTimeout(3500); const pr = await page.evaluate(() => ({rows:[...document.querySelectorAll('#runBox .pcrow')].map(d => d.textContent.replace(/\s+/g, ' ').trim()), jobs:REEL.E().pcJobs().map(p => p.job && p.job.kind)}));
    ok(pr.rows.length===2 && /Render/.test(pr.rows[0]) && /Main/.test(pr.rows[1]) && pr.rows.every(t => /Smoothing|idle|waiting/.test(t)), '📊 the run shows a bar per PC with what it is on (' + JSON.stringify(pr) + ')'); }
  // 🔧 clip 1's smoothing keeps failing: same PC again → ComfyUI restarted, same PC → the other PC → paused with why
  const c1 = L0.L.sm[0].cid, key = 'sm:' + c1; let id = L0.L.sm[0].id; const pcs = [];
  const failSm = async () => { pcs.push(await failTake(id)); await page.evaluate(c => { const x = REEL.R().pipe.L.sm.find(y => y.cid===c); x.nv = Date.now() - 100000; }, c1); await tick(); for(let k = 0; k < 20; k++){ const x = await LS(); const y = x.L.sm.find(z => z.cid===c1); if(x.state!=='run' || (y.id && y.id!==id) || (x.L.hold || {})[key]) break; await tick(); } return LS(); };
  let x1 = await failSm(); let n1 = x1.L.sm.find(z => z.cid===c1).id;
  ok(x1.state==='run' && n1 && n1!==id && x1.L.tries[key]===1 && await pcOfTake(n1)===pcs[0], '🔧 1st failure: the smoothing goes again on the same PC (' + JSON.stringify({x1, pc:await pcOfTake(n1), was:pcs[0]}) + ')');
  id = n1; const nA = agentCalls.length; let x2 = await failSm();
  ok(x2.L.tries[key]===2 && x2.L.hold[key] && agentCalls.length===nA + 1 && agentCalls[nA].body.clean===false && agentCalls[nA].host===pcs[1], '🔧 2nd failure: that PC\'s ComfyUI is restarted (quietly) and the smoothing waits for it (' + JSON.stringify({x2, calls:agentCalls.slice(nA)}) + ')');
  await page.evaluate(k => { REEL.R().pipe.L.hold[k].t0 -= 30000; }, key); for(let k = 0; k < 20; k++){ await page.evaluate(() => REEL.E().refresh && REEL.E().refresh()); await tick(); const y = (await LS()).L.sm.find(z => z.cid===c1); if(y.id && y.id!==id) break; }
  let x3 = await LS(), n3 = x3.L.sm.find(z => z.cid===c1).id;
  ok(n3 && n3!==id && await pcOfTake(n3)===pcs[1] && !x3.L.hold[key], '🔧 …once it answers again, the smoothing goes again on it (' + JSON.stringify({x3, pc:await pcOfTake(n3)}) + ')');
  id = n3; let x4 = await failSm(), n4 = x4.L.sm.find(z => z.cid===c1).id;
  ok(x4.L.tries[key]===3 && n4 && n4!==id && await pcOfTake(n4)!==pcs[2], '🔧 3rd failure: the other PC tries it (' + JSON.stringify({x4, pc:await pcOfTake(n4), was:pcs[2]}) + ')');
  id = n4; let x5 = await failSm(); await page.evaluate(() => REEL.refresh()); await page.waitForTimeout(300);
  const box5 = await page.evaluate(() => ({txt:document.querySelector('#runBox').textContent, go:!!document.querySelector('#runGo'), del:!!document.querySelector('#runDel')}));
  ok(x5.state==='paused' && /kept going wrong/.test(x5.err) && box5.go && box5.del && /stopped/.test(box5.txt), '🔧 4th failure: the run pauses and says why, with ▶ and 🗑 (' + JSON.stringify({x5, box5}) + ')');
  // ▶ carries on: the failure steps start over and the smoothing goes again
  await page.click('#runGo'); await page.waitForTimeout(300); for(let k = 0; k < 20; k++){ await tick(); const y = (await LS()).L.sm.find(z => z.cid===c1); if(y.id && y.id!==id) break; }
  let x6 = await LS(), n6 = x6.L.sm.find(z => z.cid===c1).id;
  ok(x6.state==='run' && n6 && n6!==id && !Object.keys(x6.L.tries).length, '▶ after the pause the smoothing goes again with fresh tries (' + JSON.stringify(x6) + ')');
  // smoothings back → ✨ clip 1, then clip 2 carrying on from it
  for(let k = 0; k < 20; k++){ await finishAll(); await tick(); const y = await LS(); if(y.L.ups.every(Boolean)) break; }
  let x7 = await LS(); const ch2 = await eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id); return t && t.up && t.up.chain ? t.up.chain.prev : null; }, x7.L.ups[1]);
  ok(x7.L.ups.every(Boolean) && x7.L.k===2 && ch2===x7.L.ups[0], '✨ both clips sent once smoothed, clip 2 carrying on from clip 1\'s ✨ (' + JSON.stringify({x7, ch2}) + ')');
  // clip 2's ✨ fails: only clip 2 goes again, still carrying on from clip 1's
  const u2old = x7.L.ups[1]; await failTake(u2old); await page.evaluate(() => REEL.refresh()); for(let k = 0; k < 20; k++){ await tick(); const y = await LS(); if(y.L.ups[1] && y.L.ups[1]!==u2old) break; }
  let x8 = await LS(); const ch8 = await eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id); return t && t.up && t.up.chain ? t.up.chain.prev : null; }, x8.L.ups[1]);
  ok(x8.L.ups[0]===x7.L.ups[0] && x8.L.ups[1] && x8.L.ups[1]!==u2old && ch8===x8.L.ups[0] && x8.L.tries['up:' + x8.L.sm[1].cid]===1, '🔧 clip 2\'s ✨ failed: only clip 2 goes again, carrying on from clip 1\'s ✨ (' + JSON.stringify({x8, ch8}) + ')');
  // 🔄 she redoes clip 1 mid-run: its smoothing and both ✨ (clip 2 carries on from it) are made again, clip 2's smoothing is kept
  const a3 = await mk('Mia opens the door slowly'); await done(a3, R, 'a3.webm'); await page.evaluate(() => REEL.go(0)).catch(() => {});
  // (mk added a clip to the open reel: take it back out, and give clip 1 the new option)
  await page.evaluate(([a3]) => { const r = REEL.R(); r.clips = r.clips.filter(c => !c.takes.includes(a3) || c.takes.length > 1); const c = r.clips[0]; c.takes.push(a3); c.pick = a3; REEL.save(); REEL.refresh(); }, [a3]);
  const sm2 = x8.L.sm[1].id; for(let k = 0; k < 20; k++){ await tick(); const y = await LS(); if(y.L.sm[0].from===a3 && y.L.sm[0].id) break; }
  let x9 = await LS();
  ok(x9.L.sm[0].from===a3 && x9.L.sm[0].id && x9.L.sm[1].id===sm2 && x9.L.k===0 && !x9.L.ups[0] && !x9.L.ups[1], '🔄 clip 1 redone mid-run: its smoothing goes again, both ✨ are dropped, clip 2\'s smoothing is kept (' + JSON.stringify(x9) + ')');
  // ⏳ a second reel's Run it all waits its turn
  const rB = await page.evaluate(([a1]) => { const S = REEL.S(); S.reels.push({id:'rQ', name:'Queue', clips:[], cur:0, t:Date.now()}); const r = S.reels.find(x => x.id==='rQ'); const back = S.open; S.open = 'rQ'; const c = REEL.addClip(0, {kind:'new', words:'q'}); c.takes = [a1]; c.pick = a1; S.pipe = {sm:true, up:true, seam:false, exp:false, k4:false}; REEL.pipeStart(); const st = r.pipe && r.pipe.state; S.open = back; REEL.refresh(); return st; }, [a1]);
  ok(rB==='queued', '⏳ a second reel\'s Run it all waits while the first runs (' + rB + ')');
  await finishAll(); for(let k = 0; k < 40; k++){ await finishAll(); await tick(); if((await LS()).state!=='run') break; }
  let x10 = await LS(); const qb = await page.evaluate(async () => { const r = REEL.S().reels.find(x => x.id==='rQ'); await REEL.pipeTick(r); return r.pipe.state; });
  ok(x10.state==='done' && qb==='run', '✓ the first run finishes, then the waiting one starts (' + JSON.stringify({x10:x10.state, err:x10.err, qb}) + ')');
  ok(awakes.length > 0, '☕ the PCs were asked to stay awake during the run (' + awakes.length + ')');
  await br.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
