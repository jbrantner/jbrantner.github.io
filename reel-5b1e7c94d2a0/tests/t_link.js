// 🔗 Reel link / unlink (Jordan 2026-11-29): a clip linked to the clip before redoes as a carry-on, unlinked it's free. Fake PCs.
// Run: CLIP=<a ~5 s video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_link.js   (from the repo root)
const { chromium } = require('playwright');
const path = require('path'), http = require('http'), fs = require('fs');
const R = 'http://render.test', CLIP = process.env.CLIP;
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
const OTHER = ['ColorMatch','ImageBlend','ConditioningSetTimestepRange','ConditioningCombine','MiniMaxH3ReferenceToVideo','NAGGuiderMiniMaxH3','CLIPTextEncode','MiniMaxH3MotionContextTrim','MiniMaxH3MotionContextSaveLatent','MiniMaxH3MotionContextLoadLatent','MiniMaxH3AddGuide','MMH3FitReferences','RenderDeckH3Join',
  'LoadImage','LoadVideo','BasicGuider','BasicScheduler','KSamplerSelect','RandomNoise','SamplerCustomAdvanced','VAEDecodeTiled','VAEDecodeAudio','CreateVideo','SaveVideo','ConcatenateVideo','GetVideoComponents','ImageScale',
  'BboxDetectorSEGS','UltralyticsDetectorProvider','SplitSigmas','DisableNoise','SegsToCombinedMask','MaskToImage','PreviewImage','Video Slice','ImageFromBatch','TrimAudioDuration','VAEEncode','LTXVSeparateAVLatent','LTXVConcatAVLatent','ManualSigmas'];
