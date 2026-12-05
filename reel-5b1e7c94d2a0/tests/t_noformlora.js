// No hidden LoRAs (2026-12-05): a LoRA left on in H3 Deck's own form (H3_DR34ML4Y) rode on every Reel clip. Reel clips now get only Reel's own picks. Fake PCs.
// Run: CLIP=<a ~5 s video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_noformlora.js   (from the repo root)
const { chromium } = require('playwright');
const path = require('path'), http = require('http'), fs = require('fs');
const R = 'http://render.test', CLIP = process.env.CLIP;
if(!CLIP || !fs.existsSync(CLIP)){ console.log('set CLIP to a short video'); process.exit(2); }
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if(!c) fails++; };
const SCHEMA = {
  UNETLoader:{input:{required:{unet_name:[['DaSiWa-MiniMaxH3-Hybrid-Turbo-V2.safetensors', 'DaSiWa-MiniMaxH3-Hybrid-V2.safetensors', 'minimax_h3_ref2va_pruned_int8_convrot.safetensors', 'singularityV2X10eros_prismPIKA.safetensors']], weight_dtype:[['default']]}}},
  LoraLoaderModelOnly:{input:{required:{lora_name:[['minimax_h3_ref2v_turbo_4step.safetensors', 'glow.safetensors', 'H3_DR34ML4Y_P1.safetensors', 'afkj-style-minimax-h3-base-epoch-10.safetensors']], strength_model:['FLOAT', {default:1}]}}},
  MiniMaxH3MotionContext:{input:{required:{}, optional:{context_frames:['IMAGE'], context_latent:['LATENT'], audio_vae:['VAE'], context_audio:['AUDIO']}}},
  CLIPLoader:{input:{required:{clip_name:[['minimax_h3_text_encoder.safetensors']], type:[['minimax']], device:[['default']]}}},
  VAELoader:{input:{required:{vae_name:[['minimax_h3_video_vae_fp16.safetensors', 'minimax_h3_audio_vae.safetensors']]}}},
  ImageBatch:{input:{required:{image1:['IMAGE'], image2:['IMAGE']}}},
  ModelPatchLoader:{input:{required:{name:[['minimax_h3_fun_controlnet_union_pruned_int8_convrot.safetensors']]}}},
  DWPreprocessor:{input:{required:{image:['IMAGE']}, optional:{detect_hand:[['enable', 'disable']], detect_body:[['enable', 'disable']], detect_face:[['enable', 'disable']], resolution:['INT', {default:512}], bbox_detector:[['yolox_l.onnx']], pose_estimator:[['dw-ll_ucoco_384_bs5.torchscript.pt']]}}},
  DepthAnythingV2Preprocessor:{input:{required:{image:['IMAGE']}, optional:{ckpt_name:[['depth_anything_v2_vitg.pth', 'depth_anything_v2_vitl.pth'], {default:'depth_anything_v2_vitl.pth'}], resolution:['INT', {default:512}]}}},
};
const OTHER = ['MiniMaxH3ImageToVideo','MiniMaxH3FunControlNetApply','RepeatImageBatch','ColorMatch','ConditioningSetTimestepRange','ConditioningCombine','MiniMaxH3ReferenceToVideo','NAGGuiderMiniMaxH3','CLIPTextEncode','MiniMaxH3MotionContextTrim','MiniMaxH3MotionContextSaveLatent','MiniMaxH3MotionContextLoadLatent','MiniMaxH3AddGuide','MMH3FitReferences','RenderDeckH3Join',
  'LoadImage','LoadVideo','BasicGuider','BasicScheduler','KSamplerSelect','RandomNoise','SamplerCustomAdvanced','VAEDecodeTiled','VAEDecodeAudio','CreateVideo','SaveVideo','ConcatenateVideo','GetVideoComponents','ImageScale',
  'BboxDetectorSEGS','UltralyticsDetectorProvider','SplitSigmas','DisableNoise','SegsToCombinedMask','MaskToImage','PreviewImage','Video Slice','ImageFromBatch','TrimAudioDuration','VAEEncode','LTXVSeparateAVLatent','LTXVConcatAVLatent','ManualSigmas'];
