// ▶ Run it all keeps its in-between videos to itself (Jordan 2026-12-01) and runs on every reel, open or not: while it runs the options it
// makes aren't shown under the clips and one bar shows the whole run; done = finished versions picked, in-between ones archived; ■ Stop =
// everything it made deleted and the clips back as they were; a run keeps going with another reel open. Fake PCs.
// Run: CLIP=<a ~5 s video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_runtidy.js   (from the repo root)
const { chromium } = require('playwright');
const path = require('path'), http = require('http'), fs = require('fs');
const R = 'http://render.test', M = 'http://main.test', CLIP = process.env.CLIP;
if(!CLIP || !fs.existsSync(CLIP)){ console.log('set CLIP to a short video'); process.exit(2); }
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if(!c) fails++; };
const SCHEMA = {
  UNETLoader:{input:{required:{unet_name:[['DaSiWa-MiniMaxH3-Hybrid-Turbo-V2.safetensors', 'DaSiWa-MiniMaxH3-Hybrid-V2.safetensors', 'minimax_h3_ref2va_pruned_int8_convrot.safetensors', 'singularityV2X10eros_prismPIKA.safetensors']], weight_dtype:[['default']]}}},
  LoraLoaderModelOnly:{input:{required:{lora_name:[['minimax_h3_ref2v_turbo_4step.safetensors', 'glow.safetensors']], strength_model:['FLOAT', {default:1}]}}},
  MiniMaxH3MotionContext:{input:{required:{}, optional:{context_frames:['IMAGE'], context_latent:['LATENT'], audio_vae:['VAE'], context_audio:['AUDIO']}}},
  CLIPLoader:{input:{required:{clip_name:[['minimax_h3_text_encoder.safetensors']], type:[['minimax']], device:[['default']]}}},
  VAELoader:{input:{required:{vae_name:[['minimax_h3_video_vae_fp16.safetensors', 'minimax_h3_audio_vae.safetensors']]}}},
  ImageBatch:{input:{required:{image1:['IMAGE'], image2:['IMAGE']}}},
};
const OTHER = ['ColorMatch','ConditioningSetTimestepRange','ConditioningCombine','MiniMaxH3ReferenceToVideo','NAGGuiderMiniMaxH3','CLIPTextEncode','MiniMaxH3MotionContextTrim','MiniMaxH3MotionContextSaveLatent','MiniMaxH3MotionContextLoadLatent','MiniMaxH3AddGuide','MMH3FitReferences','RenderDeckH3Join',
  'LoadImage','LoadVideo','BasicGuider','BasicScheduler','KSamplerSelect','RandomNoise','SamplerCustomAdvanced','VAEDecodeTiled','VAEDecodeAudio','CreateVideo','SaveVideo','ConcatenateVideo','GetVideoComponents','ImageScale',
  'BboxDetectorSEGS','UltralyticsDetectorProvider','SplitSigmas','DisableNoise','SegsToCombinedMask','MaskToImage','PreviewImage','Video Slice','ImageFromBatch','TrimAudioDuration','VAEEncode','LTXVSeparateAVLatent','LTXVConcatAVLatent','ManualSigmas'];