const nodes = (g, t) => Object.values(g).filter(n => n.class_type===t);
(async () => {
  const root = path.join(__dirname, '..', '..'); const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream'}); r.end(b); }); }).listen(8061);
  const br = await chromium.launch(), ctx = await br.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2}), page = await ctx.newPage();
  page.on('pageerror', e => { console.log('PAGE ERROR', e.message); fails++; });
  const sent = [], faces = [];
  const MASK = (() => { const zlib = require('zlib'), W = 64, rows = []; for(let y = 0; y < W; y++){ const r = Buffer.alloc(W + 1); for(let x = 0; x < W; x++) r[x + 1] = (x >= 20 && x <= 35 && y >= 4 && y <= 19) ? 255 : 0; rows.push(r); }
    const crc = b => { let c, t = []; for(let n = 0; n < 256; n++){ c = n; for(let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } c = 0xffffffff; for(const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const ch = (ty, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
    const h = Buffer.alloc(13); h.writeUInt32BE(W, 0); h.writeUInt32BE(W, 4); h[8] = 8; h[9] = 0;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', h), ch('IDAT', zlib.deflateSync(Buffer.concat(rows))), ch('IEND', Buffer.alloc(0))]); })();
  const exps = [];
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
    if(p==='/renderdeck/h3export'){ if(rt.request().method()==='POST'){ exps.push(Object.assign(JSON.parse(rt.request().postData()), {_host:u.origin})); return J({id:'ex1', state:'working'}); } return J({id:'ex1', state:'done', done:10, total:10, file:{filename:'reel_ex1.mp4', subfolder:'H3Film/reel', type:'output'}}); }
    if(p==='/view') return rt.fulfill({status:200, contentType:'video/webm', headers:{'Access-Control-Allow-Origin':'*'}, body:fs.readFileSync(CLIP)});
    if(p==='/upload/image') return J({name:'up_' + Date.now() + '.png', subfolder:'h3deck', type:'input'});
    if(p==='/prompt'){ const pid = 'p' + (sent.length + 1); sent.push({pid, g:JSON.parse(rt.request().postData()).prompt}); return J({prompt_id:pid}); }
    if(p.startsWith('/history')) return J({});
    return rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}); };
  await page.route(R + '/**', fake); await page.route('http://main.test/**', fake);
  // H3 Deck's own save: a Library character and its picture, one take of its own, the PCs
  const PNG = fs.readFileSync(path.join(root, 'reel-5b1e7c94d2a0', 'icon-violet-180.png')).toString('base64');
  const DECK = {pcs:[{name:'Render', url:R, on:true, speed:1}], f:{model:'', aspect:'16:9', mp:0.41, turbo:true, qtext:'Soft film grain and gentle handheld sway.', negOn:true, neg:'blurry hands', h3Style:'A quiet indie film.'}, takes:[{id:'tDeck', t:1, state:'done', prompt:'H3 Deck take', pieces:[], imgs:[], vids:[], auds:[], follow:[]}],
    lib:[{id:'Lmia', kind:'char', name:'Mia', stand:'woman', desc:'red hair', pics:['mPic'], keep:'exact', what:''}, {id:'Lpip', kind:'char', name:'Pip', stand:'cat girl', desc:'an anthro cat with orange fur', pics:['mPic'], keep:'exact', what:'', art:'3d'}, {id:'Lfrk', kind:'attr', name:'Freckles', stand:'', desc:'light freckles', pics:[], keep:'exact', what:''}, {id:'Lglow', kind:'lora', name:'Glow', stand:'', desc:'', pics:[], keep:'exact', what:'soft glow light', loras:[{name:'glow.safetensors', str:0.8}]}], media:{mPic:{id:'mPic', kind:'img', name:'mia.png', type:'image/png', w:180, h:180, thumb:'data:image/png;base64,' + PNG}, mOld:{id:'mOld', kind:'img', name:'old.png', type:'image/png'}}, up:{['mPic|' + R]:'h3deck/h3deck_mPic.png'}};
  await page.addInitScript(([deck, r]) => { if(!sessionStorage.getItem('init')){ localStorage.clear(); localStorage.setItem('reel_split', '1'); localStorage.setItem('h3deck', JSON.stringify(deck)); sessionStorage.setItem('init', '1'); } window.H3_PCS = [{name:'Render', url:r, on:true, speed:1}]; }, [DECK, R]);
  // the picture in IndexedDB (shared by both apps)
  await page.goto('http://127.0.0.1:8061/reel-5b1e7c94d2a0/');
  await page.waitForFunction(() => window.REEL && REEL.E() && REEL.E().ready(), null, {timeout:30000});
  await page.waitForTimeout(800);
  const eng = page.frames().find(f => /engine=1/.test(f.url()));
  const finish = async () => { await eng.evaluate(() => { H3.S.takes.forEach(t => { if(t.state!=='working') return; t.state = 'done'; t.pieces.forEach(p => { p.state = 'done'; p.file = {filename:t.name + '_p.webm', subfolder:'Output_Render/' + t.dir, type:'output'}; }); t.final = {filename:t.name + '.webm', subfolder:'Output_Render/' + t.dir, type:'output'}; }); H3.saveNow(); });
    await page.evaluate(() => REEL.refresh()); await page.waitForTimeout(1500); };
  const graphs = () => sent.filter(x => x.g);
  await page.evaluate(() => { REEL.R().cast = ['Lmia']; });
  await page.evaluate(async () => { const E = REEL.E(), r = await E.make({words:'Mia pours a coffee in the kitchen', who:['Lmia'], secs:4, n:1}); const c = REEL.addClip(0, {kind:'new', words:'Mia pours a coffee in the kitchen', who:['Lmia']}); REEL.addTakes(c, r.ids, {}, c.words); });
  await finish();
  // clip 2: ➕ Next from clip 1
  await page.evaluate(async () => { const E = REEL.E(), c0 = REEL.clips()[0], r = await E.carry({take:c0.pick, at:REEL.info(c0.pick).secs, words:'Mia sips the coffee', who:['Lmia'], secs:4, n:1}); const c = REEL.addClip(1, {kind:'next', words:'Mia sips the coffee', who:['Lmia']}); REEL.addTakes(c, r.ids, {after:c0.pick}, c.words); });
  await finish();
  await page.evaluate(() => REEL.go(1)); await page.waitForTimeout(600);
  const row = async () => page.evaluate(() => ({b:(j => !j ? '' : j.classList.contains('on') ? '🔗 Linked to clip 1' : 'Not linked to clip 1')(document.querySelector('#joins .jn[data-j="1"]')), n:(document.querySelector('#wheel .wi[data-i="1"] .n') || {}).textContent || ''}));
  let r1 = await row(); ok(/🔗 Linked to clip 1/.test(r1.b) && !/⛓/.test(r1.n), 'clip 2 (➕ Next) starts linked (' + JSON.stringify(r1) + ')');
  ok(/Carries on/.test(await page.evaluate(() => REEL.redoPlan(1).how)), 'linked: ↻ Redo carries on from clip 1');
  await page.click('#joins .jn[data-j="1"]'); await page.waitForTimeout(400);
  r1 = await row(); ok(/Not linked to clip 1/.test(r1.b) && !/⛓/.test(r1.n) && await page.evaluate(() => REEL.clips()[1].link===false), 'tap: clip 2 is unlinked, the join shows a circle (' + JSON.stringify(r1) + ')');
  ok(/Unlinked/.test(await page.evaluate(() => REEL.redoPlan(1).how)), 'unlinked: ↻ Redo is made fresh');
  await page.evaluate(() => REEL.go(1)); await page.waitForTimeout(400);
  // ↻ Redo unlinked: no motion context, no first frame from clip 1
  let n0 = graphs().length; await page.click('#redoBtn'); await page.waitForTimeout(400);
  ok(await page.evaluate(() => document.querySelector('#rdLink .on').dataset.k==='0'), 'the Redo sheet shows ⛓️‍💥 Unlinked');
  if(process.env.SHOT) await page.screenshot({path:process.env.SHOT});
  // (Jordan 2026-11-30: the lines stayed on top of the Redo sheet) a join under an open sheet is covered by the sheet
  ok(await page.evaluate(() => { const j = [...document.querySelectorAll('#joins .jn')].find(e => +getComputedStyle(e).opacity > 0); if(!j) return 'none'; const r = j.getBoundingClientRect(), h = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !j.contains(h); }) === true, 'an open sheet covers the link lines between clips');
  if(process.env.SHOT2) await page.screenshot({path:process.env.SHOT2});
  await page.click('#rdGo'); await page.waitForTimeout(3500);
  let g = graphs().slice(n0); ok(g.length >= 1 && g.every(x => !nodes(x.g, 'MiniMaxH3MotionContext').length && !nodes(x.g, 'MiniMaxH3AddGuide').filter(n => n.inputs.image).length), 'unlinked Redo: no motion context or first frame from clip 1 (' + g.length + ')');
  await finish();
  // link it again from the Redo sheet
  await page.click('#redoBtn'); await page.waitForTimeout(400); await page.fill('#rdW', 'Mia smiles over the cup');
  await page.click('#rdLink [data-k="1"]'); await page.waitForTimeout(400);
  ok(await page.evaluate(() => REEL.clips()[1].link===true && document.querySelector('#rdLink .on').dataset.k==='1' && /Carries on/.test(document.querySelector('#rdHow').textContent) && document.querySelector('#rdW').value==='Mia smiles over the cup'), 'the sheet relinks it and keeps the typed words');
  n0 = graphs().length; await page.click('#rdGo'); await page.waitForTimeout(3500);
  g = graphs().slice(n0); ok(g.length >= 1 && g.every(x => nodes(x.g, 'MiniMaxH3MotionContext').length), 'linked Redo carries on from clip 1 (motion context) (' + g.length + ')');
  // a ✍ new shot can be linked
  await page.evaluate(() => { REEL.clips()[1].kind = 'new'; REEL.clips()[1].link = undefined; REEL.refresh(); });
  ok(/Not linked/.test((await row()).b), 'a ✍ new shot starts unlinked');
  await page.click('#joins .jn[data-j="1"]'); await page.waitForTimeout(300);
  ok(/Carries on/.test(await page.evaluate(() => REEL.redoPlan(1).how)), 'linking a ✍ new shot makes Redo carry on');
  // 🧵 each seam's words are only the two clips around it, timed where they sit in the joined video (Jordan 2026-11-29: the Pilgrim blend
  // dropped a second of the outside scene into the kitchen)
  const sw = await eng.evaluate(() => [seamWords([{in:0, out:5, prompt:'[0s-2s] In the kitchen she stirs.\n[2s-] She tastes it.'}, {in:1, out:6, prompt:'[0s-1s] The scene keeps carrying on.\n[1s-] She sets the spoon down.'}, {in:0, out:5, prompt:'[0s-] She walks outside into the field.'}], 0), seamWords([{in:0, out:5, prompt:'a'}, {in:0, out:5, prompt:'b'}, {in:0, out:5, prompt:'[0s-] She walks outside.'}], 1)]);
  ok(!/outside/.test(sw[0]) && /\[5s-10s\] She sets the spoon down/.test(sw[0]) && /\[2s-5s\] She tastes it/.test(sw[0]) && !/\[0s-1s\] The scene/.test(sw[0]), 'seam 1 gets clips 1 and 2 only, retimed (' + JSON.stringify(sw[0]) + ')');
  ok(/\[10s-15s\] She walks outside/.test(sw[1]) && /^b/.test(sw[1]), 'seam 2 gets clips 2 and 3 (' + JSON.stringify(sw[1]) + ')');
  // 🔑 Keep every 4th frame: the seam job pins more frames inside the repainted stretch than Repaint it all
  const gd = async keys => { const n0 = graphs().length; await page.evaluate(async k => { const cs = REEL.clips(); await REEL.E().seam({parts:cs.slice(0, 2).map(c => ({take:c.pick, a:0, b:REEL.info(c.pick).secs})), half:8, keys:k}); }, keys); await page.waitForTimeout(2500);
    const g = graphs().slice(n0); return g.length ? nodes(g[0].g, 'MiniMaxH3AddGuide').filter(n => n.inputs.image).length : -1; };
  const gOff = await gd(false), gOn = await gd(true);
  ok(gOff > 0 && gOn >= gOff + 2, '🔑 keys pin every 4th frame inside the blend (' + gOff + ' → ' + gOn + ' guides)');
  // 🎯 graded keyframes: one window around the seam, kept frames 16 apart at the join, then 8, then 4
  { const n0 = graphs().length; await page.evaluate(async () => { const cs = REEL.clips(); await REEL.E().seam({parts:cs.slice(0, 2).map(c => ({take:c.pick, a:0, b:REEL.info(c.pick).secs})), half:8, grade:true}); }); await page.waitForTimeout(2500);
    const G = graphs().slice(n0)[0], fi = G ? nodes(G.g, 'MiniMaxH3AddGuide').filter(n => n.inputs.image).map(n => n.inputs.frame_idx).sort((a, b) => a - b) : [], gaps = fi.slice(1).map((x, i) => x - fi[i]);
    ok(G && nodes(G.g, 'SamplerCustomAdvanced').length===1 && gaps.includes(16) && gaps.filter(x => x===8).length >= 2 && gaps.filter(x => x===4).length >= 6 && Math.max(...gaps)===16 && fi[fi.length - 1] - fi[0] >= 100, '🎯 one ~5 s window: kept frames 16 apart at the join, then 8, then 4 (' + JSON.stringify(gaps) + ')'); 
    const cm = G ? nodes(G.g, 'ColorMatch').map(n => n.inputs.strength) : [], bl = G ? nodes(G.g, 'ImageBlend').map(n => n.inputs.blend_factor) : [];
    ok(cm.length >= 10 && cm.includes(1) === false && Math.max(...cm) > 0.8 && bl.length >= 4 && Math.min(...bl) < 0.3 && Math.max(...bl) < 1, '🎯 window edges: colour eased to the untouched frames and cross-faded in (' + JSON.stringify({cm, bl}) + ')'); }
  // a start carried over past the option's end (Jordan 2026-11-29: 3 blends failed on it) is dropped before it goes to the PC
  { const r = await page.evaluate(() => { const c = REEL.clips()[1], d = REEL.info(c.pick).secs, o = [c.in, c.out]; c.in = d - 0.001; c.out = null; const a = REEL.inOf(c), now = c.in; c.in = 0.5; const b = REEL.inOf(c); c.in = o[0]; c.out = o[1]; return {d, a, now, b}; });
    ok(r.a===0 && r.now===0 && r.b===0.5, 'a start at the option\'s end is reset to 0, a real trim stays (' + JSON.stringify(r) + ')'); }
  // 🎯 soft: same window, no inner keyframes, starts from the real frames at partial strength
  { const n0 = graphs().length; await page.evaluate(async () => { const cs = REEL.clips(); await REEL.E().seam({parts:cs.slice(0, 2).map(c => ({take:c.pick, a:0, b:REEL.info(c.pick).secs})), half:8, grade:true, soft:true}); }); await page.waitForTimeout(2500);
    const G = graphs().slice(n0)[0], fi = G ? nodes(G.g, 'MiniMaxH3AddGuide').filter(n => n.inputs.image).map(n => n.inputs.frame_idx).sort((a, b) => a - b) : [], gaps = fi.slice(1).map((x, i) => x - fi[i]);
    const sc = G ? nodes(G.g, 'BasicScheduler').concat(nodes(G.g, 'SplitSigmasDenoise')).map(n => n.inputs.denoise) : [], ve = G ? nodes(G.g, 'VAEEncode').length : 0;
    ok(G && Math.max(0, ...gaps) > 40 && ve >= 1 && nodes(G.g, 'ColorMatch').length >= 10 && JSON.stringify(G.g).includes('0.55'), '🎯 soft: no keyframes inside the window, starts from the real frames at 0.55 (' + JSON.stringify({gaps, ve, sc}) + ')'); }
  // 🧵 whole-reel blend in 🎯 graded (overnight test, Jordan 2026-11-29): one seam per job (2 clips), round 2 for the joins between; a failed job is
  // sent once more, and a join that fails twice is skipped while the rest carry on
  { const x = await page.evaluate(async () => { const r = REEL.R(), snap = JSON.stringify(r.clips), E = REEL.E(), oi = E.info, os = E.seam, st = {}, sent = []; let k = 0;
      while(r.clips.length < 5){ const c = JSON.parse(JSON.stringify(r.clips[r.clips.length - 1])); c.id = 'cl' + r.clips.length; c.kind = 'next'; r.clips.push(c); } r.clips.forEach((c, i) => { if(i) c.link = true; }); const T = () => new Promise(q => setTimeout(q, 300)); E.seam = async o => { const id = 'sj' + (++k); sent.push({id, n:o.parts.length, grade:!!o.grade && !o.soft}); st[id] = 'working'; return {id}; };
      E.info = q => st[q] ? {state:st[q], secs:12} : oi(q); REEL.S().seamMode = 'soft'; r.seam = null; REEL.refresh();
      const ss = [], oss = E.setStyle, up0 = REEL.S().upSl; E.setStyle = a => ss.push(a ? a.map(l => l.name) : null); REEL.S().upSl = [{name:'glow.safetensors', str:0.8}];
      const nc = r.clips.length, gs = REEL.seamGroups().map(g => g.length); REEL.seamStart(); await T(); await REEL.seamTick();
      const A = sent.slice(), f1 = A[0].id; st[f1] = 'failed'; A.slice(1).forEach(j => st[j.id] = 'done'); REEL.refresh(); await T(); await REEL.seamTick();
      const re = sent.slice(A.length); re.forEach(j => st[j.id] = 'failed'); REEL.refresh(); await T(); await REEL.seamTick();
      const B = sent.slice(A.length + re.length); B.forEach(j => st[j.id] = 'done'); REEL.refresh(); await T(); await REEL.seamTick();
      const z = JSON.parse(JSON.stringify(r.seam)), txt = REEL.seamText ? REEL.seamText() : '';
      E.setStyle = oss; REEL.S().upSl = up0; E.info = oi; E.seam = os; r.clips = JSON.parse(snap); r.seam = null; REEL.S().seamMode = 'grade'; REEL.refresh(); return {ss, nc, gs, A:A.map(j => j.n), re:re.length, B:B.map(j => j.n), grade:sent.every(j => j.grade), state:z.state, skip:z.skip, n:z.n}; });
    ok(x.nc >= 3 && x.A.every(n => n===2) && x.B.every(n => n===2) && x.A.length + x.B.length===x.nc - 1 && x.grade && x.ss.some(a => a && a.includes('glow.safetensors')) && x.ss[x.ss.length - 1]===null, '🎯 whole reel: soft, one seam per job, two rounds, with the Final pass style LoRA (' + JSON.stringify(x) + ')');
    ok(x.re===1 && x.state==='done' && x.skip===1, 'a seam that fails twice is skipped, the rest finish (' + JSON.stringify(x) + ')'); }
  // ✋ (Jordan 2026-11-29: "if I cancel a job it doesn't retry") a seam job she cancelled herself is not sent again: that join is skipped, the rest go on
  { const x = await page.evaluate(async () => { const r = REEL.R(), snap = JSON.stringify(r.clips), E = REEL.E(), oi = E.info, os = E.seam, st = {}, sent = []; let k = 0;
      while(r.clips.length < 5){ const c = JSON.parse(JSON.stringify(r.clips[r.clips.length - 1])); c.id = 'cl' + r.clips.length; c.kind = 'next'; r.clips.push(c); } r.clips.forEach((c, i) => { if(i) c.link = true; }); const T = () => new Promise(q => setTimeout(q, 300)); E.seam = async o => { const id = 'sj' + (++k); sent.push({id, n:o.parts.length, grade:!!o.grade && !!o.soft}); st[id] = 'working'; return {id}; };
      E.info = q => st[q] ? {state:st[q], secs:12, cut:st[q]==='failed' && q==='sj1'} : oi(q); REEL.S().seamMode = 'soft'; r.seam = null; REEL.refresh();
      const ss = [], oss = E.setStyle, up0 = REEL.S().upSl; E.setStyle = a => ss.push(a ? a.map(l => l.name) : null); REEL.S().upSl = [{name:'glow.safetensors', str:0.8}];
      const nc = r.clips.length, gs = REEL.seamGroups().map(g => g.length); REEL.seamStart(); await T(); await REEL.seamTick();
      const A = sent.slice(), f1 = A[0].id; st[f1] = 'failed'; A.slice(1).forEach(j => st[j.id] = 'done'); REEL.refresh(); await T(); await REEL.seamTick();
      const re = [];
      const B = sent.slice(A.length + re.length); B.forEach(j => st[j.id] = 'done'); REEL.refresh(); await T(); await REEL.seamTick();
      const z = JSON.parse(JSON.stringify(r.seam)), txt = REEL.seamText ? REEL.seamText() : '';
      E.setStyle = oss; REEL.S().upSl = up0; E.info = oi; E.seam = os; r.clips = JSON.parse(snap); r.seam = null; REEL.S().seamMode = 'grade'; REEL.refresh(); return {ss, nc, gs, A:A.map(j => j.n), re:re.length, B:B.map(j => j.n), grade:sent.every(j => j.grade), state:z.state, skip:z.skip, n:z.n}; });
    ok(x.re===0 && x.state==='done' && x.skip===1, '✋ a cancelled seam job is not sent again, its join is skipped (' + JSON.stringify(x) + ')'); }
  // 🖥 (2026-11-29, Jordan: "both Main and Render … divide and conquer") a seam job never goes to a PC switched off in ⚙; with both on, the
  // least busy one that already sees the clips' videos takes it
  { const pc = async (mainOn, busyR) => { await eng.evaluate(([on, b]) => { if(!S.pcs.some(p => p.url==='http://main.test')) S.pcs.push({name:'Main', url:'http://main.test', on:true, speed:1});
        S.pcs.find(p => p.url==='http://main.test').on = on; Object.assign(pcOf('http://main.test'), pcOf(S.pcs[0].url), {queue:{queue_running:[], queue_pending:[]}});
        window._bs = window._bs || busySecs; busySecs = u => u===S.pcs[0].url ? b : 0; }, [mainOn, busyR]);
      const id = await page.evaluate(async () => { const cs = REEL.clips(), x = await REEL.E().seam({parts:cs.slice(0, 2).map(c => ({take:c.pick, a:0, b:REEL.info(c.pick).secs})), half:8, grade:true}); return x.id; });
      return eng.evaluate(id => { const t = deckTake(id), u = t && t.pc; S.takes = S.takes.filter(x => x.id!==id); return u; }, id); };
    ok(await pc(false, 9999)==='http://render.test', 'a seam job stays off Main while Main is switched off, even with Render busy');
    // 🏭 (2026-11-30) with Split the work on (the default), a seam is final-pass work: it waits for Render (Main takes it from Render's line if it's idle)
    ok(await pc(true, 9999)==='http://render.test', '🏭 with Main on and Render busy, the seam still goes to Render (the finishing PC)');
    await eng.evaluate(() => { S.roles = false; S.lanes = false; /* (🤝 Teamwork off too) */ });
    ok(await pc(true, 9999)==='http://main.test', 'with Split the work off, Main on and Render busy, Main takes the seam job');
    await eng.evaluate(() => { S.roles = true; });
    ok(await pc(true, 0)==='http://render.test', 'with both free, the clip\'s own PC keeps it');
    await eng.evaluate(() => { busySecs = window._bs; S.pcs = S.pcs.filter(p => p.url!=='http://main.test'); }); }
  // ⇿ Insert that doesn't connect to the clip after (Jordan 2026-11-29): carries on from this clip, own clip, the clip after unlinked
  { await page.evaluate(() => REEL.go(0)); await page.waitForTimeout(400);
    const b = await page.evaluate(() => { const E = REEL.E(), cs = REEL.clips(); window.__ins = {fill:0, carry:0, of:E.fill, oc:E.carry}; E.fill = async o => { __ins.fill++; return __ins.of(o); }; E.carry = async o => { __ins.carry++; __ins.take = o.take; return __ins.oc(o); }; return {n:cs.length, c0:cs[0].pick, n1:cs[1].id, l1:cs[1].link}; });
    await page.click('#nextBtn'); await page.waitForTimeout(300);
    const seg = await page.evaluate(() => !!document.querySelector('#nxCon') && document.querySelector('#nxCon .on').dataset.c==='1');
    await page.fill('#nxW', 'She stops at the window.'); await page.click('#nxCon [data-c="0"]'); const note = await page.evaluate(() => document.querySelector('#nxNote').textContent);
    const len5 = await page.evaluate(() => +document.querySelector('#nxL').value); await page.click('#nxCon [data-c="1"]'); const len2 = await page.evaluate(() => +document.querySelector('#nxL').value); await page.click('#nxCon [data-c="0"]');
    ok(len5===5 && len2===2, "⛓️‍💥 Doesn't connect starts at 5 s like ➕ Next, 🔗 back to the in-between 2 s (" + len5 + ', ' + len2 + ')');
    await page.click('#nxGo'); await page.waitForTimeout(2500);
    const x = await page.evaluate(b => { const E = REEL.E(), cs = REEL.clips(), I = window.__ins; E.fill = I.of; E.carry = I.oc; const N = cs.find(c => c.id===b.n1);
      return {n:cs.length, fill:I.fill, carry:I.carry, fromC0:I.take===b.c0, kind:cs[1].kind, newClip:cs[1].id!==b.n1, nextAt:cs.indexOf(N), nextLink:N.link}; }, b);
    ok(seg, '⇿ Insert starts on 🔗 Lands on the next clip');
    ok(x.n===b.n + 1 && x.carry===1 && x.fill===0 && x.fromC0 && x.kind==='next' && x.newClip && x.nextAt===2 && x.nextLink===false && /doesn't try to reach/.test(note), "⛓️‍💥 Doesn't connect: carries on from clip 1, own clip, the clip after unlinked (" + JSON.stringify(x) + ')');
    await page.evaluate(b => { const r = REEL.R(), i = r.clips.findIndex(c => c.id===b.n1); r.clips.splice(1, 1); r.clips[i - 1].link = b.l1; REEL.refresh(); }, b); await page.waitForTimeout(300); }
  // ⇿ Insert that 🔗 lands on the clip after (Jordan 2026-11-30: "it just redos clip 4"): even with short clips it goes in as its OWN clip
  // between the two (old clip 2 becomes clip 3), never as a longer option of one of them
  { await page.evaluate(() => REEL.go(0)); await page.waitForTimeout(400);
    const b = await page.evaluate(() => { const E = REEL.E(), cs = REEL.clips(); window.__ins = {fill:0, carry:0, of:E.fill, oc:E.carry}; E.fill = async o => { __ins.fill++; __ins.o = {a:o.takeA, b:o.takeB, join:o.join || null}; return __ins.of(o); }; E.carry = async o => { __ins.carry++; return __ins.oc(o); };
      const o0 = [cs[0].out, cs[1].out]; cs[0].out = 3; cs[1].out = 3; REEL.refresh();
      return {o0, n:cs.length, c0:cs[0].pick, c1:cs[1].pick, n0:cs[0].id, n1:cs[1].id, t0:cs[0].takes.length, t1:cs[1].takes.length, short:Math.min(REEL.info(cs[0].pick).secs, REEL.info(cs[1].pick).secs)}; });
    await page.click('#nextBtn'); await page.waitForTimeout(300); await page.fill('#nxW', 'She sets the cup down.');
    await page.click('#nxGo'); await page.waitForTimeout(2500);
    const x = await page.evaluate(b => { const E = REEL.E(), cs = REEL.clips(), I = window.__ins; E.fill = I.of; E.carry = I.oc; const A = cs.find(c => c.id===b.n0), N = cs.find(c => c.id===b.n1);
      return {n:cs.length, fill:I.fill, carry:I.carry, o:I.o, kind:cs[1].kind, mid:cs[1].id, aAt:cs.indexOf(A), nAt:cs.indexOf(N), tA:A.takes.length, tN:N.takes.length, cur:REEL.R().cur, meta:cs[1].meta[cs[1].takes[0]]}; }, b);
    ok(x.n===b.n + 1 && x.fill===1 && x.carry===0 && x.o.a===b.c0 && x.o.b===b.c1 && !x.o.join && x.kind==='insert' && x.aAt===0 && x.nAt===2 && x.tA===b.t0 && x.tN===b.t1 && x.cur===1 && x.meta.after===b.c0 && x.meta.before===b.c1,
      '🔗 Lands on: the insert is its own clip 2, old clip 2 becomes clip 3, neither neighbour gets a new option (' + JSON.stringify({b, x}) + ')');
    await page.evaluate(b => { const r = REEL.R(); r.clips.splice(1, 1); r.clips[0].out = b.o0[0]; r.clips[1].out = b.o0[1]; r.cur = 0; REEL.refresh(); }, b); await page.waitForTimeout(300); }
  // a clip whose option failed: the joins next to it are left, the rest still blend (one 🎬 run overnight)
  { const x = await page.evaluate(async () => { const r = REEL.R(), snap = JSON.stringify(r.clips), E = REEL.E(), oi = E.info, os = E.seam, st = {badpick:'failed'}, sent = []; let k = 0; const T = () => new Promise(q => setTimeout(q, 300));
      while(r.clips.length < 5){ const c = JSON.parse(JSON.stringify(r.clips[r.clips.length - 1])); c.id = 'cl' + r.clips.length; c.kind = 'next'; r.clips.push(c); } r.clips.forEach((c, i) => { if(i) c.link = true; });
      r.clips[2].pick = 'badpick'; r.clips[2].takes = ['badpick'];
      E.seam = async o => { const id = 'sb' + (++k); sent.push(o.parts.length); st[id] = 'working'; return {id}; }; E.info = q => st[q] ? {state:st[q], secs:12} : oi(q); REEL.S().seamMode = 'soft'; r.seam = null; REEL.refresh();
      REEL.seamStart(); await T(); await REEL.seamTick(); const z = JSON.parse(JSON.stringify(r.seam));
      E.info = oi; E.seam = os; r.clips = JSON.parse(snap); r.seam = null; REEL.S().seamMode = 'grade'; REEL.refresh(); return {sent, state:z.state, bad:z.bad}; });
    ok(x.sent.length===2 && x.sent.every(n => n===2) && x.state==='A' && x.bad===1, 'a clip with a failed option: its joins are left, the others still blend (' + JSON.stringify(x) + ')'); }
  // 🔑 Both clips from keyframes (Jordan 2026-11-29): 2 versions, each one job that redoes the joined clips window by window
  await page.evaluate(() => REEL.go(0)); await page.waitForTimeout(400);
  const t0 = await page.evaluate(() => REEL.clips().map(c => c.takes.length));
  await page.click('#pairOne'); await page.waitForTimeout(400); await page.click('#prWh [data-w="1"]'); await page.click('#prN [data-n="2"]');
  ok(await page.evaluate(() => document.querySelector('#prKeys .on').dataset.k==='grade'), 'the blend sheet starts on 🎯 Graded');
  ok(await page.evaluate(() => /Redo both clips/.test(document.querySelector('#prGo').textContent) && document.querySelector('#prKeysW').hidden), 'the sheet switches to 🔑 Both clips from keyframes');
  if(process.env.SHOT2) await page.screenshot({path:process.env.SHOT2});
  let w0 = graphs().length; await page.click('#prGo'); await page.waitForTimeout(5000);
  const wg = graphs().slice(w0).map(x => ({samp:nodes(x.g, 'SamplerCustomAdvanced').length, gd:nodes(x.g, 'MiniMaxH3AddGuide').filter(n => n.inputs.image).length, cat:nodes(x.g, 'ConcatenateVideo').length, pr:(nodes(x.g, 'MiniMaxH3ReferenceToVideo')[0] || {inputs:{}}).inputs.prompt || ''}));
  ok(wg.length===2 && wg.every(x => x.cat===1 && x.samp >= 2 && x.gd >= 20), '2 versions, each the joined clips redone in windows with keyframes (' + JSON.stringify(wg.map(x => ({samp:x.samp, gd:x.gd}))) + ')');
  const parts = graphs().slice(w0).map(x => nodes(x.g, 'SamplerCustomAdvanced').map(n => (n._meta || {}).stg + '@' + JSON.stringify((n._meta || {}).frac)));
  ok(parts.every(sa => sa.some(x => /part 1\/3/.test(x)) && sa.some(x => /part 3\/3/.test(x))), 'each window says which part it is, so its steps don\'t look stuck (' + JSON.stringify(parts[0]) + ')');
  ok(await eng.evaluate(() => H3.stepLine({stg:{5:'PIKA · part 2/3'}}, {pn:'5', v:2, max:4}, true))==='Part 2/3 · PIKA 2/4', 'the card line names the part');
  ok(wg.every(x => /pours a coffee/.test(x.pr) || /sips|smiles/.test(x.pr)), 'the windows get the clips\' own words (' + JSON.stringify((wg[0] || {}).pr).slice(0, 300) + ')');
  await finish(); await page.evaluate(() => REEL.pairTick()); await page.waitForTimeout(800);
  const t1 = await page.evaluate(() => REEL.clips().map(c => c.takes.length));
  ok(t1[0]===t0[0] + 2 && t1[1]===t0[1] + 2, 'both clips get each version as a new option (' + JSON.stringify([t0, t1]) + ')');
  await br.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
