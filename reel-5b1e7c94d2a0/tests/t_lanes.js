// 🛤 Lanes (Jordan 2026-12-01): a ⚙ switch, off by default: on, ▶ Run it all / final passes go to one PC, her shots to the other, and neither
// takes the other's work unless that PC is off. Fake PCs with real queues. Run: CLIP=<a ~5 s video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_lanes.js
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

  // 0. 🤝 Teamwork (2026-12-01) turns the lanes on by default; switched off, the old Split the work stays hidden, and jobs go to the less busy PC as before
  const rD = await page.evaluate(() => REEL.E().roles());
  ok(rD.lanes && rD.lanesActive && !rD.help, '🤝 teamwork (lanes) on by default, 🙋 Help off (' + JSON.stringify(rD) + ')');
  await page.evaluate(() => { setSheet(); document.querySelector('#stLane [data-l="0"]').click(); closeSheet(); });
  const r0 = await page.evaluate(() => REEL.E().roles());
  ok(!r0.lanes && !r0.lanesActive && !r0.active, 'lanes off after tapping Off (' + JSON.stringify(r0) + ')');
  const s0 = await sheet(); ok(s0.lane && !s0.laneFin && !s0.split && s0.on==='Off', '⚙ shows the 🛤 switch (Off), not the old 🏭 split (' + JSON.stringify(s0) + ')');
  const u0 = await mk('Mia walks in'); ok((await T(u0)).pc===R, 'off: her shot goes to the faster idle PC, Render (' + (await T(u0)).pc + ')');
  reset(); await done(u0, R, 'u0.mp4'); const v0 = await mk('Mia sits'); reset(); await done(v0, M, 'v0.mp4'); await settle();

  // 1. switched on from ⚙: shots to Main, final passes to Render
  await page.evaluate(() => { setSheet(); document.querySelector('#stLane [data-l="1"]').click(); });
  const r1 = await page.evaluate(() => REEL.E().roles()); const s1 = await sheet();
  ok(r1.lanes && r1.lanesActive && r1.active && r1.fin===R && r1.user===M, 'tapping On turns lanes on, Render runs it all (' + JSON.stringify(r1) + ')');
  ok(s1.on==='On' && s1.laneFin, '⚙ shows On and the ▶ Run it all PC picker (' + JSON.stringify(s1) + ')');
  const u1 = await mk('Mia waves'); ok((await T(u1)).pc===M, 'on: her shot goes to Main though Render is idle and faster (' + (await T(u1)).pc + ')');
  const g1 = await grade(v0, u0); ok(g1 && (await T(g1)).pc===R, 'on: a final pass (🎨 grade) goes to Render (' + (g1 && (await T(g1)).pc) + ')');
  // Render busy with a long line: final passes still go there
  reset(); await settle(); Q[R].run = [[900, 'x']]; Q[R].pend = [[901, 'y'], [902, 'z']]; await eng.evaluate(r => { pcOf(r).queue = {queue_running:[[900, 'x']], queue_pending:[[901, 'y'], [902, 'z']]}; }, R);
  const g2 = await grade(v0, u0); ok((await T(g2)).pc===R, 'Render busy: a final pass still waits on Render, not Main (' + (await T(g2)).pc + ')');

  // 2. ⇄ strict: an idle Main doesn't take Render's waiting final passes, an idle Render doesn't take Main's waiting shots
  reset(); await settle(); Q[R].run = [[910, 'busy']]; const g3 = await grade(v0, u0), g4 = await grade(v0, u0);
  ok((await T(g3)).pc===R && (await T(g4)).pc===R && Q[R].pend.length===2, 'two final passes waiting on Render (' + line(R) + ')');
  await rebal(); await sweep();
  ok((await T(g3)).pc===R && (await T(g4)).pc===R && !Q[M].pend.length, 'idle Main leaves them on Render (' + line(R) + ' | ' + line(M) + ')');
  reset(); await settle(); Q[M].run = [[920, 'busy']]; const u2 = await mk('Mia laughs'), u3 = await mk('Mia jumps');
  ok((await T(u2)).pc===M && (await T(u3)).pc===M, 'two shots waiting on Main (' + line(M) + ')');
  await eng.evaluate(id => { H3.S.takes.find(x => x.id===id).state = 'working'; }, g3); // (a final render is still going: a step not queued yet)
  await rebal(); await sweep();
  ok((await T(u2)).pc===M && (await T(u3)).pc===M && !Q[R].pend.length, 'a final render going: idle Render leaves them on Main (' + line(R) + ' | ' + line(M) + ')');
  // 🤝 (2026-12-02) no final render going: the idle Render takes a waiting shot
  await eng.evaluate(() => { H3.S.takes.forEach(t => { if(t.state==='working' && (t.sm || t.up || t.combo || t.snd || t.smClip)) t.state = 'done'; }); }); await rebal();
  ok(((await T(u2)).pc===R) !== ((await T(u3)).pc===R), 'no final render going: the idle Render takes one waiting shot (' + line(R) + ' | ' + line(M) + ')');
  // ⇄ (2026-12-02 "more fails"): a look at Main already under way when the shot moved must not read it as her cancel or a lost job
  const mv = (await T(u2)).pc===R ? u2 : u3;
  const gx = await eng.evaluate(async id => { const t = H3.S.takes.find(x => x.id===id), old = (t.gone || [])[0]; if(!old) return 'no t.gone';
    const keep = {pc:t.pc, pid:t.pieces[0].pid, st:t.pieces[0].state}; t.pc = Object.keys(LIVE).length >= 0 ? H3.S.pcs.find(p => p.url!==t.pc).url : t.pc; t.pieces[0].pid = old; t.pieces[0].state = 'queued'; t.pieces[0].tq = Date.now() - 60000;
    pcOf(t.pc).queue = {queue_running:[], queue_pending:[]}; await tick(); const r = {state:t.state, pst:t.pieces[0].state, err:t.pieces[0].err || '', cut:!!t.cut}; t.pc = keep.pc; t.pieces[0].pid = keep.pid; t.pieces[0].state = keep.st; return r; }, mv);
  ok(gx && gx.state==='working' && gx.pst==='queued' && !gx.cut && !gx.err, '⇄ a moved shot\'s old job leaving Main is not a fail or a cancel (' + JSON.stringify(gx) + ')');
  // (with lanes off, ⇄ does move one: the old way)
  await page.evaluate(() => REEL.E().setRoles({lanes:false})); await rebal();
  ok((await T(u2)).pc===R || (await T(u3)).pc===R, 'off: the idle Render takes a waiting shot again (' + line(R) + ' | ' + line(M) + ')');
  await page.evaluate(() => REEL.E().setRoles({lanes:true}));

  // 3. a PC switched off hands its lane to the other
  reset(); await settle(); await eng.evaluate(r => { H3.S.pcs.find(p => p.url===r).on = false; }, R);
  const g5 = await grade(v0, u0); ok((await T(g5)).pc===M, 'Render off: final passes go to Main (' + (await T(g5)).pc + ')');
  await eng.evaluate(r => { H3.S.pcs.find(p => p.url===r).on = true; }, R);
  reset(); await settle(); await eng.evaluate(m => { H3.S.pcs.find(p => p.url===m).on = false; }, M);
  const u4 = await mk('Mia spins'); ok((await T(u4)).pc===R, 'Main off: shots go to Render (' + (await T(u4)).pc + ')');
  await eng.evaluate(m => { H3.S.pcs.find(p => p.url===m).on = true; }, M);

  // 3b. (Jordan 2026-12-04) a 🧵 bridge over a smoothing's join is part of the final render: with Render on a final pass and 🙋 Help off,
  //     it waits on Render instead of moving to Main as if it were her shot
  reset(); await settle(); const gb = await grade(v0, u0); start(R);
  const br1 = await eng.evaluate(async src => { const n0 = H3.S.takes.length; await window.H3Redo({take:src, a:2.3, b:2.7, ctx:24, n:1, bridge:{rest:[], n:1, k:1, seam:60, words:'', up:null, from:src}}); return H3.S.takes.length > n0 ? H3.S.takes[0].id : null; }, u0);
  ok(br1 && (await T(br1)).pc===R && await eng.evaluate(id => finJob(H3.S.takes.find(x => x.id===id)), br1), 'a 🧵 bridge redo counts as a final pass and goes to Render (' + (br1 && (await T(br1)).pc) + ')');
  await sweep(); await rebal();
  ok(br1 && (await T(br1)).pc===R && !Q[M].pend.length, 'Render busy with a final pass: the bridge waits on Render, not moved to Main (' + line(R) + ' | ' + line(M) + ')');

  // 4. picking Main as the Run it all PC swaps the lanes; it sticks over a reload
  reset(); await settle(); await page.evaluate(() => { setSheet(); document.querySelector('#stLaneFin [data-f="http://main.test"]').click(); });
  const r4 = await page.evaluate(() => REEL.E().roles()), u5 = await mk('Mia dreams');
  ok(r4.fin===M && r4.user===R && (await T(u5)).pc===R, 'Main picked for Run it all: shots go to Render (' + JSON.stringify(r4) + ')');
  await page.waitForTimeout(800); await page.reload(); await page.waitForFunction(() => window.REEL && REEL.E() && REEL.E().ready(), null, {timeout:30000});
  const r5 = await page.evaluate(() => REEL.E().roles()); ok(r5.lanes && r5.fin===M, 'still on after a reload (' + JSON.stringify(r5) + ')');
  // 🧠 (2026-12-03) a ✨ that runs out of GPU memory goes again once by itself, decoding in smaller pieces
  HIST['oom1'] = {status:{completed:false, status_str:'error', messages:[['execution_error', {exception_message:'Allocation on device 0 would exceed allowed memory. (out of memory)'}]]}, outputs:{}};
  await page.waitForTimeout(800); const eng2 = page.frames().find(f => /engine=1/.test(f.url()));
  const om = await eng2.evaluate(async r => { const t = {id:'oomT', pc:r, state:'working', pieces:[], up:{}, upStage:'queued', upPid:'oom1', tu:Date.now(), t:Date.now()}; H3.S.takes.push(t);
    await tickUpscale(t); const a = {stage:t.upStage, oom:t.oomTry, err:t.upErr || ''}; t.upStage = 'queued'; t.upPid = 'oom1'; await tickUpscale(t); const a2 = {stage:t.upStage, oom:t.oomTry, err:t.upErr || ''};
    t.upStage = 'queued'; t.upPid = 'oom1'; await tickUpscale(t); const b = {stage:t.upStage, err:t.upErr || ''}; pcOf(r).online = true;
    H3.S.takes.splice(H3.S.takes.indexOf(t), 1); return {a, a2, b}; }, R);
  const rs = await eng2.evaluate(([r, m]) => ({own:finJob({id:'a', mine:'a', up:{}}), copy:finJob({id:'b', mine:'a', up:{}}), to:roleUrl({id:'a', mine:'a', up:{}, pieces:[]}, () => true), fin:roleUrl({id:'c', up:{}, pieces:[]}, () => true), r:finUrl(), m:userUrl()}), [R, M]);
  ok(rs.own===false && rs.copy===true && rs.to===rs.m && rs.fin===rs.r, '🧬 a Restyle ✨ goes like her shots (shots PC), a copy made from it later is a final pass again (' + JSON.stringify(rs) + ')');
  ok(om.a.stage==='start' && om.a.oom===1 && !om.a.err && om.a2.stage==='start' && om.a2.oom===2 && om.b.stage==='done' && /Allocation/.test(om.b.err), '🧠 out of GPU memory: freed + smaller tiles, then ComfyUI restart, then shown as failed (' + JSON.stringify(om) + ')');
  await br.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