const nodes = (g, t) => Object.values(g).filter(n => n.class_type===t);
(async () => {
  const root = path.join(__dirname, '..', '..'); const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream'}); r.end(b); }); }).listen(8070);
  const br = await chromium.launch(), ctx = await br.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2}), page = await ctx.newPage();
  page.on('pageerror', e => { console.log('PAGE ERROR', e.message); fails++; });
  const sent = [], faces = [];
  const MASK = (() => { const zlib = require('zlib'), W = 64, rows = []; for(let y = 0; y < W; y++){ const r = Buffer.alloc(W + 1); for(let x = 0; x < W; x++) r[x + 1] = (x >= 20 && x <= 35 && y >= 4 && y <= 19) ? 255 : 0; rows.push(r); }
    const crc = b => { let c, t = []; for(let n = 0; n < 256; n++){ c = n; for(let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } c = 0xffffffff; for(const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const ch = (ty, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
    const h = Buffer.alloc(13); h.writeUInt32BE(W, 0); h.writeUInt32BE(W, 4); h[8] = 8; h[9] = 0;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', h), ch('IDAT', zlib.deflateSync(Buffer.concat(rows))), ch('IEND', Buffer.alloc(0))]); })();
  const exps = [], drops = [], dels = []; let OLD = false, EXPN = 0, EXPFAIL = 0;
  const fake = async rt => { const u = new URL(rt.request().url()), p = u.pathname, J = o => rt.fulfill({status:200, contentType:'application/json', headers:{'Access-Control-Allow-Origin':'*'}, body:JSON.stringify(o)});
    if(p==='/system_stats') return J({devices:[]});
    // 🙂 the face finder: a 64x64 mask with the face box at x 20-35, y 4-19
    if(p==='/object_info/UltralyticsDetectorProvider') return J({UltralyticsDetectorProvider:{input:{required:{model_name:[['bbox/hand_yolov8s.pt', 'bbox/face_yolov8m.pt']]}}}});
    if(p==='/prompt' && /BboxDetectorSEGS/.test(rt.request().postData() || '')){ const g = JSON.parse(rt.request().postData()).prompt; faces.push(g); return J({prompt_id:'face' + faces.length}); }
    if(p.startsWith('/history/face')){ const id = p.slice(9); return J({[id]:{status:{completed:true, status_str:'success'}, outputs:{6:{images:[{filename:'m.png', subfolder:'', type:'temp'}]}}}}); }
    if(p==='/view' && u.searchParams.get('type')==='temp') return rt.fulfill({status:200, contentType:'image/png', headers:{'Access-Control-Allow-Origin':'*'}, body:MASK});
    if(p==='/object_info' || p.startsWith('/object_info/')){ const c = decodeURIComponent(p.slice(13)); if(!c){ const all = Object.assign({}, SCHEMA); OTHER.forEach(o => all[o] = {input:{required:{}}}); return J(all); } return J(SCHEMA[c] ? {[c]:SCHEMA[c]} : OTHER.includes(c) ? {[c]:{input:{required:{}}}} : {}); }
    if(p==='/agent/status') return J({agent:1, comfy:'up', wanted:true});
    if(p==='/queue') return J({queue_running:[], queue_pending:[]});
    if(p==='/renderdeck/images') return J({shared:true, pc:'Output_Render', images:[]});
    if(p.startsWith('/userdata/')){ if(rt.request().method()!=='GET') sent.push({userdata:p}); return rt.request().method()==='GET' ? rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}) : J({}); }
    if(p.startsWith('/renderdeck/h3run')){ sent.push({run:p}); return J({}); }
    if(p==='/renderdeck/h3export'){ if(rt.request().method()==='POST'){ exps.push(Object.assign(JSON.parse(rt.request().postData()), {_host:u.origin})); EXPN = 0; return J({id:'ex1', state:'working'}); } EXPN++; if(EXPFAIL && EXPN > 1){ EXPFAIL--; EXPN = 0; return J({id:'ex1', state:'failed', error:'ffmpeg went away'}); } return J(EXPN <= 3 ? {id:'ex1', state:'working', done:EXPN, total:10} : {id:'ex1', state:'done', done:10, total:10, file:{filename:'reel_ex1.mp4', subfolder:'H3Film/reel', type:'output'}}); }
    if(p==='/renderdeck/h3drop'){ drops.push(Object.assign(JSON.parse(rt.request().postData()), {_host:u.origin})); return OLD ? rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}) : J({dropped:1}); }
    if(p==='/renderdeck/delete'){ dels.push(JSON.parse(rt.request().postData())); return J({moved:1}); }
    if(p==='/view') return rt.fulfill({status:200, contentType:'video/webm', headers:{'Access-Control-Allow-Origin':'*'}, body:fs.readFileSync(CLIP)});
    if(p==='/upload/image'){ await new Promise(z => setTimeout(z, 250)); return J({name:'up_' + Date.now() + Math.random().toString(36).slice(2, 6) + '.png', subfolder:'h3deck', type:'input'}); }
    if(p==='/prompt'){ await new Promise(z => setTimeout(z, 200)); const pid = 'p' + (sent.length + 1); sent.push({pid, host:u.origin, g:JSON.parse(rt.request().postData()).prompt}); return J({prompt_id:pid}); }
    if(p.startsWith('/history')) return J({});
    return rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}); };
  await page.route(R + '/**', fake); await page.route(M + '/**', fake);
  const PNG = fs.readFileSync(path.join(root, 'reel-5b1e7c94d2a0', 'icon-violet-180.png')).toString('base64');
  const DECK = {pcs:[{name:'Render', url:R, on:true, speed:1}], f:{model:'', aspect:'16:9', mp:0.41, turbo:true}, takes:[],
    lib:[{id:'Lmia', kind:'char', name:'Mia', stand:'woman', desc:'red hair', pics:['mPic'], keep:'exact', what:''}], media:{mPic:{id:'mPic', kind:'img', name:'mia.png', type:'image/png', w:180, h:180, thumb:'data:image/png;base64,' + PNG}}, up:{['mPic|' + R]:'h3deck/h3deck_mPic.png'}};
  await page.addInitScript(([deck, r]) => { if(!sessionStorage.getItem('init')){ localStorage.clear(); localStorage.setItem('h3deck', JSON.stringify(deck)); sessionStorage.setItem('init', '1'); } window.H3_PCS = [{name:'Render', url:r, on:true, speed:1}]; }, [DECK, R]);
  await page.goto('http://127.0.0.1:8070/reel-5b1e7c94d2a0/'); await page.waitForFunction(() => window.REEL && REEL.E() && REEL.E().ready(), null, {timeout:30000}); await page.waitForTimeout(800);
  const eng = page.frames().find(f => /engine=1/.test(f.url()));
  const finish = async () => { await eng.evaluate(() => { H3.S.takes.forEach(t => { if(t.state!=='working') return; t.state = 'done'; t.pieces.forEach(p => { p.state = 'done'; p.file = {filename:t.name + '_p.webm', subfolder:'Output_Render/' + t.dir, type:'output'}; }); t.final = {filename:t.name + '.webm', subfolder:'Output_Render/' + t.dir, type:'output'}; }); H3.saveNow(); });
    await page.evaluate(() => REEL.refresh()); await page.waitForTimeout(1500); };
  await page.evaluate(() => { REEL.R().cast = ['Lmia']; });
  const mk = await page.evaluate(async () => { const E = REEL.E(), out = [];
    for(const w of ['Mia walks to the window', 'Mia sits on the bed']){ const ids = await REEL.send(document.createElement('button'), () => E.make({words:w, who:['Lmia'], secs:3, n:1})); const c = REEL.addClip(out.length, {kind:'new', words:w, who:['Lmia']}); REEL.addTakes(c, ids, {}, w); out.push(ids[0]); }
    return out; });
  await finish(); await page.evaluate(() => REEL.go(0));
  const base = await page.evaluate(() => REEL.clips().map(c => ({id:c.id, pick:c.pick, takes:c.takes.slice()})));
  ok(base.length===2 && base.every(c => c.pick && c.takes.length===1), 'two clips, one option each (' + JSON.stringify(base) + ')');
  // 1. a run: 🪄 smooth, ⬇ export (the fake PCs here have no ✨ upscaler)
  await page.evaluate(() => { REEL.S().pipe = {sm:true, up:false, seam:false, exp:true, k4:false}; REEL.pipeStart(); });
  await page.waitForFunction(() => { const P = REEL.R().pipe; return P && P.sm && P.sm.filter(x => x.id).length===2; }, null, {timeout:20000}).catch(() => {});
  await page.evaluate(() => REEL.refresh()); await page.waitForTimeout(300);
  const mid = await page.evaluate(() => ({opts:[...document.querySelectorAll('#opts .optGrid > .opt')].map(d => d.dataset.o || d.dataset.sj), takes:REEL.cur().takes.slice(), bar:!!document.querySelector('#runBox .runbar'), head:(document.querySelector('#runBox .runh b') || {}).textContent || '', note:document.querySelector('#optNote').textContent}));
  ok(mid.takes.length===2 && mid.opts.length===1 && mid.opts[0]===mid.takes[0] && mid.bar && /step 1 of 2/.test(mid.head) && /Run it all is working on this clip/.test(mid.note),
    'while it runs: the smoothing isn\'t shown under the clip, one bar shows the run (' + JSON.stringify(mid) + ')');
  for(let k = 0; k < 12; k++){ await finish(); await page.evaluate(() => REEL.pipeTick()); await page.waitForTimeout(500); if(await page.evaluate(() => REEL.R().pipe.state!=='run')) break; }
  await page.waitForFunction(() => REEL.R().pipe.state!=='run', null, {timeout:20000}).catch(() => {});
  await page.waitForTimeout(500); await page.evaluate(() => REEL.refresh()); await page.waitForTimeout(300);
  const done = await page.evaluate(() => ({state:REEL.R().pipe.state, cs:REEL.clips().map(c => ({pick:c.pick, n:c.takes.length, arch:(c.arch || []).slice(), up:!!((c.meta || {})[c.pick] || {}).fin})), opts:[...document.querySelectorAll('#opts .optGrid > .opt')].length, txt:document.querySelector('#runBox').textContent, P:Object.assign({}, REEL.R().pipe, {base:0}), st:REEL.clips().map(c => c.takes.map(id => REEL.info(id).state))}));
  const fin = await page.evaluate(() => ({L:JSON.parse(JSON.stringify(REEL.R().finals || [])), rows:document.querySelectorAll('#finBox .fin').length, ex:JSON.parse(JSON.stringify(REEL.R().exp || null))}));
  ok(done.state==='done' && done.cs.every((c, i) => c.n===1 && !c.arch.length && c.pick===base[i].pick) && /Finished renders/.test(done.txt) && done.opts===1,
    '🏁 done: the smoothings were deleted, each clip is back as it was, the bar says the video is in Finished renders (' + JSON.stringify(done) + ')');
  ok(fin.L.length===1 && fin.rows===1 && fin.ex && fin.L[0].file.filename===fin.ex.file.filename && done.P.final===fin.L[0].id, '🏁 the export is kept as one finished video, listed under the bar (' + JSON.stringify(fin) + ')');
  const cl = await page.evaluate(() => !document.querySelector('#finDet').open && /Finished renders \(1\)/.test(document.querySelector('#finDet summary').textContent));
  ok(cl, '📁 Finished renders is a folder, closed until tapped, with the count');
  await page.click('#finDet summary'); await page.waitForTimeout(200);
  ok(await page.evaluate(() => document.querySelector('#finDet').open && getComputedStyle(document.querySelector('#finBox [data-a="rm"]')).display==='none'), '📁 opens on a tap; 🗑 Remove is hidden behind ⋯ More');
  await page.click('#finBox [data-a="more"]'); await page.click('#finBox [data-a="rm"]'); await page.click('#finBox [data-a="rm"]'); await page.waitForTimeout(200);
  ok(await page.evaluate(() => !(REEL.R().finals || []).length && !document.querySelector('#finBox').innerHTML), '🏁 ⋯ More › 🗑 twice takes it off the list');
  await page.click('#runOk'); await page.waitForTimeout(200);
  ok(await page.evaluate(() => !document.querySelector('#runBox').innerHTML), '✕ hides the finished bar');
  // 2. ■ Stop: what it made is deleted and the clips are back as they were
  const b2 = await page.evaluate(() => REEL.clips().map(c => ({pick:c.pick, takes:c.takes.slice(), in:c.in || 0})));
  await page.evaluate(() => { REEL.S().pipe = {sm:true, up:false, seam:false, exp:true, k4:false}; REEL.pipeStart(); });
  await page.waitForFunction(() => { const P = REEL.R().pipe; return P && P.sm && P.sm.filter(x => x.id).length===2; }, null, {timeout:20000}).catch(() => {});
  for(let k = 0; k < 10; k++){ await finish(); await page.evaluate(() => REEL.pipeTick()); await page.waitForTimeout(800); if(await page.evaluate(() => REEL.R().pipe.i > 0)) break; } // (smoothings picked, the export going out)
  await page.waitForFunction(() => REEL.R().pipe.expSent, null, {timeout:15000}).catch(() => {}); await page.waitForTimeout(300);
  const picked = await page.evaluate(() => REEL.clips().map(c => c.pick));
  const made = await page.evaluate(() => [...REEL.runMade(REEL.R(), REEL.R().pipe)]);
  await page.evaluate(() => REEL.refresh()); await page.waitForTimeout(300);
  await page.click('#runStop'); await page.click('#runStop'); await page.waitForTimeout(1500);
  // ⏸ (Jordan 2026-12-01) ■ Stop pauses: the pieces stay (hidden), the bar stays with ▶ and 🗑
  const ps = await page.evaluate(m => ({state:REEL.R().pipe.state, left:window.frames[0].H3.S.takes.filter(t => m.includes(t.id)).length, txt:document.querySelector('#runBox').textContent, go:!!document.querySelector('#runGo'), del:!!document.querySelector('#runDel'), n:REEL.R().pipe.nPieces}), made);
  ok(ps.state==='paused' && ps.left===2 && ps.go && ps.del && /paused/.test(ps.txt) && /2 pieces kept/.test(ps.txt), '⏸ Pause (during the export): the run is paused, its 2 smoothings are kept, the bar shows ▶ and 🗑 with the pieces\' size (' + JSON.stringify(ps) + ')');
  ok(!(await page.evaluate(() => REEL.pipeStart())), '⏸ a reel with a paused run can\'t start another one until it is carried on or deleted');
  await page.click('#runDel'); await page.click('#runDel'); await page.waitForTimeout(1500);
  const st = await page.evaluate(m => ({state:REEL.R().pipe.state, cs:REEL.clips().map(c => ({pick:c.pick, takes:c.takes.slice(), in:c.in || 0})), left:window.frames[0].H3.S.takes.filter(t => m.includes(t.id)).length, box:document.querySelector('#runBox').innerHTML}), made);
  ok(made.length===2 && made.every(id => picked.includes(id)) && st.state==='stopped' && JSON.stringify(st.cs)===JSON.stringify(b2) && st.left===0 && !st.box,
    '🗑 (tapped twice): the 2 smoothed videos it had picked are gone (from the engine too), each clip is back to what it had and the bar goes (' + JSON.stringify({made, picked, b2, st}) + ')');
  // 3. another reel open: the run still goes on
  await page.evaluate(() => { REEL.S().pipe = {sm:true, up:false, seam:false, exp:false, k4:false}; REEL.pipeStart(); });
  await page.waitForFunction(() => { const P = REEL.R().pipe; return P && P.sm && P.sm.filter(x => x.id).length===2; }, null, {timeout:20000}).catch(() => {});
  const A = await page.evaluate(() => REEL.R().id);
  await page.evaluate(() => { const S = REEL.S(); S.reels.push({id:'rB', name:'Other reel', clips:[], cur:0, t:Date.now()}); S.open = 'rB'; REEL.refresh(); });
  for(let k = 0; k < 10; k++){ await finish(); if(await page.evaluate(a => REEL.S().reels.find(x => x.id===a).pipe.state!=='run', A)) break; await page.waitForTimeout(1500); }
  await page.waitForFunction(a => { const r = REEL.S().reels.find(x => x.id===a); return r.pipe.state!=='run'; }, A, {timeout:20000}).catch(() => {});
  const bg = await page.evaluate(a => { const r = REEL.S().reels.find(x => x.id===a); return {open:REEL.R().id, P:Object.assign({}, r.pipe, {base:0}), st:r.clips.map(c => c.takes.map(id => REEL.info(id).state)), state:r.pipe.state, arch:r.clips.map(c => (c.arch || []).length), box:document.querySelector('#runBox').innerHTML}; }, A);
  ok(bg.open==='rB' && bg.state==='done' && !bg.box, '▶ a run finishes while another reel is open, and its bar stays on its own reel (' + JSON.stringify(bg) + ')');
  // 4. ↻ a step that goes wrong is tried again (Jordan 2026-12-01: "do the usual retry so it doesn't get to the last stage and fail and then
  // delete all the progress"): the export fails twice, the third try works, and the run finishes with the clips' smoothed versions kept
  await page.evaluate(a => { REEL.S().open = a; REEL.refresh(); }, A); EXPFAIL = 2;
  await page.evaluate(() => { REEL.S().pipe = {sm:true, up:false, seam:false, exp:true, k4:false}; REEL.pipeStart(); });
  const seen = new Set();
  for(let k = 0; k < 40; k++){ await finish(); const q = await page.evaluate(() => { const P = REEL.R().pipe; P.wait = 0; return {st:P.state, sub:P.sub || '', i:P.i}; }); if(/trying this step again/.test(q.sub)) seen.add(q.sub.slice(0, 40)); if(q.st!=='run') break; await page.evaluate(() => REEL.pipeTick()); await page.waitForTimeout(700); }
  const rt = await page.evaluate(() => { const P = REEL.R().pipe; return {state:P.state, tries:P.tries, exp:REEL.R().exp && REEL.R().exp.state, fin:!!P.final && (REEL.R().finals || []).some(f => f.id===P.final)}; });
  ok(rt.state==='done' && rt.exp==='done' && rt.tries && rt.tries[1]===2 && rt.fin && seen.size >= 1, '↻ the export failed twice and was tried again; the third try worked and the 🏁 finished video was kept (' + JSON.stringify({rt, seen:[...seen]}) + ')');
  // 5. …and a third failure of the same step stops the run and deletes what it made
  EXPFAIL = 9; const b5 = await page.evaluate(() => REEL.clips().map(c => c.pick));
  await page.evaluate(() => { REEL.S().pipe = {sm:true, up:false, seam:false, exp:true, k4:false}; REEL.pipeStart(); });
  for(let k = 0; k < 40; k++){ await finish(); const st = await page.evaluate(() => { const P = REEL.R().pipe; P.wait = 0; return P.state; }); if(st!=='run') break; await page.evaluate(() => REEL.pipeTick()); await page.waitForTimeout(700); }
  await page.waitForTimeout(1200);
  const f5 = await page.evaluate(() => ({state:REEL.R().pipe.state, err:REEL.R().pipe.err, tries:REEL.R().pipe.tries, picks:REEL.clips().map(c => c.pick), txt:document.querySelector('#runBox').textContent}));
  ok(f5.state==='paused' && f5.err && f5.tries[1]===3 && /stopped/.test(f5.txt), '↻ three failures of the same step: the run stops (paused, with why) and keeps its pieces (' + JSON.stringify(f5) + ')');
  EXPFAIL = 0; await page.evaluate(() => { REEL.R().exp = null; }); await page.click('#runGo'); await page.waitForTimeout(300);
  for(let k = 0; k < 40; k++){ await finish(); const st = await page.evaluate(() => { const P = REEL.R().pipe; P.wait = 0; return P.state; }); if(st!=='run') break; await page.evaluate(() => REEL.pipeTick()); await page.waitForTimeout(700); }
  const g5 = await page.evaluate(() => ({state:REEL.R().pipe.state, exp:REEL.R().exp && REEL.R().exp.state}));
  ok(g5.state==='done' && g5.exp==='done', '▶ carries on: the export is sent again and the run finishes (' + JSON.stringify(g5) + ')');
  await br.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
