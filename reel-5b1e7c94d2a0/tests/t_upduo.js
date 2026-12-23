// 🔀 ✨ Upscale with › My duo (Jordan 2026-12-23: "for upscaling lets have an option to use the current model ratio, because I have a duo model ratio
// that is working quite well"): the upscale runs on ⚙'s 🔀 Duo checkpoints and split: the first model its share of the pass's steps, the second the rest. Fake PC.
// Run: CLIP=<a ~5 s video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_upduo.js   (from the repo root)
const { chromium } = require('playwright');
const path = require('path'), http = require('http'), fs = require('fs');
const R = 'http://render.test', CLIP = process.env.CLIP;
if(!CLIP || !fs.existsSync(CLIP)){ console.log('set CLIP to a short video'); process.exit(2); }
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if(!c) fails++; };
const SCHEMA = {
  UNETLoader:{input:{required:{unet_name:[['DaSiWa-MiniMaxH3-Hybrid-Turbo-V2.safetensors', 'DaSiWa-MiniMaxH3-Hybrid-V2.safetensors', 'minimax_h3_ref2va_pruned_int8_convrot.safetensors', 'singularityV2X10eros_prismPIKA.safetensors', 'Sulphur3_10ErosMax_SingularityV2_TriPRISM_TurboFusion_realism_int8_convrot.safetensors']], weight_dtype:[['default']]}}},
  LoraLoaderModelOnly:{input:{required:{lora_name:[['minimax_h3_ref2v_turbo_4step.safetensors', 'glow.safetensors', 'AFKJ Final.safetensors', 'afkj-style-minimax-h3-base-epoch-10.safetensors']], strength_model:['FLOAT', {default:1}]}}},
  MiniMaxH3MotionContext:{input:{required:{}, optional:{context_frames:['IMAGE'], context_latent:['LATENT'], audio_vae:['VAE'], context_audio:['AUDIO']}}},
  CLIPLoader:{input:{required:{clip_name:[['minimax_h3_text_encoder.safetensors']], type:[['minimax']], device:[['default']]}}},
  VAELoader:{input:{required:{vae_name:[['minimax_h3_video_vae_fp16.safetensors', 'minimax_h3_audio_vae.safetensors']]}}},
  RenderDeckUpscaleFit:{input:{required:{image:['IMAGE'], model_name:[['realesr-general-x4v3.pth', 'realesr-animevideov3.pth']], width:['INT', {default:1}], height:['INT', {default:1}]}}},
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
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream'}); r.end(b); }); }).listen(8104);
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
  const DECK = {pcs:[{name:'Render', url:R, on:true, speed:1}], f:{model:'', aspect:'16:9', mp:0.41, turbo:true, qtext:'Soft film grain and gentle handheld sway.', negOn:true, neg:'blurry hands', h3Style:'A quiet indie film.'}, takes:[{id:'tDeck', t:1, state:'done', prompt:'H3 Deck take', pieces:[], imgs:[], vids:[], auds:[], follow:[]}],
    lib:[{id:'Lmia', kind:'char', name:'Mia', stand:'woman', desc:'red hair', pics:['mPic'], keep:'exact', what:''}, {id:'Lpip', kind:'char', name:'Pip', stand:'cat girl', desc:'an anthro cat with orange fur', pics:['mPic'], keep:'exact', what:'', art:'3d'}, {id:'Lfrk', kind:'attr', name:'Freckles', stand:'', desc:'light freckles', pics:[], keep:'exact', what:''}, {id:'Lglow', kind:'lora', name:'Glow', stand:'', desc:'', pics:[], keep:'exact', what:'soft glow light', loras:[{name:'glow.safetensors', str:0.8}]}], media:{mPic:{id:'mPic', kind:'img', name:'mia.png', type:'image/png', w:180, h:180, thumb:'data:image/png;base64,' + PNG}, mOld:{id:'mOld', kind:'img', name:'old.png', type:'image/png'}}, up:{['mPic|' + R]:'h3deck/h3deck_mPic.png'}};
  await page.addInitScript(([deck, r]) => { if(!sessionStorage.getItem('init')){ localStorage.clear(); localStorage.setItem('h3deck', JSON.stringify(deck)); sessionStorage.setItem('init', '1'); } window.H3_PCS = [{name:'Render', url:r, on:true, speed:1}]; }, [DECK, R]);
  // the picture in IndexedDB (shared by both apps)
  await page.goto('http://127.0.0.1:8104/reel-5b1e7c94d2a0/');
  await page.waitForFunction(() => window.REEL && REEL.E() && REEL.E().ready(), null, {timeout:30000});
  await page.waitForTimeout(800);
  const eng = page.frames().find(f => /engine=1/.test(f.url()));
  const finish = async () => { await eng.evaluate(() => { H3.S.takes.forEach(t => { if(t.state!=='working') return; t.state = 'done'; t.pieces.forEach(p => { p.state = 'done'; p.file = {filename:t.name + '_p.webm', subfolder:'Output_Render/' + t.dir, type:'output'}; }); t.final = {filename:t.name + '.webm', subfolder:'Output_Render/' + t.dir, type:'output'}; if(t.up){ t.upStage = 'done'; } }); H3.saveNow(); });
    await page.evaluate(() => REEL.refresh()); await page.waitForTimeout(1500); };
  const graphs = () => sent.filter(x => x.g);
  await page.evaluate(() => { REEL.R().cast = ['Lmia']; });
  // two linked clips: a new shot, then a ➕ Next carry-on
  await page.evaluate(async () => { const E = REEL.E(); let r = await E.make({words:'Mia walks in', who:['Lmia'], secs:5, n:1}); const c = REEL.addClip(0, {kind:'new', words:'Mia walks in', who:['Lmia']}); REEL.addTakes(c, r.ids, {}, c.words); });
  await finish();
  await page.evaluate(async () => { const E = REEL.E(), P = REEL.clips()[0], r = await E.carry({take:P.pick, at:REEL.info(P.pick).secs || 5, words:'Mia cooks food', who:['Lmia'], secs:5, n:1}); const c = REEL.addClip(1, {kind:'next', words:'Mia cooks food', who:['Lmia']}); REEL.addTakes(c, r.ids, {after:P.pick}, c.words); });
  await finish();
  // clip 2's take has a LoRA of its own (glow): AFKJ Upscale leaves it out, ⬆ Upscale keeps it
  const t2 = await page.evaluate(() => REEL.clips()[1].pick);
  const sc0 = await eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id); t.loras = [{name:'glow.safetensors', str:0.7, words:'', style:true}]; if(t.h3){ t.h3.scene = '2d'; t.h3.style = ''; t.h3.quality = true; } H3.saveNow(); return !!t.h3; }, t2);
  ok(sc0, 'the clip is made the H3 way (has its own style settings), set to ✏ 2D anime');
  const keyOf = l => page.evaluate(l => REEL.E().models().find(x => x.label===l).key, l), look = (l, at) => keyOf(l).then(k => page.evaluate(([k, at]) => REEL.E().setLook({model:k, finAt:at}), [k, at]));
  await page.evaluate(() => { REEL.go(1); REEL.refresh(); }); await page.waitForTimeout(600);
  // ⚙ on one model: not offered; an earlier My duo pick falls back to MiniMax and says so
  await look('MiniMax only (H3 Reference)', 0.5); await page.evaluate(() => { REEL.S().upHm = 'duo'; });
  await page.click('#upOne'); await page.waitForTimeout(300);
  ok(await page.evaluate(() => !document.querySelector('#upHm [data-hm="duo"]') && document.querySelector('#upHm .on').dataset.hm==='minimax' && document.querySelector('.hmN').textContent==='MiniMax'), '⚙ on one model: My duo is not offered, MiniMax is used');
  await page.click('[data-close]'); await page.waitForTimeout(200);
  const graph = async () => { const n0 = sent.filter(x => x.g).length; await page.click('#upN [data-v="1"]'); await page.click('#upGo'); await page.waitForTimeout(6000);
    const id = await page.evaluate(() => REEL.clips()[1].takes.slice(-1)[0]), up = await eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id); return {up:t.up, run:t.upRun, stage:t.upStage, err:t.upErr}; }, id);
    const g = (sent.filter(x => x.g).slice(n0)[0] || {}).g || {}, ref = v => v && g[v[0]];
    const sas = Object.values(g).filter(n => n.class_type==='SamplerCustomAdvanced').map(s => { let m = ref(ref(s.inputs.guider).inputs.model); const los = [], cn = []; while(m && m.class_type!=='UNETLoader'){ if(m.class_type==='LoraLoaderModelOnly') los.push(m.inputs.lora_name); if(m.class_type==='MiniMaxH3FunControlNetApply') cn.push(1); m = ref(m.inputs.model); }
      return {noise:ref(s.inputs.noise).class_type, sig:ref(s.inputs.sigmas).inputs.sigmas, unet:m && m.inputs.unet_name, los, cn:cn.length, smp:ref(s.inputs.sampler).inputs.sampler_name, lat:(ref(s.inputs.latent_image) || {}).class_type, cond:JSON.stringify(ref(s.inputs.guider).inputs.conditioning), stg:(s._meta || {}).stg}; });
    const sv = Object.values(g).find(n => n.class_type==='MiniMaxH3MotionContextSaveLatent'); return {id, up, sas, dw:nodes(g, 'DWPreprocessor').length, saves:sv && sv.inputs.latent && (g[sv.inputs.latent[0]]._meta || {}).stg, pr:Object.values(g).map(n => n.inputs.prompt).filter(x => typeof x==='string').join('|')}; };
  const num = s => s.split(',').map(Number);
  // TriPRISM → H3 Reference at 5/8, Strong 0.9
  await look('TriPRISM → H3 Reference finish', 0.625); await page.click('#upOne'); await page.waitForTimeout(300);
  const ui = await page.evaluate(() => ({on:document.querySelector('#upHm .on').dataset.hm, n:document.querySelector('.hmN').textContent, d:document.querySelector('.hmD').hidden, t:document.querySelector('.hmD').textContent}));
  ok(ui.on==='duo' && /^TriPRISM 63% → MiniMax 3[78]%$/.test(ui.n) && !ui.d && ui.t.includes(ui.n), '⚙ on a duo: 🔀 My duo is there with its models and split ' + JSON.stringify(ui));
  if(process.env.SHOT) await page.screenshot({path:process.env.SHOT});
  await page.click('#upHm [data-hm="minimax"]'); ok(await page.evaluate(() => document.querySelector('.hmD').hidden && document.querySelector('.hmN').textContent==='MiniMax'), 'picking MiniMax hides the duo line'); await page.click('#upHm [data-hm="duo"]');
  await page.click('#upLv [data-v="0.9"]');
  let x = await graph(), [A, B] = x.sas;
  ok(x.sas.length===2 && /TriPRISM/.test(A.unet) && /ref2va_pruned/.test(B.unet), 'TriPRISM first, then vanilla H3 Reference ' + JSON.stringify(x.sas));
  { const a = num(A.sig), b = num(B.sig), t = s => s / (12 - 11 * s), all = a.concat(b.slice(1));
    ok(a[0]===0.9 && a[a.length - 1]===b[0] && b[b.length - 1]===0 && all.every((v, i) => !i || v < all[i - 1]), 'one unbroken way down from 0.9 to 0, handed over at the same noise level ' + A.sig + ' | ' + B.sig);
    ok(Math.abs((t(0.9) - t(b[0])) / t(0.9) - 0.625) < 0.01, 'the first model does 62.5% of the pass'); 
    ok(a.length - 1===3 && b.length - 1===4, 'each in its own step size (TriPRISM 3, MiniMax 4)'); }
  ok(A.noise==='RandomNoise' && B.noise==='DisableNoise' && B.lat==='SamplerCustomAdvanced' && A.smp==='res_multistep' && B.smp==='res_multistep' && A.cond===B.cond, 'the second takes over the first\'s latent, no new noise, same prompt, pictures and context');
  ok(A.los.includes('glow.safetensors') && B.los.includes('glow.safetensors') && !B.los.some(n => /turbo/.test(n)), 'the clip\'s LoRA is on both models');
  ok(x.saves==='MiniMax', 'the finished latent (not the half-done one) is what the next clip carries on from ' + x.saves);
  const sl = await eng.evaluate(r => [H3.stepLine(r, {pn:Object.keys(r.stg).find(k => r.stg[k]==='MiniMax'), v:1, max:4}, true)], x.up.run); ok(sl[0]==='MiniMax 4/7', 'progress counts both as one run ' + sl);
  // LoRAs kept to one half, 🦴 acting on both, → Turbo finish
  await eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id); t.loras = [{name:'glow.safetensors', str:0.7, words:'', style:true, first:true}, {name:'AFKJ Final.safetensors', str:1, words:'', style:true, fin2:true}]; H3.saveNow(); }, t2);
  await look('PRISM PIKA → MiniMax Turbo finish', 0.5); await page.evaluate(() => { REEL.S().upAct = true; REEL.clips()[1].pick = REEL.clips()[1].takes[0]; REEL.refresh(); }); await page.waitForTimeout(400); await page.click('#upOne'); await page.waitForTimeout(300);
  x = await graph(); [A, B] = x.sas;
  ok(x.sas.length===2 && /prismPIKA/.test(A.unet) && /ref2va_pruned/.test(B.unet) && B.los.some(n => /ref2v_turbo/.test(n)) && !A.los.some(n => /turbo/.test(n)) && B.stg==='MiniMax Turbo', 'PIKA → MiniMax Turbo: turbo LoRA on the finisher only ' + JSON.stringify(x.sas));
  ok(A.los.includes('glow.safetensors') && !B.los.includes('glow.safetensors') && B.los.includes('AFKJ Final.safetensors') && !A.los.includes('AFKJ Final.safetensors'), 'a LoRA set to one half stays on that half');
  ok(A.cn > 0 && A.cn===B.cn && x.dw===1, '🦴 the acting steers both models, read once ' + JSON.stringify([A.cn, B.cn, x.dw]));
  await page.evaluate(() => { REEL.S().upAct = false; });
  // the split at both ends and every strength stays a clean way down
  const bad = await eng.evaluate(() => { const out = []; for(const d of [0.3, 0.45, 0.6, 0.75, 0.9, 0.95, 1]) for(let j = 1; j < 8; j++) for(const [na, nb] of [[8, 8], [8, 20], [20, 8], [20, 20]]){ const [a, b] = H3.sigDuo(d, j / 8, na, nb).map(s => s.split(',').map(Number)), all = a.concat(b.slice(1)); if(a[0]!==d || a[a.length - 1]!==b[0] || b[b.length - 1]!==0 || all.some((v, i) => !(v >= 0) || (i && v >= all[i - 1]))) out.push([d, j, na, nb, a, b]); } return out; });
  ok(!bad.length, 'every strength × split × pair steps cleanly down ' + JSON.stringify(bad.slice(0, 2)));
  // the older-style ⚙ picks (→ PIKA / → TriPRISM finish) and faces
  for(const [l, re] of [['H3 Reference → PIKA finish', /prismPIKA/], ['H3 Reference → TriPRISM finish', /TriPRISM/]]){ await look(l, 0.5); const d = await eng.evaluate(k => H3.upDuo('duo:' + k + '@0.5'), await keyOf(l)); ok(d.a && /ref2va/.test(d.a.unet) && d.a.van && d.a.n===20 && re.test(d.b.unet) && d.b.n===8, l + ' resolves ' + JSON.stringify(d)); }
  ok((await eng.evaluate(() => H3.upDuo('duo:nope#d=gone@0.5'))).err && (await eng.evaluate(() => H3.upDuo('minimax')))===null, 'a missing model says so; other picks are untouched');
  // single-model upscales unchanged
  await page.evaluate(() => { REEL.S().upHm = 'minimax'; }); await page.click('#upOne'); await page.waitForTimeout(300); x = await graph();
  ok(x.sas.length===1 && /ref2va_pruned/.test(x.sas[0].unet) && num(x.sas[0].sig).length - 1===9 && !x.up.up.fin && !x.up.run, 'MiniMax alone is as before (9 steps at 0.9) ' + JSON.stringify(x.sas));
  await br.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
