// 🧬 Reel Restyle, keep the acting (Jordan 2026-11-29): the clip's skeleton + depth are read on a PC once, then fresh renders follow them through the MiniMax H3 Fun ControlNet. Fake PCs.
// Run: CLIP=<a ~5 s video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_restyle.js   (from the repo root)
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
  ModelPatchLoader:{input:{required:{name:[['minimax_h3_fun_controlnet_union_pruned_int8_convrot.safetensors']]}}},
  DWPreprocessor:{input:{required:{image:['IMAGE']}, optional:{detect_hand:[['enable', 'disable']], detect_body:[['enable', 'disable']], detect_face:[['enable', 'disable']], resolution:['INT', {default:512}], bbox_detector:[['yolox_l.onnx']], pose_estimator:[['dw-ll_ucoco_384_bs5.torchscript.pt']]}}},
  DepthAnythingV2Preprocessor:{input:{required:{image:['IMAGE']}, optional:{ckpt_name:[['depth_anything_v2_vitg.pth', 'depth_anything_v2_vitl.pth'], {default:'depth_anything_v2_vitl.pth'}], resolution:['INT', {default:512}]}}},
};
const OTHER = ['MiniMaxH3FunControlNetApply','RepeatImageBatch','ColorMatch','ConditioningSetTimestepRange','ConditioningCombine','MiniMaxH3ReferenceToVideo','NAGGuiderMiniMaxH3','CLIPTextEncode','MiniMaxH3MotionContextTrim','MiniMaxH3MotionContextSaveLatent','MiniMaxH3MotionContextLoadLatent','MiniMaxH3AddGuide','MMH3FitReferences','RenderDeckH3Join',
  'LoadImage','LoadVideo','BasicGuider','BasicScheduler','KSamplerSelect','RandomNoise','SamplerCustomAdvanced','VAEDecodeTiled','VAEDecodeAudio','CreateVideo','SaveVideo','ConcatenateVideo','GetVideoComponents','ImageScale',
  'BboxDetectorSEGS','UltralyticsDetectorProvider','SplitSigmas','DisableNoise','SegsToCombinedMask','MaskToImage','PreviewImage','Video Slice','ImageFromBatch','TrimAudioDuration','VAEEncode','LTXVSeparateAVLatent','LTXVConcatAVLatent','ManualSigmas'];
