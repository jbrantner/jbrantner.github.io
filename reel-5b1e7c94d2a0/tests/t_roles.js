// 🏭 Split the work (Jordan 2026-11-30, her drawings): Render does the final passes, Main does her renders, and each one only helps the other
// when it has nothing of its own. Work changes PC only between steps. Fake PCs with real queues (waiting / running), driven by hand.
// Run: CLIP=<a ~5 s video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_roles.js   (from the repo root)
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
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream'}); r.end(b); }); }).listen(8063);
  const br = await chromium.launch(), ctx = await br.newContext({viewport:{width:390, height:844}, deviceScaleFactor:1}); await ctx.addInitScript(() => { try{ localStorage.setItem('reel_split', '1'); }catch(e){} }); const page = await ctx.newPage();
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
  await page.addInitScript(([deck, pcs]) => { if(!sessionStorage.getItem('init')){ localStorage.clear(); localStorage.setItem('reel_split', '1'); localStorage.setItem('h3deck', JSON.stringify(deck)); sessionStorage.setItem('init', '1'); } window.H3_PCS = pcs; }, [DECK, PCS]);
  await page.goto('http://127.0.0.1:8063/reel-5b1e7c94d2a0/');
  await page.waitForFunction(() => window.REEL && REEL.E() && REEL.E().ready(), null, {timeout:30000});
  await page.waitForTimeout(800);
  const eng = page.frames().find(f => /engine=1/.test(f.url()));
  await eng.evaluate(() => { REBAL_AT = 1e15; }); // (⇄ an idle PC taking a waiting job is H3 Deck's own, tested in t_move / t_moveup; kept out of the way here)
  const T = id => eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id); return t ? {pc:t.pc, state:t.state, upStage:t.upStage || '', pids:(t.pieces || []).map(x => x.pid), upPid:t.upPid || '', from:t.up && t.up.chain ? t.up.chain.from || '' : ''} : null; }, id);
  const sweep = () => eng.evaluate(async () => { ROLE_AT = 0; MOVING = false; return await roleSweep(true); });
  const tick = async () => { await eng.evaluate(async () => { MOVING = false; await tick(); }); await page.waitForTimeout(150); };
  const mk = async w => page.evaluate(async w => { const E = REEL.E(), r = await E.make({words:w, who:['Lmia'], secs:5, n:1}); const c = REEL.addClip(REEL.clips().length, {kind:'new', words:w}); c.takes = r.ids.slice(); c.pick = r.ids[0]; return r.ids[0]; }, w);
  const done = (id, pc, name) => eng.evaluate(([id, pc, name]) => { const t = H3.S.takes.find(x => x.id===id); t.state = 'done'; t.pc = pc; t.pieces.forEach(p => { p.state = 'done'; p.file = {filename:name, subfolder:'H3Deck/' + id, type:'output'}; }); t.final = t.pieces[0].file; }, [id, pc, name]);
  const grade = (src, ref) => page.evaluate(async ([s, r]) => { const x = await REEL.E().grade({ref:{take:r, a:0, b:4}, clips:[{take:s, a:0, b:4}], str:1, light:true}); return x.ids ? x.ids[0] : null; }, [src, ref]);
  const reset = () => { for(const H of [R, M]){ Q[H].run = []; Q[H].pend = []; } };

  const r0 = await page.evaluate(() => REEL.E().roles());
  ok(r0.on && r0.active && r0.fin===R && r0.user===M, 'on by default with two PCs: Render finishes, Main renders (' + JSON.stringify(r0) + ')');

  // 1. both idle: her render goes to Main (Render is the faster PC, so without the split it would go there), a final step to Render
  const u1 = await mk('Mia walks in');
  ok((await T(u1)).pc===M, 'her new render goes to Main, though Render is faster (' + (await T(u1)).pc + ')');
  reset(); await done(u1, M, 'u1.mp4');
  const s0 = await mk('Mia sits'); reset(); await done(s0, M, 's0.mp4');
  const g1 = await grade(s0, u1);
  ok(g1 && (await T(g1)).pc===R, 'a final step (🎨 grade) goes to Render (' + (g1 && (await T(g1)).pc) + ')');

  // 2. (a) Render is on a final step and two renders of hers wait behind it (Main was off): she switches Main on, they move to Main
  reset(); await eng.evaluate(m => { H3.S.pcs.find(p => p.url===m).on = false; }, M);
  const u2 = await mk('Mia waves'), u3 = await mk('Mia laughs');
  ok((await T(u2)).pc===R && (await T(u3)).pc===R, 'Main off: her renders go to Render (' + (await T(u2)).pc + ',' + (await T(u3)).pc + ')');
  const g2 = await grade(s0, u1); start(R); // Render: *u2 u3 g2 (u2 running)
  await eng.evaluate(m => { H3.S.pcs.find(p => p.url===m).on = true; }, M);
  await sweep();
  ok((await T(u2)).pc===R && (await T(u3)).pc===M && (await T(g2)).pc===R, 'Render had a final step: the waiting render moved to Main, the running one stayed (' + line(R) + ' | ' + line(M) + ')');
  ok(Q[M].pend.length===1 && Q[R].pend.length===1, 'one waiting job left in each line (' + line(R) + ' | ' + line(M) + ')');

  // 3. (b) Main is helping with final steps (one running, two waiting); she sends a render: Main finishes its step, the other two go to Render
  reset(); const ga = await grade(s0, u1), gb = await grade(s0, u1), gc = await grade(s0, u1);
  // (pretend Main took them while it was idle)
  for(const id of [ga, gb, gc]){ await eng.evaluate(([id, m]) => { const t = H3.S.takes.find(x => x.id===id); t.pc = m; }, [id, M]); }
  Q[M].pend = Q[R].pend.splice(0); start(M); start(R); // Render runs nothing (no job of ours), Main: *ga gb gc
  Q[R].run = [[999, 'other']]; // Render is on a job of its own (a ComfyUI job not from Reel)
  const u4 = await mk('Mia jumps');
  ok((await T(u4)).pc===M, 'her render goes to Main, behind Main\'s final steps (' + line(M) + ')');
  await sweep();
  ok((await T(ga)).pc===M && (await T(gb)).pc===R && (await T(gc)).pc===R, 'Main keeps the step it is on, its waiting final steps move to Render (' + [ga, gb, gc].map(x => x.slice(-3)).join(',') + ': ' + line(R) + ' | ' + line(M) + ')');
  ok(Q[M].pend.length===1 && Q[M].pend[0][1]===(await T(u4)).pids[0], 'her render is next on Main (' + line(M) + ')');

  // 4. (c) Render frees up: it takes the final steps waiting on Main, oldest pass first; Main keeps the one it's on
  reset(); Q[R].run = []; const gd = await grade(s0, u1), ge = await grade(s0, u1), gf = await grade(s0, u1);
  for(const id of [gd, ge, gf]) await eng.evaluate(([id, m]) => { H3.S.takes.find(x => x.id===id).pc = m; }, [id, M]);
  Q[M].pend = Q[R].pend.splice(0); start(M); // Main: *gd ge gf, Render idle
  await sweep();
  ok((await T(gd)).pc===M && (await T(ge)).pc===R && (await T(gf)).pc===R, 'Render was free: it took Main\'s waiting final steps (' + line(R) + ' | ' + line(M) + ')');
  ok(Q[R].pend.map(x => x[1]).join()===[(await T(ge)).pids[0], (await T(gf)).pids[0]].join(), 'in the order they were made (' + line(R) + ')');
  await sweep();
  ok((await T(gd)).pc===M && Q[M].pend.length===0, 'Main finishes its step and then has nothing (no ping-pong) (' + line(R) + ' | ' + line(M) + ')');

  // 5. (d) Main is off; Render is on a final step with two more waiting; she sends a render: it goes ahead of the waiting final steps
  reset(); await eng.evaluate(m => { H3.S.pcs.find(p => p.url===m).on = false; }, M);
  const gg = await grade(s0, u1), gh = await grade(s0, u1), gi = await grade(s0, u1); start(R);
  const u5 = await mk('Mia spins');
  ok((await T(u5)).pc===R, 'Main off: her render goes to Render (' + line(R) + ')');
  await sweep();
  const u5p = (await T(u5)).pids[0];
  ok(Q[R].run[0][1]===(await T(gg)).pids[0] && Q[R].pend[2] && Q[R].pend[2][1]===u5p, '🤝 Main off: the final steps Render has keep going first, her render waits behind them (' + line(R) + ')');
  ok(Q[R].pend.length===3 && [gh, gi].every(id => id), 'the other final steps wait behind it (' + line(R) + ')');
  await sweep(); ok(Q[R].pend[2] && Q[R].pend[2][1]===u5p, 'a second look changes nothing (' + line(R) + ')');
  await eng.evaluate(m => { H3.S.pcs.find(p => p.url===m).on = true; }, M);

  // 6. Render off: final steps go to Main
  reset(); await eng.evaluate(r => { H3.S.pcs.find(p => p.url===r).on = false; }, R);
  const gj = await grade(s0, u1);
  ok((await T(gj)).pc===M, 'Render off: a final step goes to Main (' + (await T(gj)).pc + ')');
  await eng.evaluate(r => { H3.S.pcs.find(p => p.url===r).on = true; }, R);

  // 7. a ✨ chain changes PC between clips: clip 1's ✨ runs on Main, clip 2's ✨ waits behind it there; Render frees up and takes clip 2;
  //    clip 2 then reads clip 1's saved ending from Main's folder, once clip 1's video shows up on Render
  await page.evaluate(() => REEL.E().setRoles({lanes:false})); // (🤝 Teamwork keeps a ✨ chain on one PC; this is the older split, Teamwork off)
  reset(); await eng.evaluate(() => { for(const t of H3.S.takes) if(t.state==='working'){ t.state = 'done'; t.upStage = t.upStage ? 'done' : t.upStage; } });
  const c1 = await mk('Mia opens the door'), c2 = await mk('Mia steps out'); reset(); await done(c1, M, 'c1.mp4'); await done(c2, M, 'c2.mp4');
  await eng.evaluate(m => { H3.S.pcs.find(p => p.url!==m).on = false; }, M); // (both ✨ start on Main, as if Render had been busy)
  const fx = await page.evaluate(async ([a, b]) => REEL.E().final({clips:[{take:a, a:0, b:4}, {take:b, a:0, b:4}], den:0.5}), [c1, c2]);
  const [x1, x2] = fx.ids || [];
  await eng.evaluate(r => { H3.S.pcs.find(p => p.url===r).on = true; }, R);
  ok(x1 && x2 && (await T(x1)).pc===M && (await T(x2)).pc===M, 'two ✨ passes, both on Main (' + (x1 && (await T(x1)).pc) + ')');
  for(let i = 0; i < 6 && !(Q[M].pend.length >= 2); i++) await tick();
  start(M);
  const tx1 = await T(x1), tx2 = await T(x2);
  ok(Q[M].run.length===1 && tx1.upPid===Q[M].run[0][1] && Q[M].pend.some(x => x[1]===tx2.upPid), 'clip 1 ✨ running on Main, clip 2 ✨ waiting behind it (' + line(M) + ')');
  await sweep();
  ok((await T(x1)).pc===M && (await T(x2)).pc===R && (await T(x2)).upStage==='start' && !Q[M].pend.length, 'Render was free: clip 2 ✨ moved to Render, not queued until clip 1 is done (' + JSON.stringify(await T(x2)) + ' ' + line(M) + ')');
  await tick(); ok(!Q[R].pend.length && !Q[R].run.length, 'it waits for clip 1 (' + line(R) + ')');
  // clip 1 finishes on Main, but Render can't see its video yet
  const nm1 = 'x1done'; HIDE.add(R + '|' + nm1 + '.mp4'); finishJob(M, nm1);
  for(let i = 0; i < 3; i++) await tick();
  ok((await T(x1)).state==='done' && !Q[R].pend.length, 'clip 1 done; clip 2 waits until Dropbox brings its video to Render (' + line(R) + ')');
  HIDE.clear(); await tick();
  await eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id); if(t.seenAt) t.seenAt -= 20000; }, x2);
  for(let i = 0; i < 3 && !Q[R].pend.length; i++) await tick();
  const q2 = (await T(x2)).upPid, g2s = (sent.find(s => s.pid===q2) || {}).g || {};
  const ld = Object.values(g2s).find(n => n.class_type==='MiniMaxH3MotionContextLoadLatent');
  ok(q2 && Q[R].pend.some(x => x[1]===q2), 'then clip 2 ✨ is queued on Render (' + line(R) + ')');
  ok((await T(x2)).from===M && ld, 'and carries on from clip 1\'s saved ending in Main\'s folder (' + (await T(x2)).from + ' ' + (ld && ld.inputs.latent_path) + ')');

  // 8. ⚙: switching it off, and picking the other PC as the finishing one
  await page.evaluate(() => REEL.E().setRoles({on:false, lanes:false})); reset(); await eng.evaluate(() => { for(const t of H3.S.takes){ if(t.state==='working') t.state = 'done'; (t.pieces || []).forEach(p => p.state = 'done'); } for(const p of H3.S.pcs) pcOf(p.url).queue = {queue_running:[], queue_pending:[]}; }); const u6 = await mk('Mia sleeps');
  const r1 = await page.evaluate(() => REEL.E().roles());
  ok(!r1.on && !r1.active && (await T(u6)).pc===R, 'off: her render goes to the less busy, faster PC again (' + (await T(u6)).pc + ')');
  await page.evaluate(m => REEL.E().setRoles({on:true, fin:m}), M); reset();
  const r2 = await page.evaluate(() => REEL.E().roles()), u7 = await mk('Mia dreams');
  ok(r2.fin===M && r2.user===R && (await T(u7)).pc===R, 'Main picked as the finishing PC: her renders go to Render (' + JSON.stringify(r2) + ')');
  await page.evaluate(r => REEL.E().setRoles({fin:r}), R);
  await page.click('#stBtn').catch(() => {}); await page.evaluate(() => REEL.setSheet && REEL.setSheet()).catch(() => {});
  await br.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
