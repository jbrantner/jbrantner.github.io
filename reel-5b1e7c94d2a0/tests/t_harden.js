// 🧵 Reel hardening 2026-12-03: restyled options and their neighbours (loose sides, 🧵 Then blend, sizes). Fake PCs.
// Run: CLIP=<a ~5 s video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_harden.js   (from the repo root)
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
const OTHER = ['MiniMaxH3ImageToVideo','MiniMaxH3FunControlNetApply','RepeatImageBatch','ColorMatch','ConditioningSetTimestepRange','ConditioningCombine','MiniMaxH3ReferenceToVideo','NAGGuiderMiniMaxH3','CLIPTextEncode','MiniMaxH3MotionContextTrim','MiniMaxH3MotionContextSaveLatent','MiniMaxH3MotionContextLoadLatent','MiniMaxH3AddGuide','MMH3FitReferences','RenderDeckH3Join',
  'LoadImage','LoadVideo','BasicGuider','BasicScheduler','KSamplerSelect','RandomNoise','SamplerCustomAdvanced','VAEDecodeTiled','VAEDecodeAudio','CreateVideo','SaveVideo','ConcatenateVideo','GetVideoComponents','ImageScale',
  'BboxDetectorSEGS','UltralyticsDetectorProvider','SplitSigmas','DisableNoise','SegsToCombinedMask','MaskToImage','PreviewImage','Video Slice','ImageFromBatch','TrimAudioDuration','VAEEncode','LTXVSeparateAVLatent','LTXVConcatAVLatent','ManualSigmas'];