const nodes = (g, t) => Object.values(g).filter(n => n.class_type===t);
(async () => {
  const root = path.join(__dirname, '..', '..'); const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream'}); r.end(b); }); }).listen(8067);
  const br = await chromium.launch(), ctx = await br.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2}), page = await ctx.newPage();
  page.on('pageerror', e => { console.log('PAGE ERROR', e.message); fails++; });
  const sent = [], faces = [], guides = [];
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
    if(p==='/prompt' && /DWPreprocessor/.test(rt.request().postData() || '') && !/SamplerCustomAdvanced/.test(rt.request().postData() || '')){ const g = JSON.parse(rt.request().postData()).prompt; guides.push(g); return J({prompt_id:'guide' + guides.length}); }
    if(p.startsWith('/history/guide')){ const id = p.slice(9), g = guides[+id.slice(5) - 1], out = {}; Object.entries(g).filter(([, n]) => n.class_type==='SaveVideo').forEach(([k, n]) => { out[k] = {videos:[{filename:n.inputs.filename_prefix.split('/').pop() + '.mp4', subfolder:'H3Deck/guides', type:'output'}]}; }); return J({[id]:{status:{completed:true, status_str:'success'}, outputs:out}}); }
    if(p==='/prompt'){ const pid = 'p' + (sent.length + 1); sent.push({pid, g:JSON.parse(rt.request().postData()).prompt}); return J({prompt_id:pid}); }
    if(p.startsWith('/history')) return J({});
    return rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}); };
  await page.route(R + '/**', fake); await page.route('http://main.test/**', fake);
  // H3 Deck's own save: a Library character and its picture, one take of its own, the PCs
  const PNG = fs.readFileSync(path.join(root, 'reel-5b1e7c94d2a0', 'icon-violet-180.png')).toString('base64');
  const DECK = {pcs:[{name:'Render', url:R, on:true, speed:1}], f:{model:'', aspect:'16:9', mp:0.41, turbo:true, qtext:'Soft film grain and gentle handheld sway.', negOn:true, neg:'blurry hands', h3Style:'A quiet indie film.'}, takes:[{id:'tDeck', t:1, state:'done', prompt:'H3 Deck take', pieces:[], imgs:[], vids:[], auds:[], follow:[]}],
    lib:[{id:'Lmia', kind:'char', name:'Mia', stand:'woman', desc:'red hair', pics:['mPic'], keep:'exact', what:''}, {id:'Lpip', kind:'char', name:'Pip', stand:'cat girl', desc:'an anthro cat with orange fur', pics:['mPic'], keep:'exact', what:'', art:'3d'}, {id:'Lfrk', kind:'attr', name:'Freckles', stand:'', desc:'light freckles', pics:[], keep:'exact', what:''}, {id:'Lglow', kind:'lora', name:'Glow', stand:'', desc:'', pics:[], keep:'exact', what:'soft glow light', loras:[{name:'glow.safetensors', str:0.8}]}], media:{mPic:{id:'mPic', kind:'img', name:'mia.png', type:'image/png', w:180, h:180, thumb:'data:image/png;base64,' + PNG}, mOld:{id:'mOld', kind:'img', name:'old.png', type:'image/png'}}, up:{['mPic|' + R]:'h3deck/h3deck_mPic.png'}};
  await page.addInitScript(([deck, r]) => { if(!sessionStorage.getItem('init')){ localStorage.clear(); localStorage.setItem('h3deck', JSON.stringify(deck)); sessionStorage.setItem('init', '1'); } window.H3_PCS = [{name:'Render', url:r, on:true, speed:1}]; }, [DECK, R]);
  // the picture in IndexedDB (shared by both apps)
  await page.goto('http://127.0.0.1:8067/reel-5b1e7c94d2a0/');
  await page.waitForFunction(() => window.REEL && REEL.E() && REEL.E().ready(), null, {timeout:30000});
  await page.waitForTimeout(800);
  const eng = page.frames().find(f => /engine=1/.test(f.url()));
  const finish = async () => { await eng.evaluate(() => { H3.S.takes.forEach(t => { if(t.state!=='working') return; t.state = 'done'; t.pieces.forEach(p => { p.state = 'done'; p.file = {filename:t.name + '_p.webm', subfolder:'Output_Render/' + t.dir, type:'output'}; }); t.final = {filename:t.name + '.webm', subfolder:'Output_Render/' + t.dir, type:'output'}; }); H3.saveNow(); });
    await page.evaluate(() => REEL.refresh()); await page.waitForTimeout(1500); };
  const graphs = () => sent.filter(x => x.g);
  await page.evaluate(() => { REEL.R().cast = ['Lmia', 'Lpip']; });
  await page.evaluate(async () => { const E = REEL.E(), r = await E.make({words:'Mia dances in the kitchen', who:['Lmia'], secs:5, n:1}); const c = REEL.addClip(0, {kind:'new', words:'Mia dances in the kitchen', who:['Lmia']}); REEL.addTakes(c, r.ids, {}, c.words); });
  await finish();
  const src = await page.evaluate(() => REEL.clips()[0].pick);
  // ✂ Edit › 🧬 Restyle
  await page.evaluate(() => REEL.go(0)); await page.waitForTimeout(400);
  await page.click('#editBtn'); await page.waitForTimeout(400); await page.click('#edM [data-m="restyle"]'); await page.waitForTimeout(300);
  ok(await page.evaluate(() => !document.querySelector('#edRs').hidden && document.querySelector('#edT').hidden && !document.querySelector('#edLk').hidden && document.querySelector('#edRsF .on').dataset.v==='0.55'), 'the 🧬 Restyle tab shows, Balanced by default, look row on');
  await page.fill('#edRsW', 'Pip dances in the kitchen, a stylized 3D cartoon'); await page.dispatchEvent('#edRsW', 'input');
  await page.click('#edRsF [data-v="0.75"]'); await page.click('#edRs [data-n="2"]');
  if(process.env.SHOT) await page.screenshot({path:process.env.SHOT, fullPage:true});
  let n0 = graphs().length; await page.click('#edRsGo'); await page.waitForTimeout(6000);
  ok(guides.length===0, 'no separate reading job: nothing for the phone to wait on (' + guides.length + ')');
  { const G0 = (graphs().slice(n0)[0] || {}).g || {}, dw = Object.values(G0).find(n => n.class_type==='DWPreprocessor'), da = Object.values(G0).find(n => n.class_type==='DepthAnythingV2Preprocessor'), lv = Object.values(G0).filter(n => n.class_type==='LoadVideo').map(n => n.inputs.file);
    ok(dw && dw.inputs.detect_face==='enable' && dw.inputs.detect_hand==='enable' && da && da.inputs.ckpt_name==='depth_anything_v2_vitl.pth' && lv.some(f => /\[output\]$/.test(f)), 'the render job itself reads the clip (from the PCs\' output): DWPose with hands + face, Depth Anything V2 Large (' + JSON.stringify(lv) + ')'); }
  let g = graphs().slice(n0); const cn = x => nodes(x.g, 'MiniMaxH3FunControlNetApply');
  ok(g.length===2 && g.every(x => cn(x).length===2), 'two options, each steered by skeleton + depth (' + g.map(x => cn(x).length) + ')');
  const st = g.length ? cn(g[0]).map(n => [n.inputs.strength, n.inputs.end_percent]) : [];
  ok(st.length===2 && st.some(([s, e]) => s===1.05 && e===0.45) && st.some(([s, e]) => s===0.55 && e===0.75), 'Close = skeleton 1.05 letting go at 45% (no eye-nose lines painted on), depth 0.55 to 75% (' + JSON.stringify(st) + ')');
  const pr = g.length ? (nodes(g[0].g, 'MiniMaxH3ReferenceToVideo')[0] || {inputs:{}}).inputs.prompt || '' : '';
  ok(/stylized 3D cartoon/.test(pr) && !/Mia/.test(pr), 'the new words go out, the old character does not (' + pr.slice(0, 160) + ')');
  ok(g.every(x => !nodes(x.g, 'MiniMaxH3MotionContext').length && !nodes(x.g, 'MiniMaxH3AddGuide').filter(n => n.inputs.image).length), 'nothing of the old video is pinned or mixed in');
  const c0 = await page.evaluate(() => { const c = REEL.clips()[0]; return {n:c.takes.length, m:c.takes.slice(1).map(id => (c.meta || {})[id] || {}), rs:c.takes.slice(1).map(id => REEL.E().info(id).state)}; });
  ok(c0.n===3 && c0.m.every(m => m.restyle===src), 'both show up as options of the same clip (' + JSON.stringify(c0) + ')');
  const ft = await eng.evaluate(() => H3.S.takes.filter(t => t.restyle).map(t => ({f:t.restyle.follow, d:t.restyle.depth, s:t.seconds})));
  ok(ft.length===2 && ft.every(x => x.f===0.75 && x.d), 'the takes remember they are restyles (' + JSON.stringify(ft) + ')');
  ok(await eng.evaluate(() => !H3.S.f.ctl), 'the guide is switched off again for the next send');
  // a second restyle of the same clip reuses the guide, skeleton only
  await finish(); await page.evaluate(() => { const c = REEL.clips()[0]; c.pick = c.takes[0]; REEL.refresh(); }); await page.waitForTimeout(400);
  await page.click('#editBtn'); await page.waitForTimeout(400); await page.click('#edM [data-m="restyle"]');
  await page.fill('#edRsW', 'Pip dances in the kitchen'); await page.dispatchEvent('#edRsW', 'input'); await page.click('#edRsD'); await page.click('#edRs [data-n="1"]');
  n0 = graphs().length; await page.click('#edRsGo'); await page.waitForTimeout(4000);
  g = graphs().slice(n0); ok(guides.length===0 && g.length===1 && cn(g[0]).length===1 && !nodes(g[0].g, 'DepthAnythingV2Preprocessor').length, 'second restyle: skeleton only (' + guides.length + ', ' + (g[0] ? cn(g[0]).length : -1) + ')');
  // ↻ again from a restyled option keeps following the acting
  await finish(); const rid = await eng.evaluate(() => H3.S.takes.find(t => t.restyle).id);
  n0 = graphs().length; await page.evaluate(async id => { await REEL.E().again({take:id, n:1}); }, rid); await page.waitForTimeout(3000);
  g = graphs().slice(n0); ok(g.length===1 && cn(g[0]).length >= 1, '↻ the same again on a restyle still follows the acting');
  // an ordinary ➕ Next from it does not
  await finish(); n0 = graphs().length; await page.evaluate(async id => { await REEL.E().carry({take:id, at:REEL.E().info(id).secs, words:'Pip bows', who:['Lpip'], secs:3, n:1}); }, rid); await page.waitForTimeout(3000);
  g = graphs().slice(n0); ok(g.length===1 && !cn(g[0]).length, '➕ Next from a restyle has no guide');
  // 🦴 Keep the acting in 🎬 Final pass: the ✨ pass of each clip follows its own skeleton + depth (read once per clip)
  await finish(); await page.evaluate(() => { const c = REEL.clips()[0]; c.pick = c.takes[0]; REEL.refresh(); }); await page.waitForTimeout(400);
  const ACT = x => x.g && nodes(x.g, 'MiniMaxH3FunControlNetApply').length && nodes(x.g, 'ManualSigmas').length && !nodes(x.g, 'MiniMaxH3MotionContextLoadLatent').length;
  n0 = sent.length; const gd0 = guides.length;
  await page.click('#finBtn'); await page.waitForTimeout(400);
  ok(await page.evaluate(() => !!document.querySelector('#fnAct') && document.querySelector('#fnActB').hidden), 'Final pass has a 🦴 Keep the acting switch, off by default');
  await page.click('#fnAct'); await page.waitForTimeout(200);
  ok(await page.evaluate(() => !document.querySelector('#fnActD').checked), 'it remembers depth was off from the last restyle'); await page.click('#fnActD');
  ok(await page.evaluate(() => !document.querySelector('#fnActB').hidden && document.querySelector('#fnActF .on').dataset.v==='0.75'), 'switched on, it shows Restyle\'s how-closely pick (Close, from before)');
  if(process.env.SHOT2) await page.screenshot({path:process.env.SHOT2, fullPage:true});
  const before = await eng.evaluate(() => H3.S.takes.map(t => t.id));
  await page.click('#fnGo'); await page.waitForTimeout(6000);
  // (the fake PC has no latent upscaler, so the ✨ graph is built here the way the deck builds it, with the guide clips' names)
  const upG = await eng.evaluate(b0 => { const t = H3.S.takes.find(x => !b0.includes(x.id) && x.up); if(!t) return null; const g = Object.values(H3.upGraph(t, H3.PC[t.pc].oi, {}).g), C = c => g.filter(n => n.class_type===c);
    return {den:t.up.den, act:!!t.up.act, dw:C('DWPreprocessor').length, da:C('DepthAnythingV2Preprocessor').length, cn:C('MiniMaxH3FunControlNetApply').map(n => [n.inputs.strength, n.inputs.end_percent]), lv:C('LoadVideo').map(n => n.inputs.file), win:C('ImageFromBatch').length}; }, before);
  ok(guides.length===gd0 && upG && upG.act, 'the ✨ pass keeps the acting, read inside its own job (' + (guides.length - gd0) + ' separate reads)');
  // (2026-12-03) the ends are a share of the steps the pass really runs: a Strong pass starts at t 0.43, so 45% / 75% of its own steps
  const T0 = d => d >= 0.99 ? 1 : d / (12 - 11 * d), SC = (d, p) => Math.round((1 - T0(d) * (1 - p)) * 1000) / 1000;
  if(upG){ ok(upG.cn.length===2 && upG.cn.some(([s0, e]) => s0===1.05 && e===SC(upG.den, 0.45)) && upG.cn.some(([s0, e]) => s0===0.55 && e===SC(upG.den, 0.75)), 'skeleton lets go at 45% of the pass\'s own steps, depth at 75% (den ' + upG.den + ': ' + JSON.stringify(upG.cn) + ')');
    ok(upG.dw===1 && upG.da===1 && upG.lv.length===1, 'skeleton + depth read from the same frames the pass redraws (' + JSON.stringify(upG) + ')'); }
  // 📐 (Jordan 2026-12-06: a 960² ⬆ with 🦴 ran out of memory in the ControlNet on Main) a 0.9 MP clip's pass leaves the ControlNet out, small decode tiles
  { const big = await eng.evaluate(b0 => { const t0 = H3.S.takes.find(x => !b0.includes(x.id) && x.up); if(!t0) return null; const C = (t, c) => Object.values(H3.upGraph(t, H3.PC[t.pc].oi, {}).g).filter(n => n.class_type===c);
      const t9 = Object.assign({}, t0, {w:960, h:960}); return {cn:C(t9, 'MiniMaxH3FunControlNetApply').length, dec:C(t9, 'VAEDecodeTiled').map(n => n.inputs.tile_size), cn0:C(t0, 'MiniMaxH3FunControlNetApply').length, dec0:C(t0, 'VAEDecodeTiled').map(n => n.inputs.tile_size)}; }, before);
    ok(big && big.cn===0 && big.dec.every(x => x===256) && big.cn0===2 && big.dec0.every(x => x===512), '0.9 MP clip: no ControlNet on the ✨ pass, small decode tiles; standard clip unchanged ' + JSON.stringify(big)); }
  // switched off, a pass has no guide
  await finish(); await page.evaluate(() => { const c = REEL.clips()[0]; c.pick = c.takes[0]; REEL.S().upAct = false; REEL.refresh(); }); await page.waitForTimeout(400);
  const before2 = await eng.evaluate(() => H3.S.takes.map(t => t.id));
  await page.click('#finBtn'); await page.waitForTimeout(400); await page.click('#fnGo'); await page.waitForTimeout(4000);
  const off = await eng.evaluate(b0 => { const t = H3.S.takes.find(x => !b0.includes(x.id) && x.up); return t ? {act:!!t.up.act, cn:Object.values(H3.upGraph(t, H3.PC[t.pc].oi, {}).g).filter(n => n.class_type==='MiniMaxH3FunControlNetApply').length} : null; }, before2);
  ok(off && !off.act && off.cn===0, 'switch off: an ordinary ✨ pass (' + JSON.stringify(off) + ')');
  // ✨ All new (100%): picking it turns 🦴 on; even sent with it off, the pass follows the acting, from pure noise
  await finish(); await page.evaluate(() => { const c = REEL.clips()[0]; c.pick = c.takes[0]; REEL.S().upAct = false; REEL.refresh(); }); await page.waitForTimeout(400);
  await page.click('#finBtn'); await page.waitForTimeout(400);
  ok(await page.evaluate(() => [...document.querySelectorAll('#fnLv button')].map(b => b.textContent).join(',')==='Light,Medium,Strong,Stronger,All new'), 'five strengths, up to Stronger and All new');
  await page.click('#fnLv [data-v="1"]'); await page.waitForTimeout(200);
  ok(await page.evaluate(() => document.querySelector('#fnAct').checked && !document.querySelector('#fnActB').hidden && /keeps nothing of the video/.test(document.querySelector('#fnLvN').textContent)), 'All new switches 🦴 Keep the acting on and says what it does');
  const before3 = await eng.evaluate(() => H3.S.takes.map(t => t.id));
  await page.evaluate(() => { REEL.S().upAct = false; }); await page.click('#fnGo'); await page.waitForTimeout(5000);
  const an = await eng.evaluate(b0 => { const t = H3.S.takes.find(x => !b0.includes(x.id) && x.up); if(!t) return null; const g = Object.values(H3.upGraph(t, H3.PC[t.pc].oi, {}).g); return {den:t.up.den, act:!!t.up.act, cn:g.filter(n => n.class_type==='MiniMaxH3FunControlNetApply').length, sig:(g.find(n => n.class_type==='ManualSigmas') || {inputs:{}}).inputs.sigmas}; }, before3);
  ok(an && an.act && an.cn >= 1 && /^1\.0000,/.test(an.sig || ''), 'All new: a 1.0 pass that still follows the acting (' + JSON.stringify(an) + ')');
  // the ✨ Strong pass really starts at 0.9
  const sg = await eng.evaluate(() => { const t = H3.S.takes.find(x => x.up); const u0 = t.up.den; t.up.den = 0.9; const g = Object.values(H3.upGraph(t, H3.PC[t.pc].oi, {}).g); t.up.den = u0; return (g.find(n => n.class_type==='ManualSigmas') || {inputs:{}}).inputs.sigmas; });
  ok(/^0\.9000,/.test(sg || ''), 'Strong starts at 0.9 (' + sg + ')');
  // ⚡ (Jordan 2026-12-07: "Could it work for restyle?") MiniMax Turbo as the pass model: vanilla + the ref2v turbo LoRA on the 8-step curve
  { ok(await page.evaluate(() => /data-hm="turbo"/.test(hmHtml('zz')) && /⚡ Turbo/.test(hmHtml('zz'))), '✨ Upscale with offers ⚡ Turbo when a PC has the turbo LoRA');
    const pass = async hm => { await finish(); const b0 = await eng.evaluate(() => H3.S.takes.map(t => t.id));
      const r = await page.evaluate(async hm => { const c = REEL.clips()[0]; return await REEL.E().final({clips:[{take:c.pick, a:0, b:REEL.E().info(c.pick).secs}], same:true, den:0.9, lstr:0, sl:[], hm, act:{follow:0.5, depth:true}, mine:true}); }, hm);
      await page.waitForTimeout(2500);
      return eng.evaluate(b0 => { const t = H3.S.takes.find(x => !b0.includes(x.id) && x.up); if(!t) return null; const g = Object.values(H3.upGraph(t, H3.PC[t.pc].oi, {}).g), C = c => g.filter(n => n.class_type===c);
        return {turbo:!!t.up.turbo, van:!!t.up.van, unet:C('UNETLoader').map(n => n.inputs.unet_name), los:C('LoraLoaderModelOnly').map(n => n.inputs.lora_name), cn:C('MiniMaxH3FunControlNetApply').length, sig:(C('ManualSigmas')[0] || {inputs:{}}).inputs.sigmas, smp:(C('KSamplerSelect')[0] || {inputs:{}}).inputs.sampler_name}; }, b0); };
    const T = await pass('turbo'), V = await pass('minimax'), n = s => String(s || '').split(',').length - 1;
    ok(T && T.turbo && T.van && T.unet.some(u => /ref2va/.test(u)) && T.los.includes('minimax_h3_ref2v_turbo_4step.safetensors') && T.cn >= 1 && /^0\.9000,/.test(T.sig) && n(T.sig)===4 && T.smp==='res_multistep', 'Turbo restyle: vanilla + turbo LoRA, skeleton+depth on, 4 steps from 0.9 (' + JSON.stringify(T) + ')');
    ok(V && !V.turbo && V.van && !V.los.some(l => /turbo/.test(l)) && /^0\.9000,/.test(V.sig) && n(V.sig)===9, 'plain MiniMax restyle unchanged: no turbo LoRA, 9 steps from 0.9 (' + JSON.stringify(V) + ')'); }
  // ⛓ a restyle of the second clip carries on from the first clip's pick
  await finish(); await page.evaluate(async () => { const E = REEL.E(), r = await E.make({words:'Mia sits down', who:['Lmia'], secs:5, n:1}); const c = REEL.addClip(1, {kind:'next', words:'Mia sits down', who:['Lmia']}); REEL.addTakes(c, r.ids, {}, c.words); });
  await finish(); const two = await page.evaluate(() => ({n:REEL.clips().length, p0:REEL.clips()[0].pick, f0:REEL.E().info(REEL.clips()[0].pick).file}));
  await page.evaluate(() => REEL.go(1)); await page.waitForTimeout(400);
  await page.click('#editBtn'); await page.waitForTimeout(400); await page.click('#edM [data-m="restyle"]'); await page.waitForTimeout(300);
  ok(await page.evaluate(() => document.querySelector('#edRsC').checked && !document.querySelector('#edRsP').checked), '⛓ Carry on is on by default, 📦 props picture off');
  await page.fill('#edRsW', 'Pip sits down'); await page.dispatchEvent('#edRsW', 'input'); await page.click('#edRs [data-n="1"]');
  n0 = graphs().length; await page.click('#edRsGo'); await page.waitForTimeout(5000);
  g = graphs().slice(n0); const G1 = (g[0] || {}).g || {}, lv1 = nodes(G1, 'LoadVideo').map(n => n.inputs.file), pr1 = (nodes(G1, 'MiniMaxH3ReferenceToVideo')[0] || {inputs:{}}).inputs.prompt || '', rp = nodes(G1, 'RepeatImageBatch').map(n => n.inputs.amount);
  ok(g.length >= 1 && two.n===2 && two.f0 && lv1.some(f => f.indexOf(two.f0.filename) >= 0), 'it loads the clip before\'s video to carry on from (' + JSON.stringify(lv1) + ')');
  ok(nodes(G1, 'MiniMaxH3MotionContext').length >= 1 || /keeps carrying on/.test(pr1), 'the clip before\'s last frames are pinned and the words say it carries on (' + pr1.slice(0, 90) + ')');
  ok(rp.length >= 1 && rp.every(a => a===23) && cn(g[0]).length >= 1, 'the acting is held over the 23 pinned frames, so it lines up with the frames after them (' + JSON.stringify(rp) + ')');
  const ct = await eng.evaluate(p0 => { const t = H3.S.takes.find(x => x.restyle); return {ctx:t.restyle.ctx===p0, cont:!!t.cont}; }, two.p0);
  ok(ct.ctx && ct.cont, 'the take remembers it carried on from clip 1 (' + JSON.stringify(ct) + ')');
  ok(await eng.evaluate(() => !H3.S.f.ctl && !H3.S.f.fl && !H3.S.f.first), 'the form is back to a fresh one after');
  // 🧬 How much it changes (Jordan 2026-12-03: "restyle only has the option of full denoising and not partial like upscale does")
  await finish(); await page.evaluate(() => { REEL.go(0); }); await page.waitForTimeout(400);
  await page.click('#editBtn'); await page.waitForTimeout(400); await page.click('#edM [data-m="restyle"]'); await page.waitForTimeout(300);
  ok(await page.evaluate(() => [...document.querySelectorAll('#edRsLv button')].map(b => b.textContent).join(',')==='Light,Medium,Strong,Stronger,All new' && document.querySelector('#edRsLv .on').dataset.v==='1' && document.querySelector('#edRsPart').hidden && !document.querySelector('#edRsNew').hidden), 'Restyle has Light to All new, All new by default (the fresh render as before)');
  await page.click('#edRsLv [data-v="0.75"]'); await page.waitForTimeout(200);
  ok(await page.evaluate(() => !document.querySelector('#edRsPart').hidden && document.querySelector('#edRsNew').hidden && /without upscaling/.test(document.querySelector('#edRsLvN').textContent) && document.querySelector('#edRsCW').hidden && !!document.querySelector('#edRsHm .on')), 'Medium: the ✨ model pick shows, the fresh-render model and props rows hide, the note says it runs as a ✨ pass');
  if(process.env.SHOT3) await page.screenshot({path:process.env.SHOT3, fullPage:true});
  await page.fill('#edRsW', 'Pip dances in the kitchen, painted watercolour'); await page.dispatchEvent('#edRsW', 'input'); await page.click('#edRs [data-n="1"]');
  const b4 = await eng.evaluate(() => H3.S.takes.map(t => t.id)); await page.click('#edRsGo'); await page.waitForTimeout(5000);
  const pt = await eng.evaluate(b0 => { const t = H3.S.takes.find(x => !b0.includes(x.id) && x.up); if(!t) return null; const g = Object.values(H3.upGraph(t, H3.PC[t.pc].oi, {}).g);
    return {den:t.up.den, scale:t.up.scale, w:t.w, w0:H3.S.takes.find(x => x.id===t.redo.src).w, src:t.redo && t.redo.src, act:!!t.up.act, cn:g.filter(n => n.class_type==='MiniMaxH3FunControlNetApply').map(n => [n.inputs.strength, n.inputs.end_percent]), sig:(g.find(n => n.class_type==='ManualSigmas') || {inputs:{}}).inputs.sigmas, pr:t.up.prompt || t.prompt}; }, b4);
  ok(pt && pt.den===0.75 && /^0\.7500,/.test(pt.sig || '') && pt.src===src && pt.scale===1 && pt.w===pt.w0, 'a Medium restyle redraws the clip\'s own video at 0.75, at its own size, not upscaled (' + JSON.stringify(pt && {den:pt.den, sig:pt.sig, src:pt.src, scale:pt.scale, w:pt.w, w0:pt.w0}) + ')');
  ok(pt && pt.act && pt.cn.length===2 && pt.cn.some(([, e]) => e===SC(0.75, 0.45)) && pt.cn.some(([, e]) => e===SC(0.75, 0.75)), 'it always follows the skeleton + depth, timed to its own steps (' + JSON.stringify(pt && pt.cn) + ')');
  ok(pt && /watercolour/.test(pt.pr || ''), 'with the Restyle words (' + String(pt && pt.pr).slice(0, 120) + ')');
  const pm = await page.evaluate(() => { const c = REEL.clips()[0], id = c.takes[c.takes.length - 1], m = (c.meta || {})[id] || {}; return {fin:m.fin, restyle:m.restyle, rsDen:m.rsDen, src:m.src}; });
  ok(!pm.fin && pm.restyle===src && pm.rsDen===0.75 && !pm.src, 'it shows up as a 🧬 option, not an ⬆ upscale (' + JSON.stringify(pm) + ')');
  ok(await page.evaluate(() => { const bs = [...document.querySelectorAll('#opts .opt .upb')].map(x => x.textContent); return bs.length >= 2 && bs.every(x => x==='🧬'); }), 'restyled options carry a 🧬 badge, not ⬆');
  ok(await page.evaluate(() => REEL.S().rsDen===0.75), 'the pick is remembered');
  // 🎨 Change it with 🦴 Keep the acting (Jordan 2026-12-03: "Could we have edit also use the skeleton and depth map as an option?")
  await finish(); await page.evaluate(() => { const c = REEL.clips()[0]; c.pick = c.takes[0]; REEL.refresh(); }); await page.waitForTimeout(400);
  await page.click('#editBtn'); await page.waitForTimeout(400); await page.click('#edM [data-m="change"]'); await page.waitForTimeout(300);
  ok(await page.evaluate(() => !!document.querySelector('#edCAct') && !document.querySelector('#edCAct').checked && document.querySelector('#edCActB').hidden), '🎨 Change it has a 🦴 Keep the acting switch, off by default');
  await page.click('#edCAct'); await page.waitForTimeout(200);
  ok(await page.evaluate(() => !document.querySelector('#edCActB').hidden && !!document.querySelector('#edCActF .on')), 'switched on, it shows the how-closely pick');
  if(process.env.SHOT4) await page.screenshot({path:process.env.SHOT4, fullPage:true});
  await page.evaluate(() => { const s = document.querySelector('#edS'); s.value = '0.6'; s.dispatchEvent(new Event('input')); });
  await page.fill('#edW', 'Mia dances in the kitchen, oil painting style');
  n0 = graphs().length; const b5 = await eng.evaluate(() => H3.S.takes.map(t => t.id)); await page.click('#edCGo'); await page.waitForTimeout(5000);
  g = graphs().slice(n0); const GC = (g[0] || {}).g || {}, ccn = nodes(GC, 'MiniMaxH3FunControlNetApply').map(n => [n.inputs.strength, n.inputs.end_percent]), bs = nodes(GC, 'BasicScheduler').map(n => n.inputs.denoise);
  const rt = await eng.evaluate(b0 => { const t = H3.S.takes.find(x => !b0.includes(x.id)); return t ? {s0:t.redo.s0, str:t.redo.str, ctl:!!t.ctl, ctl2:!!t.ctl2} : null; }, b5);
  ok(g.length >= 1 && rt && rt.ctl && rt.ctl2 && ccn.length===2 && nodes(GC, 'DWPreprocessor').length===1 && nodes(GC, 'DepthAnythingV2Preprocessor').length===1, 'the change is steered by the clip\'s own skeleton + depth, read in its job (' + JSON.stringify({rt, ccn}) + ')');
  ok(bs.includes(0.6) && ccn.some(([, e]) => e===Math.round((1 - 0.6 * 0.55) * 1000) / 1000), 'at 60% the guide is timed to the steps it runs (' + JSON.stringify({bs, ccn}) + ')');
  const sl = nodes(GC, 'Video Slice').filter(n => { const lv = GC[n.inputs.video[0]]; return lv && lv.class_type==='LoadVideo'; }).map(n => n.inputs.start_time);
  ok(rt && sl.length >= 1 && sl.every(x => Math.abs(x - rt.s0 / 24) < 0.01), 'the guide is read from the same frames the change redraws (' + JSON.stringify({sl, s0:rt && rt.s0}) + ')');
  // switched off: an ordinary change
  await finish(); await page.evaluate(() => { const c = REEL.clips()[0]; c.pick = c.takes[0]; REEL.refresh(); }); await page.waitForTimeout(400);
  await page.click('#editBtn'); await page.waitForTimeout(400); await page.click('#edM [data-m="change"]'); await page.waitForTimeout(300); await page.click('#edCAct');
  await page.fill('#edW', 'Mia waves'); n0 = graphs().length; await page.click('#edCGo'); await page.waitForTimeout(4000);
  g = graphs().slice(n0); ok(g.length >= 1 && !nodes(g[0].g, 'MiniMaxH3FunControlNetApply').length, 'switch off: an ordinary 🎨 Change it');
  // 🧠 0.9 MP (Jordan 2026-12-11: "Render ran out of memory when I did a restyle at 0.9 mp … auto split it into smaller pieces"): a restyle at
  // ≥0.8 MP is split into ≤2.5 s pieces joined by Motion Context; the same restyle at the standard size stays one 5 s piece
  const rsPieces = async mp => { await finish(); const b0 = await eng.evaluate(mp => { H3.S.reelMp = mp; return H3.S.takes.map(t => t.id); }, mp);
    await page.evaluate(async id => { await REEL.E().restyle({take:id, words:'Pip dances in the kitchen', who:['Lpip'], n:1, depth:false, ctx:null}); }, src); await page.waitForTimeout(3000);
    return eng.evaluate(b0 => { const t = H3.S.takes.find(x => !b0.includes(x.id)); return t ? {w:t.w, h:t.h, n:t.pieces.length, len:t.pieces.map(p => p.gen), secs:t.seconds} : null; }, b0); };
  const big = await rsPieces(0.9), std = await rsPieces(0);
  ok(big && big.w * big.h >= 0.8e6 && big.n >= 2 && big.len.every(g => g <= 73) && std && std.n===1 && std.w * std.h < 0.5e6, '0.9 MP restyle goes in ≤2.5 s pieces, standard size stays one piece (' + JSON.stringify({big, std}) + ')');
  { await finish(); const b0 = await eng.evaluate(() => { H3.S.reelMp = 0; return H3.S.takes.map(t => t.id); });
    await page.evaluate(async id => { await REEL.E().restyle({take:id, words:'Pip dances', who:['Lpip'], n:1, depth:true}); }, src); await page.waitForTimeout(3000);
    const cnt = await eng.evaluate(b0 => { const t = H3.S.takes.find(x => !b0.includes(x.id)); if(!t) return null; const oi = pcOf(t.pc).oi, nm = {};
      const C = k => Object.values(pieceGraph(Object.assign({}, t, {oomTry:k}), 0, oi, nm).g).filter(n => n.class_type==='MiniMaxH3FunControlNetApply').length; return {ctl2:!!t.ctl2, first:C(0), retry:C(1)}; }, b0);
    ok(cnt && cnt.ctl2 && cnt.first===2 && cnt.retry===1, 'sent again after running out of GPU memory: skeleton only, no depth (' + JSON.stringify(cnt) + ')'); }
  await br.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
