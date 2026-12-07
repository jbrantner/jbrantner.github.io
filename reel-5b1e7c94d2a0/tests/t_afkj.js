// ⬆ AFKJ Upscale (2026-12-04, settings changed 2026-12-07): one tap = one MiniMax vanilla ✨ pass, Medium 0.75 (4 steps), AFKJ Final 1.0 + the AFKJ MiniMax LoRA 1.0 only,
// new seed each time; ⬆ Upscale stays customizable. 🎬 AFK render (2026-12-07): the ✍ New clip sheet filled in with her AFK clip's settings. Fake PCs.
// Run: CLIP=<a ~5 s video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_afkj.js   (from the repo root)
const { chromium } = require('playwright');
const path = require('path'), http = require('http'), fs = require('fs');
const R = 'http://render.test', CLIP = process.env.CLIP;
if(!CLIP || !fs.existsSync(CLIP)){ console.log('set CLIP to a short video'); process.exit(2); }
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if(!c) fails++; };
const SCHEMA = {
  UNETLoader:{input:{required:{unet_name:[['DaSiWa-MiniMaxH3-Hybrid-Turbo-V2.safetensors', 'DaSiWa-MiniMaxH3-Hybrid-V2.safetensors', 'minimax_h3_ref2va_pruned_int8_convrot.safetensors', 'singularityV2X10eros_prismPIKA.safetensors']], weight_dtype:[['default']]}}},
  LoraLoaderModelOnly:{input:{required:{lora_name:[['minimax_h3_ref2v_turbo_4step.safetensors', 'glow.safetensors', 'AFKJ Final.safetensors', 'afkj-style-minimax-h3-base-epoch-10.safetensors']], strength_model:['FLOAT', {default:1}]}}},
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
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream'}); r.end(b); }); }).listen(8091);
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
  await page.goto('http://127.0.0.1:8091/reel-5b1e7c94d2a0/');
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
  // her ⬆ Upscale picks are something else, to show AFKJ doesn't use them or change them
  await page.evaluate(() => { REEL.go(1); REEL.refresh(); }); await page.waitForTimeout(600);
  ok(await page.evaluate(() => !!document.querySelector('#upOne') && !!document.querySelector('#upAfkj') && document.querySelector('#upAfkj').previousElementSibling.id==='upOne'), '⬆ AFKJ Upscale sits right next to ⬆ Upscale');
  const G = id => eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id); const g = Object.values(H3.upGraph(t, H3.PC[t.pc].oi, {}).g), C = c => g.filter(n => n.class_type===c), sg = (C('ManualSigmas')[0] || {inputs:{}}).inputs.sigmas || '';
    return {unet:C('UNETLoader').map(n => n.inputs.unet_name), loras:C('LoraLoaderModelOnly').map(n => n.inputs.lora_name + '@' + (+n.inputs.strength_model)), sig:String(sg), steps:String(sg).split(',').length - 1, act:C('DWPreprocessor').length + C('MiniMaxH3FunControlNetApply').length, pr:g.filter(n => n.inputs && typeof (n.inputs.prompt || n.inputs.text)==='string').map(n => n.inputs.prompt || n.inputs.text).join(' | '), look:t.up.look, mc:C('MiniMaxH3MotionContext').length, seed:t.seed}; }, id);
  const newest = (k = 1) => page.evaluate(k => REEL.clips()[1].takes.slice(-k), k);
  // her own ⬆ Upscale picks first: PIKA, Medium, 2 at a time
  await page.click('#upOne'); await page.waitForTimeout(400); await page.click('#upHm [data-hm="pika"]'); await page.click('#upLv [data-v="0.75"]'); await page.click('#upN [data-v="2"]'); await page.click('[data-close]'); await page.waitForTimeout(300);
  const k0 = await page.evaluate(() => REEL.clips()[1].takes.length);
  await page.click('#upAfkj'); await page.waitForTimeout(3000);
  ok(await page.evaluate(k0 => REEL.clips()[1].takes.length===k0 + 1, k0), 'one tap sends one ✨ pass (one new option)');
  const [id1] = await newest(), d1 = await G(id1);
  ok(d1.unet.length===1 && /minimax_h3_ref2va/.test(d1.unet[0]), 'MiniMax vanilla H3 Reference does the pass (' + JSON.stringify(d1.unet) + ')');
  ok(JSON.stringify(d1.loras)==='["AFKJ Final.safetensors@1","afkj-style-minimax-h3-base-epoch-10.safetensors@1"]', 'AFKJ Final 1.0 + the AFKJ MiniMax LoRA 1.0 only: no clip LoRA, no Regenerate LoRA (' + JSON.stringify(d1.loras) + ')');
  ok(d1.sig==='0.7500, 0.6792, 0.5714, 0.3871, 0.0', 'Medium 0.75 on the vanilla curve, the exact sigmas of her 12:16 PM upscale (' + d1.sig + ')');
  ok(/disney pixar style, disney pixar style\./i.test(d1.pr), 'both LoRAs\' words "disney pixar style" go in, as in her upscale (' + (d1.pr.match(/\[0s[^\]]*\][^|]{0,80}/) || [''])[0] + ')');
  ok(d1.act===0, 'no 🦴 keep-the-acting');
  ok(d1.mc >= 1, 'carries on from the clip before, as ⬆ Upscale does (motion context)');
  const um = await page.evaluate(id => REEL.clips()[1].meta[id], id1);
  ok(um.fin && um.upTag==='AFKJ' && um.upCtx, 'the option is ⬆, tagged AFKJ, carried on from clip 1 (' + JSON.stringify({fin:um.fin, tag:um.upTag, ctx:!!um.upCtx}) + ')');
  ok(await page.evaluate(id => REEL.stepTxt ? /AFKJ Upscale/.test(REEL.stepTxt(REEL.clips()[1], id, {step:'⬆ 2/9', big:true})) : true, id1), 'its rendering card reads ⬆ AFKJ Upscale');
  await page.click('#upAfkj'); await page.waitForTimeout(3000);
  const [id2] = await newest(), d2 = await G(id2);
  ok(id2!==id1 && d2.seed!==d1.seed && JSON.stringify(Object.assign({}, d2, {seed:0}))===JSON.stringify(Object.assign({}, d1, {seed:0})), 'a second tap: same settings, new seed (' + d1.seed + ' → ' + d2.seed + ')');
  // ⬆ Upscale is still customizable and kept her picks
  await page.click('#upOne'); await page.waitForTimeout(400);
  ok(await page.evaluate(() => document.querySelector('#upHm .on').dataset.hm==='pika' && document.querySelector('#upLv .on').dataset.v==='0.75' && document.querySelector('#upN .on').dataset.v==='2'), '⬆ Upscale still shows her own picks (PIKA, Medium, 2)');
  const k1 = await page.evaluate(() => REEL.clips()[1].takes.length); await page.click('#upGo'); await page.waitForTimeout(5000);
  const nn = await newest(2), d3 = await G(nn[1]);
  ok(await page.evaluate(k1 => REEL.clips()[1].takes.length===k1 + 2, k1) && /prism/i.test(d3.unet[0]) && d3.loras.some(l => /^glow/.test(l)) && !d3.loras.some(l => /afkj/.test(l)) && /^0\.75/.test(d3.sig), '⬆ Upscale sends its own settings (2 × PIKA, Medium, the clip\'s own LoRA) (' + JSON.stringify(d3) + ')');
  // 🎨 style: the ✨ pass keeps the clip's own style and quality words; ⬆ Upscale can pick another style for one upscale
  const P2D = 'soft painterly 2D illustration, like a modern', PIX = 'in Disney Pixar style', QW = (await G(id1)).pr;
  ok(QW.includes(P2D) && !QW.includes(PIX), 'AFKJ Upscale keeps the clip\'s own ✏ 2D anime style line (' + QW.slice(0, 200) + ')');
  await page.evaluate(() => { document.querySelector('[data-close]') && document.querySelector('[data-close]').click(); }); await page.waitForTimeout(300);
  await page.click('#upOne'); await page.waitForTimeout(400);
  const row = await page.evaluate(() => [...document.querySelectorAll('#upSc button')].map(b => (b.classList.contains('on') ? '*' : '') + b.textContent).join('|'));
  ok(/^\*Same as the clip \(✏ 2D anime\)\|/.test(row) && /✏ 2D Disney Pixar/.test(row) && /🎥 Realistic/.test(row) && !/\|✏ 2D anime\|/.test(row), '⬆ Upscale has a 🎨 Style row, on Same as the clip (' + row + ')');
  // ✏ Classic 2D feature (Jordan 2026-12-05, from Reel 11 clip 1): its own preset in every 🎨 row, ✏ 2D anime / ✏ 2D Disney Pixar unchanged
  { const A = await eng.evaluate(() => ({c:H3.ARTS['2dclassic'], p:H3.ARTS['2dpixar'].scene, d:H3.ARTS['2d'].scene}));
    ok(/✏ 2D Disney Pixar\|✏ Classic 2D feature\|/.test(row) && A.c && /^The target video is a classic hand-drawn 2D animated feature film/.test(A.c.scene) && /rosy blush/.test(A.c.scene) && !/high quality|masterpiece|detailed|sharp|professional|skin|breast|body/i.test(A.c.scene)
      && A.d==='The target video is a soft painterly 2D illustration, like a modern animated feature film: every person, object and place is drawn with clean thin line art, smooth cel-shaded gradients, stylized proportions, a muted natural palette and painted backgrounds.'
      && A.p===A.d.replace('illustration,', 'illustration in Disney Pixar style,'), '🎨 ✏ Classic 2D feature sits after ✏ 2D Disney Pixar with its own words, the others unchanged (' + JSON.stringify(A.c) + ')'); }
  await page.click('#upSc [data-sc="2dpixar"]'); await page.click('#upN [data-v="1"]'); await page.click('#upGo'); await page.waitForTimeout(4000);
  const [id4] = await newest(), d4 = await G(id4);
  ok(d4.pr.includes(PIX) && d4.look==='anime', 'picking ✏ 2D Disney Pixar writes the pass in that style (' + d4.pr.slice(0, 200) + ')');
  const qt = s => { const d = (s.split('detailed_description:')[1] || '').split('[Shot')[0]; return d.replace(/The target video is[^:]*:[^.]*\./, '').trim(); };
  ok(qt(QW) && qt(d4.pr)===qt(QW), 'the quality words stay the clip\'s own (' + qt(d4.pr) + ')');
  ok(await eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id); return t.h3.scene==='2d'; }, t2), 'the clip\'s own take keeps ✏ 2D anime');
  await page.click('#upOne'); await page.waitForTimeout(400);
  ok(await page.evaluate(() => document.querySelector('#upSc .on').dataset.sc===''), 'next time it starts on Same as the clip again');
  await page.click('#upSc [data-sc="real"]'); await page.click('#upGo'); await page.waitForTimeout(4000);
  const [id5] = await newest(), d5 = await G(id5); ok(!d5.pr.includes(P2D) && d5.look==='live', '🎥 Realistic drops the 2D line and uses the live-action ✨ recipe (' + d5.look + ')');
  // 🎬 AFK render: ➕ Next › 🎬 AFK render opens the ✍ sheet filled in with her AFK clip's settings
  await page.evaluate(() => { document.querySelectorAll('[data-close]').forEach(b => b.click()); REEL.go(1); REEL.refresh(); }); await page.waitForTimeout(500);
  await eng.evaluate(() => { H3.S.reelModel = H3.FAM_REF ? H3.FAM_REF() + '#v' : H3.S.reelModel; H3.S.reelAspect = '16:9'; H3.S.reelTz = 'fast'; H3.saveNow && H3.saveNow(); }).catch(() => {});
  await page.click('#nextBtn'); await page.waitForTimeout(400);
  ok(await page.evaluate(() => !!document.querySelector('#card [data-act="afk"]')), '➕ Next\'s sheet has 🎬 AFK render');
  await page.click('#card [data-act="afk"]'); await page.waitForTimeout(500);
  const sh = await page.evaluate(() => ({t:document.querySelector('#card h3 span').textContent, m:(document.querySelector('#pmM') || {}).value, tz:(document.querySelector('#pmTz .on') || {}).dataset, a:(document.querySelector('#pmA .on') || {}).dataset, z:(document.querySelector('#pmZ .on') || {}).dataset, real:(document.querySelector('#pmReal') || {}).checked,
    sc:(document.querySelector('.lsc .on') || {}).dataset, sl:[...document.querySelectorAll('.lsl .slr')].map(r => ({n:r.querySelector('[data-sn]').value, s:r.querySelector('[data-ss]').value, w:r.querySelector('[data-sw]').value, tw:(r.querySelector('.ltw .on') || {}).dataset})), len:(document.querySelector('#mkL') || {}).value}));
  ok(/AFK render/.test(sh.t) && /#z$/.test(sh.m) && sh.tz && sh.tz.tz==='clean' && sh.a && sh.a.a==='1:1' && sh.z && sh.z.z==='0' && sh.real===false && +sh.len===5, 'the sheet starts on ⚡ MiniMax Turbo, Clean, Square, Standard, no Realism LoRAs, 5 s (' + JSON.stringify(sh) + ')');
  ok(sh.sc && sh.sc.sc==='2d' && JSON.stringify(sh.sl.map(x => [x.n, +x.s, x.w, x.tw && x.tw.tp]))==='[["AFKJ Final.safetensors",1,"disney pixar style","a"],["afkj-style-minimax-h3-base-epoch-10.safetensors",0.8,"disney pixar style","b"]]', '🎨 ✏ 2D anime + AFKJ Final 1.0 first half, AFKJ MiniMax 0.8 last half (' + JSON.stringify(sh.sl) + ')');
  const g0 = graphs().length; await page.fill('#mkW', 'A woman dancing.'); await page.click('#nN [data-n="1"]').catch(() => page.click('#nSeg [data-n="1"]')); await page.click('#mkGo'); await page.waitForTimeout(4000);
  const lk = await page.evaluate(() => REEL.E().look());
  ok(/#z$/.test(lk.model) && lk.tz==='clean' && lk.aspect==='1:1' && lk.mp < 0.9 && !lk.boost, 'Render puts the picks into ⚙ (' + JSON.stringify({m:lk.model, tz:lk.tz, a:lk.aspect, mp:lk.mp, boost:lk.boost}) + ')');
  const mk = graphs().slice(g0).map(x => x.g).find(g => nodes(g, 'SamplerCustomAdvanced').length);
  if(!mk) ok(false, 'a render was sent'); else {
    const L = nodes(mk, 'LoraLoaderModelOnly').map(n => n.inputs.lora_name + '@' + (+n.inputs.strength_model)), U = nodes(mk, 'UNETLoader').map(n => n.inputs.unet_name), SC = nodes(mk, 'BasicScheduler').map(n => n.inputs.steps + '/' + n.inputs.scheduler), SP = nodes(mk, 'SplitSigmas').map(n => n.inputs.step), KS = nodes(mk, 'KSamplerSelect').map(n => n.inputs.sampler_name), RV = nodes(mk, 'MiniMaxH3ReferenceToVideo')[0] || nodes(mk, 'MiniMaxH3ImageToVideo')[0];
    ok(U.length===1 && /ref2va/.test(U[0]) && L.includes('minimax_h3_ref2v_turbo_4step.safetensors@0.7') && SC[0]==='6/simple' && KS.every(k => k==='res_multistep'), 'vanilla + turbo LoRA 0.7, 6 steps res_multistep/simple (' + JSON.stringify({U, L, SC, KS}) + ')');
    // AFKJ Final on the first SamplerCustomAdvanced (steps 1-3), the AFKJ MiniMax LoRA on the second (4-6), as in h3_202612071706_h2fd
    const smp = nodes(mk, 'SamplerCustomAdvanced'), chainOf = s => { const out = []; let m = mk[mk[s.inputs.guider[0]].inputs.model[0]]; for(let k = 0; m && k < 12; k++){ if(m.class_type==='LoraLoaderModelOnly') out.push(m.inputs.lora_name + '@' + (+m.inputs.strength_model)); m = m.inputs.model ? mk[m.inputs.model[0]] : null; } return out; };
    const c1 = smp.map(chainOf);
    ok(smp.length===2 && SP.every(x => x===3) && c1[0].includes('AFKJ Final.safetensors@1') && !c1[0].some(x => /afkj-style/.test(x)) && c1[1].includes('afkj-style-minimax-h3-base-epoch-10.safetensors@0.8') && !c1[1].some(x => /AFKJ Final/.test(x)), 'the two LoRAs take turns at step 3 of 6 (' + JSON.stringify(c1) + ')');
    ok(RV && RV.inputs.width===640 && RV.inputs.height===640 && /^disney pixar style, disney pixar style\./.test(RV.inputs.prompt) && /A woman dancing\./.test(RV.inputs.prompt), '640×640, both LoRAs\' words up front (' + (RV ? RV.inputs.width + 'x' + RV.inputs.height + ' ' + RV.inputs.prompt.slice(0, 120) : '') + ')');
    // (this test's H3 Deck form has its own Style words, "A quiet indie film.", which win over a 🎨 scene line; hers is empty, so her real clip got the ✏ 2D anime line)
    const tk = await eng.evaluate(() => H3.S.takes.filter(t => /woman dancing/.test(t.prompt || '')).map(t => ({sc:t.h3 && t.h3.scene, tw:(t.loras || []).map(l => l.name + ':' + JSON.stringify(l.tw))})));
    ok(tk.length===1 && tk[0].sc==='2d' && JSON.stringify(tk[0].tw)==='["AFKJ Final.safetensors:[0,0.5]","afkj-style-minimax-h3-base-epoch-10.safetensors:[0.5,1]"]', 'the take is ✏ 2D anime with the two timed LoRAs (' + JSON.stringify(tk) + ')'); }
  ok(await page.evaluate(() => REEL.clips().length===3 && REEL.clips()[2].kind==='new'), 'it lands as a new shot after the clip');
  await br.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