const nodes = (g, t) => Object.values(g).filter(n => n.class_type===t);
(async () => {
  const root = path.join(__dirname, '..', '..'); const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream'}); r.end(b); }); }).listen(8092);
  const br = await chromium.launch(), ctx = await br.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2}), page = await ctx.newPage();
  page.on('pageerror', e => { console.log('PAGE ERROR', e.message); fails++; });
  const sent = [], faces = [], guides = [], OOM = new Set();
  const MASK = (() => { const zlib = require('zlib'), W = 64, rows = []; for(let y = 0; y < W; y++){ const r = Buffer.alloc(W + 1); for(let x = 0; x < W; x++) r[x + 1] = (x >= 20 && x <= 35 && y >= 4 && y <= 19) ? 255 : 0; rows.push(r); }
    const crc = b => { let c, t = []; for(let n = 0; n < 256; n++){ c = n; for(let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } c = 0xffffffff; for(const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const ch = (ty, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
    const h = Buffer.alloc(13); h.writeUInt32BE(W, 0); h.writeUInt32BE(W, 4); h[8] = 8; h[9] = 0;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', h), ch('IDAT', zlib.deflateSync(Buffer.concat(rows))), ch('IEND', Buffer.alloc(0))]); })();
  const exps = [], dels = []; let BADVID = 0;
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
    if(p.startsWith('/renderdeck/h3drop') || p.startsWith('/renderdeck/delete')){ dels.push(JSON.parse(rt.request().postData() || '{}')); return J({moved:1}); }
    if(p==='/prompt' && BADVID){ BADVID--; return rt.fulfill({status:400, contentType:'application/json', headers:{'Access-Control-Allow-Origin':'*'}, body:JSON.stringify({error:{type:'prompt_outputs_failed_validation', message:'Prompt outputs failed validation'}, node_errors:{1:{class_type:'LoadVideo', errors:[{message:'Custom validation failed for node', details:'file - Invalid video file: Output_Main\\H3Deck\\h3_202612021859_j6p5/piece_01_00001_.mp4 [output]'}]}}})}); }
    if(p==='/prompt'){ const pid = 'p' + (sent.length + 1); sent.push({pid, g:JSON.parse(rt.request().postData()).prompt}); return J({prompt_id:pid}); }
    if(p.startsWith('/history/') && OOM.has(p.slice(9))){ const id = p.slice(9); return J({[id]:{status:{completed:false, status_str:'error', messages:[['execution_error', {exception_message:'Allocation on device 0 would exceed allowed memory. (out of memory)'}]]}, outputs:{}}}); }
    if(p.startsWith('/history')) return J({});
    return rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}); };
  await page.route(R + '/**', fake); await page.route('http://main.test/**', fake);
  // H3 Deck's own save: a Library character and its picture, one take of its own, the PCs
  const PNG = fs.readFileSync(path.join(root, 'reel-5b1e7c94d2a0', 'icon-violet-180.png')).toString('base64');
  const DECK = {pcs:[{name:'Render', url:R, on:true, speed:1}], f:{model:'', aspect:'16:9', mp:0.41, turbo:true, qtext:'Soft film grain and gentle handheld sway.', negOn:true, neg:'blurry hands', h3Style:'A quiet indie film.', loras:[{name:'H3_DR34ML4Y_P1.safetensors', str:1, words:''}]}, takes:[{id:'tDeck', t:1, state:'done', prompt:'H3 Deck take', pieces:[], imgs:[], vids:[], auds:[], follow:[]}],
    lib:[{id:'Lmia', kind:'char', name:'Mia', stand:'woman', desc:'red hair', pics:['mPic'], keep:'exact', what:''}, {id:'Lpip', kind:'char', name:'Pip', stand:'cat girl', desc:'an anthro cat with orange fur', pics:['mPic'], keep:'exact', what:'', art:'3d'}, {id:'Lfrk', kind:'attr', name:'Freckles', stand:'', desc:'light freckles', pics:[], keep:'exact', what:''}, {id:'Lglow', kind:'lora', name:'Glow', stand:'', desc:'', pics:[], keep:'exact', what:'soft glow light', loras:[{name:'glow.safetensors', str:0.8}]}], media:{mPic:{id:'mPic', kind:'img', name:'mia.png', type:'image/png', w:180, h:180, thumb:'data:image/png;base64,' + PNG}, mOld:{id:'mOld', kind:'img', name:'old.png', type:'image/png'}}, up:{['mPic|' + R]:'h3deck/h3deck_mPic.png'}};
  await page.addInitScript(([deck, r]) => { if(!sessionStorage.getItem('init')){ localStorage.clear(); localStorage.setItem('h3deck', JSON.stringify(deck)); sessionStorage.setItem('init', '1'); } window.H3_PCS = [{name:'Render', url:r, on:true, speed:1}]; }, [DECK, R]);
  // the picture in IndexedDB (shared by both apps)
  await page.goto('http://127.0.0.1:8092/reel-5b1e7c94d2a0/');
  await page.waitForFunction(() => window.REEL && REEL.E() && REEL.E().ready(), null, {timeout:30000});
  await page.waitForTimeout(800);
  const eng = page.frames().find(f => /engine=1/.test(f.url()));
  const finish = async () => { await eng.evaluate(() => { H3.S.takes.forEach(t => { if(t.state!=='working') return; t.state = 'done'; t.pieces.forEach(p => { p.state = 'done'; p.file = {filename:t.name + '_p.webm', subfolder:'Output_Render/' + t.dir, type:'output'}; }); t.final = {filename:t.name + '.webm', subfolder:'Output_Render/' + t.dir, type:'output'}; if(t.up){ t.upStage = 'done'; } }); H3.saveNow(); });
    await page.evaluate(() => REEL.refresh()); await page.waitForTimeout(1500); };
  const graphs = () => sent.filter(x => x.g);
  const lorasIn = g => Object.values(g).filter(n => n.class_type==='LoraLoaderModelOnly').map(n => n.inputs.lora_name);
  await page.evaluate(() => { REEL.R().cast = ['Lmia']; });
  ok(await eng.evaluate(() => !(H3.S.f.loras || []).some(l => /DR34ML4Y/.test(l.name || ''))), 'the engine form does not pick up H3 Deck\'s form LoRA');
  // a new clip with nothing picked: no LoRA from H3 Deck's form
  let n0 = graphs().length;
  await page.evaluate(async () => { const E = REEL.E(); let r = await E.make({words:'Mia walks in', who:['Lmia'], secs:5, n:1}); const c = REEL.addClip(0, {kind:'new', words:'Mia walks in', who:['Lmia']}); REEL.addTakes(c, r.ids, {}, c.words); });
  await page.waitForTimeout(1500);
  let gs = graphs().slice(n0), L1 = gs.flatMap(x => lorasIn(x.g));
  ok(gs.length >= 1 && !L1.some(n => /DR34ML4Y/.test(n)), 'a new clip carries no H3 Deck form LoRA (' + JSON.stringify(L1) + ')');
  await finish();
  // a new clip with her 🎨 Style LoRA: only that one
  n0 = graphs().length;
  await page.evaluate(async () => { const E = REEL.E(); E.setStyle([{name:'afkj-style-minimax-h3-base-epoch-10.safetensors', str:1, words:'', side:'both'}], []); let r; try{ r = await E.make({words:'Mia waves', who:['Lmia'], secs:5, n:1}); } finally { E.setStyle(null); } const c = REEL.addClip(1, {kind:'new', words:'Mia waves', who:['Lmia']}); REEL.addTakes(c, r.ids, {}, c.words); });
  await page.waitForTimeout(1500);
  gs = graphs().slice(n0); const L2 = gs.flatMap(x => lorasIn(x.g)).filter(n => !/turbo|4step/i.test(n));
  ok(gs.length >= 1 && L2.length && L2.every(n => /afkj-style/.test(n)), 'with a 🎨 Style LoRA picked, only that LoRA is on (' + JSON.stringify(L2) + ')');
  await finish();
  // ➕ Next carry-on: still nothing from H3 Deck's form
  n0 = graphs().length;
  await page.evaluate(async () => { const E = REEL.E(), P = REEL.clips()[0], r = await E.carry({take:P.pick, at:REEL.info(P.pick).secs || 5, words:'Mia cooks food', who:['Lmia'], secs:5, n:1}); const c = REEL.addClip(1, {kind:'next', words:'Mia cooks food', who:['Lmia']}); REEL.addTakes(c, r.ids, {after:P.pick}, c.words); });
  await page.waitForTimeout(1500);
  gs = graphs().slice(n0); const L3 = gs.flatMap(x => lorasIn(x.g));
  ok(gs.length >= 1 && !L3.some(n => /DR34ML4Y/.test(n)), '➕ Next carries no H3 Deck form LoRA (' + JSON.stringify(L3) + ')');
  await finish();
  // an older clip (made before the fix) has the form LoRA in its own take: ↻ Redo (same settings again), ➕ Next and ✨ passes must not bring it back
  const old = await page.evaluate(() => REEL.clips()[0].pick);
  // like Render this morning: H3 Deck's form no longer lists it anywhere, so the engine can't know its name
  await page.evaluate(() => { const d = JSON.parse(localStorage.getItem('h3deck')); d.f.loras = []; localStorage.setItem('h3deck', JSON.stringify(d)); });
  await eng.evaluate(() => { H3.S.formLeak = []; });
  await eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id); t.loras = [{name:'H3_DR34ML4Y_P1.safetensors', str:1, words:''}, {name:'glow.safetensors', str:0.7, words:''}]; H3.saveNow(); }, old);
  n0 = graphs().length;
  await page.evaluate(async id => { const E = REEL.E(); E.setStyle([{name:'afkj-style-minimax-h3-base-epoch-10.safetensors', str:1, words:'', side:'both'}], []); try{ await E.again({take:id, words:'Mia walks in', who:['Lmia'], secs:5, n:1}); } finally { E.setStyle(null); } }, old);
  await page.waitForTimeout(1500);
  gs = graphs().slice(n0); const L4 = gs.flatMap(x => lorasIn(x.g));
  ok(gs.length >= 1 && !L4.some(n => /DR34ML4Y/.test(n)) && L4.some(n => /afkj-style/.test(n)), '↻ Redo of an older clip drops the H3 Deck form LoRA, keeps her 🎨 pick (' + JSON.stringify(L4) + ')');
  ok(!L4.some(n => /^glow/.test(n)), '…and any other LoRA Reel never showed her goes too (' + JSON.stringify(L4) + ')');
  n0 = graphs().length;
  await page.evaluate(async id => { const E = REEL.E(); await E.carry({take:id, at:REEL.info(id).secs || 5, words:'Mia sits', who:['Lmia'], secs:5, n:1}); }, old);
  await page.waitForTimeout(1500);
  gs = graphs().slice(n0); const L5 = gs.flatMap(x => lorasIn(x.g));
  ok(gs.length >= 1 && !L5.some(n => /DR34ML4Y/.test(n)), '➕ Next from an older clip drops it (' + JSON.stringify(L5) + ')');
  await finish(); n0 = graphs().length;
  const fx = await page.evaluate(async id => { const E = REEL.E(); return await E.final({clips:[{take:id, a:0, b:REEL.info(id).secs || 5}], den:0.9, lstr:0, sl:[], hm:'van'}); }, old);
  // (the fake PCs have no H3 latent upscaler, so the pass is built here the way the ✨ queue builds it: leak cleanup, then upGraph)
  const L6 = await eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id); if(!t) return null; H3.formLeakOff(t); return Object.values(H3.upGraph(t, H3.PC[t.pc].oi, {}).g).filter(n => n.class_type==='LoraLoaderModelOnly').map(n => n.inputs.lora_name); }, fx.ids[0]);
  ok(L6 && !L6.some(n => /DR34ML4Y/.test(n)), '✨ upscale of an older clip drops it (' + JSON.stringify(L6) + ')');
  // a 🧩 chip's LoRA stays, on the clip and on a ↻ Redo of it
  await finish(); n0 = graphs().length;
  const ch = await page.evaluate(async () => { const E = REEL.E(); const r = await E.make({words:'{Glow} Mia waves', who:['Lmia'], secs:5, n:1}); return r.ids[0]; });
  await page.waitForTimeout(1500); const L8 = graphs().slice(n0).flatMap(x => lorasIn(x.g)); await finish(); n0 = graphs().length;
  await page.evaluate(async id => { await REEL.E().again({take:id, words:'{Glow} Mia waves', who:['Lmia'], secs:5, n:1}); }, ch);
  await page.waitForTimeout(1500); const L9 = graphs().slice(n0).flatMap(x => lorasIn(x.g));
  ok(L8.some(n => /^glow/.test(n)) && L9.some(n => /^glow/.test(n)), 'a 🧩 chip\'s LoRA stays on the clip and its ↻ Redo (' + JSON.stringify([L8, L9]) + ')');
  // she picks that same LoRA herself as a 🎨 Style LoRA: then it's on
  n0 = graphs().length;
  await page.evaluate(async () => { const E = REEL.E(); E.setStyle([{name:'H3_DR34ML4Y_P1.safetensors', str:0.6, words:'', side:'both'}], []); try{ await E.make({words:'Mia smiles', who:['Lmia'], secs:5, n:1}); } finally { E.setStyle(null); } });
  await page.waitForTimeout(1500);
  gs = graphs().slice(n0); const L7 = gs.flatMap(x => Object.values(x.g).filter(n => n.class_type==='LoraLoaderModelOnly').map(n => n.inputs.lora_name + '@' + n.inputs.strength_model));
  ok(gs.length >= 1 && L7.some(n => /DR34ML4Y.*@0\.6/.test(n)), 'picked on purpose as a 🎨 Style LoRA, it is used (' + JSON.stringify(L7) + ')');
  await br.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