const nodes = (g, t) => Object.values(g).filter(n => n.class_type===t);
(async () => {
  const root = path.join(__dirname, '..', '..'); const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream'}); r.end(b); }); }).listen(8075);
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
  await page.goto('http://127.0.0.1:8075/reel-5b1e7c94d2a0/');
  await page.waitForFunction(() => window.REEL && REEL.E() && REEL.E().ready(), null, {timeout:30000});
  await page.waitForTimeout(800);
  const eng = page.frames().find(f => /engine=1/.test(f.url()));
  const finish = async () => { await eng.evaluate(() => { H3.S.takes.forEach(t => { if(t.state!=='working') return; t.state = 'done'; t.pieces.forEach(p => { p.state = 'done'; p.file = {filename:t.name + '_p.webm', subfolder:'Output_Render/' + t.dir, type:'output'}; }); t.final = {filename:t.name + '.webm', subfolder:'Output_Render/' + t.dir, type:'output'}; if(t.up){ t.upStage = 'done'; } }); H3.saveNow(); });
    await page.evaluate(() => REEL.refresh()); await page.waitForTimeout(1500); };
  const graphs = () => sent.filter(x => x.g);
  await page.evaluate(() => { REEL.R().cast = ['Lmia']; });
  // three linked clips: a new shot, then two ➕ Next carry-ons
  await page.evaluate(async () => { const E = REEL.E(); let r = await E.make({words:'Mia walks in', who:['Lmia'], secs:5, n:1}); const c = REEL.addClip(0, {kind:'new', words:'Mia walks in', who:['Lmia']}); REEL.addTakes(c, r.ids, {}, c.words); });
  await finish();
  for(const k of [1, 2]){ await page.evaluate(async k => { const E = REEL.E(), P = REEL.clips()[k - 1], r = await E.carry({take:P.pick, at:REEL.info(P.pick).secs || 5, words:'Mia keeps walking ' + k, who:['Lmia'], secs:5, n:1}); const c = REEL.addClip(k, {kind:'next', words:'Mia keeps walking ' + k, who:['Lmia']}); REEL.addTakes(c, r.ids, {after:P.pick}, c.words); }, k); await finish(); }
  const st = () => page.evaluate(() => { const cs = REEL.clips(); return cs.map((c, i) => ({pick:c.pick, n:c.takes.length, m:(c.meta || {})[c.pick] || {}, jump:REEL.seamJumps(cs, i)})); });
  let S0 = await st(); ok(S0.length===3 && S0.every(x => !x.jump), 'three linked clips, no ⚠ (' + JSON.stringify(S0.map(x => x.jump)) + ')');
  // 🧬 All new restyle of clip 2 with ⛓: tied to clip 1, loose into clip 3, 🧵 Then blend on by default
  await page.evaluate(() => REEL.go(1)); await page.waitForTimeout(400);
  await page.click('#editBtn'); await page.waitForTimeout(400); await page.click('#edM [data-m="restyle"]'); await page.waitForTimeout(300);
  ok(await page.evaluate(() => !document.querySelector('#edRsBW').hidden && document.querySelector('#edRsB').checked && /into clip 3$/.test(document.querySelector('#edRsBL').textContent)), 'All new with ⛓: the sheet offers 🧵 Then blend it into clip 3, on by default');
  await page.click('#edRsLv [data-v="0.75"]'); await page.waitForTimeout(200);
  ok(await page.evaluate(() => /into clip 3$/.test(document.querySelector('#edRsBL').textContent) && !document.querySelector('#edRsCW').hidden), 'a partial restyle of a standard clip carries on with ⛓ too, so it only blends into clip 3');
  await page.click('#edRsC'); await page.waitForTimeout(150);
  ok(await page.evaluate(() => /clips 1 and 3$/.test(document.querySelector('#edRsBL').textContent)), 'with ⛓ off it offers to blend into clips 1 and 3 (both its ends are redrawn)');
  await page.click('#edRsC'); await page.waitForTimeout(150);
  await page.click('#edRsLv [data-v="1"]'); await page.waitForTimeout(200);
  await page.fill('#edRsW', 'Mia walks on, watercolour'); await page.click('#edRs [data-n="2"]');
  await page.click('#edRsGo'); await page.waitForTimeout(6000);
  let S1 = await st(); const rsIds = await page.evaluate(() => { const c = REEL.clips()[1]; return c.takes.slice(1); });
  const m1 = await page.evaluate(ids => { const c = REEL.clips()[1]; return ids.map(id => c.meta[id]); }, rsIds);
  ok(rsIds.length===2 && m1.every(m => m.restyle && !m.before && m.after===S0[0].pick && m.loose && m.loose.sides.join()==='N' && m.rsBlend && m.rsBlend.N===true && m.rsBlend.P===false), 'restyled options are tied to clip 1 only (after = its option, no before), loose into clip 3, asked to blend into it (' + JSON.stringify(m1) + ')');
  await finish(); await page.evaluate(id => { const c = REEL.clips()[1]; c.pick = id; REEL.refresh(); }, rsIds[0]); await page.waitForTimeout(300); S1 = await st();
  ok(S1[1].m.restyle && !S1[1].jump && S1[2].jump, 'once one is picked, the ⚠ shows on clip 3 and not clip 2 (' + JSON.stringify(S1.map(x => x.jump)) + ')');
  await page.evaluate(() => REEL.go(1)); await page.waitForTimeout(600);
  ok(await page.evaluate(() => !!document.querySelector('#warnPair') && /restyle/.test(document.querySelector('#warnBox').textContent)), 'clip 2 says its restyle may jump into the clip after, with 🧵 Blend the join');
  const g0 = graphs().length; await page.evaluate(() => REEL.rsBlendTick(REEL.R())); await page.waitForTimeout(3000);
  const pr = await page.evaluate(() => (REEL.R().pairs || []).filter(z => z.rs).map(z => ({state:z.state, clips:z.bounds.map(b => REEL.clips().findIndex(c => c.id===b.clip))})));
  ok(pr.length===1 && pr[0].clips.join()==='1,2' && graphs().length > g0, 'the 🧵 blend into clip 3 is sent by itself (' + JSON.stringify(pr) + ')');
  const sis = await page.evaluate(ids => { const c = REEL.clips()[1]; return ids.map(id => [id===c.pick, c.meta[id].rsBlend || null]); }, rsIds);
  ok(sis.some(([p, b]) => p && b && b.N==='sent') && sis.some(([p, b]) => !p && !b), 'the sister option stops asking, so tapping it sends nothing (' + JSON.stringify(sis) + ')');
  await page.evaluate(() => REEL.rsBlendTick(REEL.R())); await page.waitForTimeout(1500);
  ok(await page.evaluate(() => (REEL.R().pairs || []).filter(z => z.rs).length)===1, 'nothing more is sent while it blends');
  await finish(); await page.evaluate(() => REEL.R().pairs.forEach(() => REEL.pairTick())); await page.waitForTimeout(800);
  const S2 = await st(); ok(S2.every(x => !x.jump) && S2[1].m.seam && S2[2].m.seam && !S2[1].m.rsBlend, 'blended: both clips pick the blended stretch, no ⚠ left (' + JSON.stringify(S2.map(x => [x.jump, !!x.m.seam, x.m.rsBlend || null])) + ')');
  // ⛓ a Medium restyle of a standard clip after a standard clip carries on from it (the same-size chained ✨ pass), like ⬆ Upscale
  await page.evaluate(() => { REEL.go(1); REEL.refresh(); }); await page.waitForTimeout(400);
  await page.click('#editBtn'); await page.waitForTimeout(400); await page.click('#edM [data-m="restyle"]'); await page.waitForTimeout(300);
  await page.click('#edRsLv [data-v="0.75"]'); await page.waitForTimeout(200);
  ok(await page.evaluate(() => !document.querySelector('#edRsCW').hidden && document.querySelector('#edRsC').checked && /clip 3$/.test(document.querySelector('#edRsBL').textContent)), 'a partial restyle of a standard clip shows ⛓ Carry on (on), so it only blends into clip 3');
  await page.click('#edRs [data-n="1"]'); const P0 = await page.evaluate(() => REEL.clips()[0].pick), c1 = await page.evaluate(() => { const c = REEL.clips()[1]; return {pick:c.pick, in:c.in || 0, out:c.out}; });
  const gq = graphs().length, b6 = await eng.evaluate(() => H3.S.takes.map(t => t.id)); await page.click('#edRsGo'); await page.waitForTimeout(6000);
  const ct = await eng.evaluate(b0 => { const t = H3.S.takes.find(x => !b0.includes(x.id) && x.up); if(!t) return null; const G = H3.upGraph(t, H3.PC[t.pc].oi, {}).g, cls = Object.values(G).map(n => n.class_type);
    return {scale:t.up.scale, crop:!!t.up.crop, part:!!t.up.part, prev:t.up.chain && t.up.chain.prev, vid:!!(t.up.chain && t.up.chain.vid), mc:cls.includes('MiniMaxH3MotionContext'), lu:cls.includes('MinimaxH3LatentUpscaler3D'), w:t.w, w0:H3.S.takes.find(x => x.id===t.redo.src).w, a:t.redo.a, b:t.redo.b, Fout:t.redo.Fout}; }, b6);
  ok(ct && ct.scale===1 && ct.crop && !ct.part && ct.prev===P0 && ct.vid && ct.mc && !ct.lu && ct.w===ct.w0, 'it carries on from clip 1 through Motion Context at its own size, no upscaler (' + JSON.stringify(ct) + ')');
  ok(ct && ct.Fout===ct.b - ct.a, 'only this clip\'s own frames come out');
  const mc = await page.evaluate(() => { const c = REEL.clips()[1], id = c.takes[c.takes.length - 1]; return Object.assign({id}, c.meta[id]); });
  ok(mc.after===P0 && mc.upCtx===P0 && mc.loose.sides.join()==='N' && mc.rsBlend && mc.rsBlend.P===false && mc.rsBlend.N===true && mc.trim.in===0, 'its option is tied to clip 1, only loose into clip 3 (' + JSON.stringify(mc) + ')');
  await finish(); await page.evaluate(id => { const c = REEL.clips()[1]; c.pick = id; c.in = 0; c.out = null; REEL.refresh(); }, mc.id); await page.waitForTimeout(400);
  const S6 = await st(); ok(!S6[1].jump && S6[2].jump, 'no ⚠ from clip 1, ⚠ into clip 3 until it blends (' + JSON.stringify(S6.map(x => x.jump)) + ')');
  await page.evaluate(() => REEL.rsBlendTick(REEL.R())); await page.waitForTimeout(3000); await finish(); await page.evaluate(() => REEL.pairTick()); await page.waitForTimeout(800);
  ok((await st()).every(x => !x.jump), 'after its blend into clip 3, no ⚠ anywhere');
  // 🧬 Medium restyle of clip 2: loose both sides, never ✨ upscaled again, blends clip 1 side first, then clip 3
  await page.evaluate(() => { const c = REEL.clips()[1]; c.meta[c.pick].fin = true; c.meta[c.pick].src = c.takes[0]; REEL.refresh(); }); // (as if it were ⬆ upscaled)
  await page.evaluate(() => { const cs = REEL.clips(); [0, 2].forEach(i => { const c = cs[i]; c.meta[c.pick] = Object.assign({}, c.meta[c.pick], {fin:true}); }); });
  await page.evaluate(() => REEL.go(1)); await page.waitForTimeout(400);
  await page.click('#editBtn'); await page.waitForTimeout(400); await page.click('#edM [data-m="restyle"]'); await page.waitForTimeout(300);
  await page.click('#edRsLv [data-v="0.75"]'); await page.waitForTimeout(200); await page.click('#edRs [data-n="1"]');
  const pk0 = await page.evaluate(() => REEL.clips()[1].pick); await page.click('#edRsGo'); await page.waitForTimeout(6000);
  const mp = await page.evaluate(p0 => { const c = REEL.clips()[1], id = c.takes[c.takes.length - 1]; return Object.assign({id}, c.meta[id]); }, pk0);
  ok(mp.restyle===pk0 && mp.rsDen===0.75 && mp.fin===true && !mp.upAfter && !mp.after && !mp.before && !mp.upCtx && mp.loose.sides.join()==='P,N' && mp.rsBlend.P===true && mp.rsBlend.N===true, 'a partial restyle of an ⬆ clip stays ⬆, is not ✨ upscaled again, is loose on both sides, blends both (' + JSON.stringify(mp) + ')');
  await finish(); await page.evaluate(id => { const c = REEL.clips()[1]; c.pick = id; REEL.refresh(); }, mp.id); await page.waitForTimeout(500);
  await page.evaluate(() => REEL.upAfterTick()); await page.waitForTimeout(1500);
  ok(await page.evaluate(id => REEL.clips()[1].takes.filter(t => (REEL.clips()[1].meta[t] || {}).src===id).length===0, mp.id), 'no second ✨ upscale was sent for it');
  const S3 = await st(); ok(S3[1].jump && S3[2].jump, 'the ⚠ shows on both of its joins (' + JSON.stringify(S3.map(x => x.jump)) + ')');
  await page.evaluate(() => REEL.rsBlendTick(REEL.R())); await page.waitForTimeout(3000);
  let pr2 = await page.evaluate(() => (REEL.R().pairs || []).filter(z => z.rs && z.state==='run').map(z => z.bounds.map(b => REEL.clips().findIndex(c => c.id===b.clip)).join()));
  ok(pr2.length===1 && pr2[0]==='0,1', 'the clip-before side goes first, on its own (' + JSON.stringify(pr2) + ')');
  await finish(); await page.evaluate(() => REEL.pairTick()); await page.waitForTimeout(800);
  await page.evaluate(() => REEL.rsBlendTick(REEL.R())); await page.waitForTimeout(3000);
  pr2 = await page.evaluate(() => (REEL.R().pairs || []).filter(z => z.rs && z.state==='run').map(z => z.bounds.map(b => REEL.clips().findIndex(c => c.id===b.clip)).join()));
  ok(pr2.length===1 && pr2[0]==='1,2', 'then the clip-after side, from the newly blended option (' + JSON.stringify(pr2) + ')');
  await finish(); await page.evaluate(() => REEL.pairTick()); await page.waitForTimeout(800);
  const S4 = await st(); ok(S4.every(x => !x.jump) && !S4[1].m.rsBlend && !S4[1].m.loose, 'both joins blended, nothing loose or pending (' + JSON.stringify(S4.map(x => [x.jump, x.m.loose || null, x.m.rsBlend || null])) + ')');
  ok(S4[0].m.fin && S4[1].m.fin && S4[2].m.fin, 'all three stay ⬆ (every blend was drawn at ⬆ size)');
  // sizes that don't match: a blend into an ⬆ clip from a standard one comes back small, and says so
  await page.evaluate(() => { const c = REEL.clips()[0]; c.meta[c.pick] = Object.assign({}, c.meta[c.pick], {fin:false}); delete c.meta[c.pick].src; REEL.refresh(); });
  await page.evaluate(() => REEL.pairSheet(0)); await page.waitForTimeout(500);
  ok(await page.evaluate(() => /isn't/.test((document.querySelector('.sheet .warn') || document.querySelector('.warn') || {}).textContent || '')), 'the 🧵 sheet warns when one clip is ⬆ and the other isn\'t');
  await page.click('#prGo'); await page.waitForTimeout(3000); await finish(); await page.evaluate(() => REEL.pairTick()); await page.waitForTimeout(800);
  const S5 = await st(); ok(!S5[0].m.fin && S5[1].m.fin===false, 'the ⬆ clip\'s blended stretch is drawn at the standard clip\'s size, so it isn\'t marked ⬆ (' + JSON.stringify(S5.map(x => x.m.fin)) + ')');
  // the auto-blend skips clips of different sizes and says so
  await page.evaluate(() => { const c = REEL.clips()[1]; c.meta[c.pick] = Object.assign({}, c.meta[c.pick], {fin:false, rsBlend:{k:'x', P:false, N:true}}); const n = REEL.clips()[2]; n.meta[n.pick] = Object.assign({}, n.meta[n.pick], {fin:true}); });
  const np = await page.evaluate(() => (REEL.R().pairs || []).length); await page.evaluate(() => REEL.rsBlendTick(REEL.R())); await page.waitForTimeout(1500);
  ok(await page.evaluate(np => (REEL.R().pairs || []).length===np && !REEL.clips()[1].meta[REEL.clips()[1].pick].rsBlend, np), 'an auto-blend between an ⬆ and a standard clip isn\'t sent (it says why)');
  // ⬆ Upscale this option on a middle clip whose clip after is ⬆: only the clip's own stretch is redrawn, then 🧵 into the clip after
  await page.evaluate(() => { const cs = REEL.clips(); cs.forEach(c => { c.meta[c.pick] = Object.assign({}, c.meta[c.pick], {fin:true}); delete c.meta[c.pick].rsBlend; delete c.meta[c.pick].src; delete c.meta[c.pick].loose; }); cs[1].in = 0; cs[1].out = 3; REEL.R().pairs = []; REEL.go(1); REEL.refresh(); });
  await page.evaluate(() => { const E = REEL.E(); if(!E.__f){ E.__f = E.final; window.__FIN = []; E.final = o => { window.__FIN.push(JSON.parse(JSON.stringify(o.clips))); return E.__f(o); }; } }); await page.waitForTimeout(600);
  const tr2 = await page.evaluate(() => { const c = REEL.clips()[1]; return {in:c.in || 0, out:c.out, secs:REEL.info(c.pick).secs, m:c.meta[c.pick]}; });
  await page.click('#upOne'); await page.waitForTimeout(500);
  ok(await page.evaluate(() => !!document.querySelector('#upB') && document.querySelector('#upB').checked), '⬆ Upscale this option offers 🧵 Then blend it into clip 3 (already ⬆), on by default');
  await page.click('#upN [data-v="1"]').catch(() => {}); await page.click('#upGo'); await page.waitForTimeout(5000);
  const fin = await page.evaluate(() => window.__FIN.slice(-1)[0]);
  ok(fin && fin[0] && (tr2.out == null || Math.abs(fin[0].b - tr2.out) < 0.01) && fin[0].b < tr2.secs - 0.5 === (tr2.out != null && tr2.out < tr2.secs - 0.5), 'the ✨ pass redraws only up to the clip\'s end, not the whole joined video (' + JSON.stringify({fin:fin && fin[0] && {a:fin[0].a, b:fin[0].b}, tr2:{in:tr2.in, out:tr2.out, secs:tr2.secs}}) + ')');
  const um = await page.evaluate(() => { const c = REEL.clips()[1], id = c.takes[c.takes.length - 1]; return Object.assign({id}, c.meta[id]); });
  ok(um.fin && um.rsBlend && um.rsBlend.N===true && um.loose && um.loose.sides.join()==='N' && !um.before && um.trim && um.trim.out==null, 'the ⬆ option asks to blend into clip 3 and says it may jump there until then (' + JSON.stringify(um) + ')');
  await eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id); Object.assign(t, {state:'done', upErr:'', upStage:'done', final:{filename:t.name + '.webm', subfolder:'Output_Render/' + t.dir, type:'output'}}); H3.saveNow(); }, um.id); // (the fake PC has no latent upscaler node)
  await finish(); await page.evaluate(id => { const c = REEL.clips()[1]; c.pick = id; c.in = 0; c.out = null; REEL.refresh(); }, um.id); await page.waitForTimeout(400);
  await page.evaluate(() => REEL.rsBlendTick(REEL.R())); await page.waitForTimeout(3000);
  const pr3 = await page.evaluate(() => (REEL.R().pairs || []).filter(z => z.rs && z.state==='run').map(z => z.bounds.map(b => REEL.clips().findIndex(c => c.id===b.clip)).join()));
  ok(pr3.length===1 && pr3[0]==='1,2', 'once done and in use, the join into clip 3 is 🧵 blended (' + JSON.stringify(pr3) + ')');
  await finish(); await page.evaluate(() => REEL.pairTick()); await page.waitForTimeout(800);
  // 🧠 a render that runs out of GPU memory: freed + sent again with smaller decode tiles, by itself
  const oid = await page.evaluate(async () => { const r = await REEL.E().make({words:'Mia sits', who:['Lmia'], secs:5, n:1}); return r.ids[0]; });
  await page.waitForTimeout(1500);
  const pid1 = await eng.evaluate(id => H3.S.takes.find(t => t.id===id).pieces[0].pid, oid); OOM.add(pid1);
  for(let k = 0; k < 30; k++){ await page.waitForTimeout(1000); const pid = await eng.evaluate(id => (H3.S.takes.find(t => t.id===id).pieces[0] || {}).pid, oid); if(pid && pid!==pid1) break; }
  const ot = await eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id); return {oom:t.oomTry, state:t.state, pid:t.pieces[0].pid, err:t.pieces[0].err}; }, oid);
  const og = (sent.filter(x => x.pid===ot.pid)[0] || {}).g || {}, dt = nodes(og, 'VAEDecodeTiled').map(n => n.inputs.tile_size);
  ok(ot.oom===1 && ot.state==='working' && ot.pid!==pid1 && dt.length && dt.every(x => x===256), 'an out-of-memory render goes again by itself, decoding in smaller tiles (' + JSON.stringify(Object.assign(ot, {dt})) + ')');
  // round 3: a 🧵 blend of clips 1-2 doesn't put a false ⚠ on clip 3 (made from clip 2's option before the blend)
  await finish(); await page.evaluate(() => { const cs = REEL.clips(); cs.forEach(c => { c.pick = c.takes[0]; c.in = 0; c.out = null; Object.values(c.meta).forEach(m => { delete m.rsBlend; }); }); REEL.R().pairs = []; REEL.go(0); REEL.refresh(); }); await page.waitForTimeout(500);
  ok(await page.evaluate(() => { const cs = REEL.clips(); return !REEL.seamJumps(cs, 1) && !REEL.seamJumps(cs, 2); }), 'back on the originals: no ⚠');
  await page.evaluate(() => REEL.pairSheet(0)); await page.waitForTimeout(400); await page.click('#prGo'); await page.waitForTimeout(3000);
  await finish(); await page.evaluate(() => REEL.pairTick()); await page.waitForTimeout(800);
  ok(await page.evaluate(() => { const cs = REEL.clips(); return !!cs[1].meta[cs[1].pick].seam && !REEL.seamJumps(cs, 1) && !REEL.seamJumps(cs, 2); }), 'after 🧵 blending clips 1 and 2, clip 3 shows no ⚠ (clip 2\'s end is untouched)');
  // ✕ stops a 🧵 blend from Reel
  await page.evaluate(() => { REEL.go(1); REEL.pairSheet(1); }); await page.waitForTimeout(400); await page.click('#prGo'); await page.waitForTimeout(3000);
  await page.evaluate(() => REEL.go(1)); await page.waitForTimeout(800);
  const sj = await page.evaluate(() => (document.querySelector('[data-sjx]') || {}).dataset ? document.querySelector('[data-sjx]').dataset.sjx : null);
  ok(!!sj, 'a 🧵 blend card has ✕');
  if(sj){ await page.click('[data-sjx="' + sj + '"]'); await page.waitForTimeout(200); await page.click('[data-sjx="' + sj + '"]'); await page.waitForTimeout(1200); }
  ok(await page.evaluate(id => { const z = (REEL.R().pairs || []).find(q => q.id===id); return !!z && z.state==='failed' && z.stopped && !document.querySelector('[data-sj="' + id + '"]'); }, sj), '✕ twice stops it: the card goes, the clips keep what they had');
  // a clip moved while its blend runs: the blend is left out
  await page.evaluate(() => { REEL.go(0); REEL.pairSheet(0); }); await page.waitForTimeout(400); await page.click('#prGo'); await page.waitForTimeout(3000);
  const pk = await page.evaluate(() => REEL.clips().map(c => c.pick)); await page.evaluate(() => { const cs = REEL.clips(); const [c] = cs.splice(1, 1); cs.push(c); });
  await finish(); await page.evaluate(() => REEL.pairTick()); await page.waitForTimeout(800);
  ok(await page.evaluate(pk => { const z = REEL.R().pairs.slice(-1)[0]; const cs = REEL.clips(); return z.state==='failed' && cs[0].pick===pk[0] && cs[2].pick===pk[1]; }, pk), 'a clip moved while it blended: the blend is left out, the clips keep their picks');
  // 🛡 a delete queued while its PC was off never runs once the take is back (on the list, or on a Reel clip)
  { const d0 = dels.length, pid = await page.evaluate(() => REEL.clips()[0].pick);
    const r = await eng.evaluate(async pid => { const t = H3.S.takes.find(x => x.id===pid); const e = {id:t.id, pc:t.pc, dir:(typeof outDir==='function' ? outDir(t) : t.dir), files:[{filename:'x.mp4', subfolder:t.dir}], at:Date.now(), tries:0, next:0};
      localStorage.setItem('h3reel_drop', JSON.stringify([e])); await dropRun(); const q1 = JSON.parse(localStorage.getItem('h3reel_drop') || '[]').length;
      const keep = H3.S.takes; H3.S.takes = keep.filter(x => x!==t); localStorage.setItem('h3reel_drop', JSON.stringify([e])); await dropRun(); H3.S.takes = keep;
      return {id:t.id, q1, typ:typeof dropRun}; }, pid);
    const used = await page.evaluate(id => window.ReelUses(id), r.id);
    ok(r.typ==='function' && used && dels.length===d0, 'a waiting delete of a take that is back in use (on the list, or on a Reel clip) is dropped, nothing deleted (' + JSON.stringify({r, used, dels}) + ')');
    await eng.evaluate(async () => { localStorage.setItem('h3reel_drop', JSON.stringify([{id:'tNobody', pc:H3.S.takes[0].pc, dir:'H3Deck/h3_nobody', files:[{filename:'n.mp4', subfolder:'H3Deck/h3_nobody'}], at:Date.now(), tries:0, next:0}])); await dropRun(); });
    ok(dels.length===d0 + 1, 'a take nobody uses is still deleted (' + (dels.length - d0) + ')'); }
  // 🗑 a job whose starting video was deleted says so, instead of ComfyUI's "LoadVideo: file - Invalid video file"
  { BADVID = 1; const e = await eng.evaluate(async r => { try{ await queueGraph(r, {g:{1:{class_type:'LoadVideo', inputs:{file:'Output_Main\\H3Deck\\h3_202612021859_j6p5/piece_01_00001_.mp4 [output]'}}, 2:{class_type:'SaveVideo', inputs:{filename_prefix:'H3Deck/x'}}}}); return 'sent'; }catch(err){ return err.message; } }, R);
    ok(/^Video deleted: h3_202612021859_j6p5\/piece_01_00001_\.mp4 is no longer on Render\. Pick another option/.test(e), 'a deleted starting video is named in the error (' + e + ')'); BADVID = 0; }
  // 🧠 a ✨ pass that ran out of GPU memory goes again with one reference picture (the sampler ran out, not the decode)
  { const r = await eng.evaluate(() => { const t = H3.S.takes.find(x => x.up && x.state==='done' && regenRefsOn(x, pcOf(x.pc).oi)) || H3.S.takes.find(x => x.up); if(!t) return {none:true}; const oi = pcOf(t.pc).oi, names = {}, im0 = t.upImgs; const one = (t.imgs || [])[0] || upRefs(t)[0]; if(one) t.upImgs = [0, 1, 2, 3].map(k => Object.assign({}, one, {id:(one.id || 'm') + '_' + k}));
      const all = upRefs(t); all.forEach(r => names[r.id] = 'n_' + r.id + '.png'); const cnt = G => Object.values(G.g).filter(n => n.class_type==='LoadImage').length;
      const sc0 = t.up.scale, w0 = t.w, h0 = t.h; t.up.scale = 1.5; t.w = 640; t.h = 640; const big = upRefSet(t, oi).length; t.up.scale = 1; const same = upRefSet(t, oi).length; t.up.scale = sc0; t.w = w0; t.h = h0; const a = upRefSet(t, oi).length, g0 = cnt(upGraph(t, oi, names)); t.oomTry = 1; const b = upRefSet(t, oi).length, g1 = cnt(upGraph(t, oi, names)); delete t.oomTry; t.upImgs = im0; return {a, b, g0, g1, all:all.length, big, same}; });
    ok(!r.none && r.big===2 && r.same===r.all && r.all > 2 && r.b===1 && r.g1 < r.g0, 'a ✨ upscale sends 2 reference pictures (same-size passes all of theirs); after running out of memory it goes again with one (' + JSON.stringify(r) + ')'); }
  await br.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
