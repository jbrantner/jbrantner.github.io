// 🎭 Face pass on each option (2026-12-03, Jordan: "put the face pass where it zooms into the face and inpaints as an option for generating a video"):
// a switch in ✍ New shot / ➕ Next / ↻ Redo; each finished option gets its zoomed face pass, the fixed one goes right after it and is used. Fake PCs.
// Run: CLIP=<a ~5 s video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_genfaces.js   (from the repo root)
const { chromium } = require('playwright');
const path = require('path'), http = require('http'), fs = require('fs');
const R = 'http://render.test', CLIP = process.env.CLIP;
if(!CLIP || !fs.existsSync(CLIP)){ console.log('set CLIP to a short video'); process.exit(2); }
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if(!c) fails++; };
const SCHEMA = {
  UNETLoader:{input:{required:{unet_name:[['DaSiWa-MiniMaxH3-Hybrid-Turbo-V2.safetensors', 'DaSiWa-MiniMaxH3-Hybrid-V2.safetensors', 'minimax_h3_ref2va_pruned_int8_convrot.safetensors', 'singularityV2X10eros_prismPIKA.safetensors']], weight_dtype:[['default']]}}},
  MinimaxH3LatentUpscaler3D:{input:{required:{model_name:[['minimax_h3_latent_upscaler_3d_bf16.safetensors']]}}},
  LoraLoaderModelOnly:{input:{required:{lora_name:[['minimax_h3_ref2v_turbo_4step.safetensors', 'glow.safetensors', 'open_regenerate_h3_ref2va.safetensors']], strength_model:['FLOAT', {default:1}]}}},
  MiniMaxH3MotionContext:{input:{required:{}, optional:{context_frames:['IMAGE'], context_latent:['LATENT'], audio_vae:['VAE'], context_audio:['AUDIO']}}},
  CLIPLoader:{input:{required:{clip_name:[['minimax_h3_text_encoder.safetensors']], type:[['minimax']], device:[['default']]}}},
  VAELoader:{input:{required:{vae_name:[['minimax_h3_video_vae_fp16.safetensors', 'minimax_h3_audio_vae.safetensors']]}}},
  ImageBatch:{input:{required:{image1:['IMAGE'], image2:['IMAGE']}}},
  CheckpointLoaderSimple:{input:{required:{ckpt_name:[['sam3.1_multiplex_fp16.safetensors']]}}},
};
const OTHER = ['MiniMaxH3MotionContext','ColorMatch','ConditioningSetTimestepRange','ConditioningCombine','MiniMaxH3ReferenceToVideo','NAGGuiderMiniMaxH3','CLIPTextEncode','MiniMaxH3MotionContextTrim','MiniMaxH3MotionContextSaveLatent','MiniMaxH3MotionContextLoadLatent','MiniMaxH3AddGuide','MMH3FitReferences','RenderDeckH3Join',
  'LoadImage','LoadVideo','BasicGuider','BasicScheduler','KSamplerSelect','RandomNoise','SamplerCustomAdvanced','VAEDecodeTiled','VAEDecodeAudio','CreateVideo','SaveVideo','ConcatenateVideo','GetVideoComponents','ImageScale',
  'BboxDetectorSEGS','UltralyticsDetectorProvider','SplitSigmas','DisableNoise','SegsToCombinedMask','MaskToImage','PreviewImage','Video Slice','ImageFromBatch','TrimAudioDuration','VAEEncode','LTXVSeparateAVLatent','LTXVConcatAVLatent','ManualSigmas','SAM3_Detect','SAM3_VideoTrack','SAM3_TrackToMask','SAM3_TrackPreview','GrowMask','GrowMaskWithBlur','ReverseImageBatch','BatchCropFromMask','BatchUncrop','RepeatImageBatch','ImageToMask','ImageBlur','ImageCompositeMasked','MiniMaxH3ImageToVideo'];
const nodes = (g, t) => Object.values(g).filter(n => n.class_type===t);
(async () => {
  const root = path.join(__dirname, '..', '..'); const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream'}); r.end(b); }); }).listen(8053);
  const br = await chromium.launch(), ctx = await br.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2}), page = await ctx.newPage();
  page.on('pageerror', e => { console.log('PAGE ERROR', e.message); fails++; });
  const sent = [], faces = [];
  const MASK = (() => { const zlib = require('zlib'), W = 64, rows = []; for(let y = 0; y < W; y++){ const r = Buffer.alloc(W + 1); for(let x = 0; x < W; x++) r[x + 1] = (x >= 20 && x <= 35 && y >= 4 && y <= 19) ? 255 : 0; rows.push(r); }
    const crc = b => { let c, t = []; for(let n = 0; n < 256; n++){ c = n; for(let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } c = 0xffffffff; for(const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const ch = (ty, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
    const h = Buffer.alloc(13); h.writeUInt32BE(W, 0); h.writeUInt32BE(W, 4); h[8] = 8; h[9] = 0;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', h), ch('IDAT', zlib.deflateSync(Buffer.concat(rows))), ch('IEND', Buffer.alloc(0))]); })();
  const exps = [], fid = [], FAPI = path.join(process.env.FAPI_DIR || '', 'package');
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
    if(p.startsWith('/history/')){ const id = p.slice(9), s = sent.find(x => x.pid===id);
      if(s && s.g && Object.values(s.g).some(n => n.class_type==='SAM3_TrackToMask') && !Object.values(s.g).some(n => /MiniMax/.test(n.class_type))){ const out = {}; Object.keys(s.g).filter(k => s.g[k].class_type==='PreviewImage').forEach(k => out[k] = {images:[{filename:'fid' + k + '.png', subfolder:'', type:'temp'}]}); fid.push(s.g); return J({[id]:{status:{completed:true, status_str:'success'}, outputs:out}}); } if(s && s.g && Object.values(s.g).some(n => n.class_type==='SAM3_TrackPreview')){ const pv = Object.keys(s.g).find(k => s.g[k].class_type==='SAM3_TrackPreview'); return J({[id]:{status:{completed:true, status_str:'success'}, outputs:{[pv]:{images:[{filename:'scan.webm', subfolder:'', type:'temp'}]}}}}); } return J({}); }
    if(p.startsWith('/history')) return J({});
    return rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}); };
  await page.route(R + '/**', fake); await page.route('http://main.test/**', fake);
  // H3 Deck's own save: a Library character and its picture, one take of its own, the PCs
  const PNG = fs.readFileSync(path.join(root, 'reel-5b1e7c94d2a0', 'icon-violet-180.png')).toString('base64');
  const DECK = {pcs:[{name:'Render', url:R, on:true, speed:1}], f:{model:'', aspect:'16:9', mp:0.41, turbo:true, qtext:'Soft film grain and gentle handheld sway.', negOn:true, neg:'blurry hands', h3Style:'A quiet indie film.'}, takes:[{id:'tDeck', t:1, state:'done', prompt:'H3 Deck take', pieces:[], imgs:[], vids:[], auds:[], follow:[]}],
    lib:[{id:'Lmia', kind:'char', name:'Mia', stand:'woman', desc:'red hair', pics:['mPic'], keep:'exact', what:''}, {id:'Lpip', kind:'char', name:'Pip', stand:'cat girl', desc:'an anthro cat with orange fur', pics:['mPic'], keep:'exact', what:'', art:'3d'}, {id:'Lfrk', kind:'attr', name:'Freckles', stand:'', desc:'light freckles', pics:[], keep:'exact', what:''}, {id:'Lglow', kind:'lora', name:'Glow', stand:'', desc:'', pics:[], keep:'exact', what:'soft glow light', loras:[{name:'glow.safetensors', str:0.8}]}], media:{mPic:{id:'mPic', kind:'img', name:'mia.png', type:'image/png', w:180, h:180, thumb:'data:image/png;base64,' + PNG}, mOld:{id:'mOld', kind:'img', name:'old.png', type:'image/png'}}, up:{['mPic|' + R]:'h3deck/h3deck_mPic.png'}};
  await page.addInitScript(() => { if(/realfapi/.test(location.search)) return; const P = []; window.FAPI_CALLS = P; window.REEL_FAPI = {TinyFaceDetectorOptions:function(){}, detectSingleFace:src => ({withFaceLandmarks:() => ({withFaceDescriptor:async () => { P.push(src.tagName); return {descriptor:new Float32Array(128).fill(src.tagName==='CANVAS' ? 0.5 : 0.51)}; }})})}; });
  await page.addInitScript(([deck, r]) => { if(!sessionStorage.getItem('init')){ localStorage.clear(); localStorage.setItem('h3deck', JSON.stringify(deck)); sessionStorage.setItem('init', '1'); } window.H3_PCS = [{name:'Render', url:r, on:true, speed:1}]; }, [DECK, R]);
  // the picture in IndexedDB (shared by both apps)
  await page.goto('http://127.0.0.1:8053/reel-5b1e7c94d2a0/');
  await page.waitForFunction(() => window.REEL && REEL.E() && REEL.E().ready(), null, {timeout:30000});
  await page.waitForTimeout(800);
  const eng = page.frames().find(f => /engine=1/.test(f.url()));
  ok(!!eng, 'H3 Deck runs hidden as the engine');
  const iso = await eng.evaluate(() => ({key:Object.keys(localStorage), deckTakes:H3.S.takes.length, lib:H3.S.lib.map(L => L.name), media:Object.keys(H3.S.media), tab:H3.S.tab, films:!!document.querySelector('#filmTab iframe')}));
  ok(iso.deckTakes===0 && iso.lib.join()==='Mia,Pip,Freckles,Glow' && iso.media.join()==='mPic' && iso.tab==='lib' && !iso.films, 'the engine has its own takes (none of H3 Deck\'s), H3 Deck\'s Library and only its pictures, and no Films frame (' + JSON.stringify(iso) + ')');
  ok(await page.evaluate(() => /Make your first clip/.test(document.querySelector('#vmsg').textContent)), 'an empty reel asks for the first clip');
  const finish = async () => { await eng.evaluate(() => { H3.S.takes.forEach(t => { if(t.state!=='working' && !(t.up && !t.final)) return; /* (the fake PC has no latent upscaler: a ✨ pass counts as done) */ t.state = 'done'; t.pieces.forEach(p => { p.state = 'done'; p.file = {filename:t.name + '_p.webm', subfolder:'Output_Render/' + t.dir, type:'output'}; }); if(t.up){ t.upStage = 'done'; t.upErr = ''; } t.upPid = null; t.final = {filename:t.name + '.webm', subfolder:'Output_Render/' + t.dir, type:'output'}; }); H3.saveNow(); });
    await page.evaluate(() => REEL.refresh()); await page.waitForTimeout(1200); };
  const tick = async () => { for(let k = 0; k < 2; k++){ await page.evaluate(() => REEL.ufxTick()); await page.waitForTimeout(1500); } }; // (find the faces, then match them and send the face pass)
  const T = () => eng.evaluate(() => H3.S.takes.map(t => ({id:t.id, state:t.state, scale:t.up ? t.up.scale : 0, faces:t.up && t.up.faces || null, zoom:t.up && t.up.zoom, den:t.up ? t.up.den : 0, src:t.redo ? t.redo.src : '', vid:t.up && t.up.chain && t.up.chain.vid ? t.up.chain.vid.f.filename : '', fin:t.final ? t.final.filename : ''})));

  const gtick = async () => { for(let k = 0; k < 3; k++){ await page.evaluate(() => REEL.ufxTick(null, 'gfx')); await page.waitForTimeout(1500); } };
  await page.evaluate(() => { REEL.R().cast = ['Lmia']; });
  // ✍ New shot: the switch is there, off
  await page.click('[data-act="make"]'); await page.waitForTimeout(200);
  ok(await page.evaluate(() => !!document.querySelector('#gfxOn') && !document.querySelector('#gfxOn').checked && document.querySelector('#gfxB').hidden), '✍ New shot has a 🎭 Face pass on each option switch (off)');
  await page.check('#gfxOn'); await page.waitForTimeout(100);
  ok(await page.evaluate(() => !document.querySelector('#gfxB').hidden && document.querySelectorAll('#gfxS button').length===3 && /zoomed in/.test(document.querySelector('#gfxN').textContent) && /PRISM PIKA/.test(document.querySelector('#gfxN').textContent) && !/Nobody/.test(document.querySelector('#gfxN').textContent)), 'turned on: strength chips and a note (model named, Mia has pictures)');
  await page.click('#gfxS [data-v="0.6"]');
  await page.fill('#mkW', 'Mia waves at the camera'); await page.click('#nSeg [data-n="2"]'); await page.click('#mkGo'); await page.waitForTimeout(2000);
  let g = await page.evaluate(() => REEL.R().gfx && REEL.R().gfx.items.map(x => ({st:x.st, ppl:x.ppl, fb:x.fb, den:x.fx0})));
  ok(g && g.length===2 && g.every(x => x.st==='up' && x.ppl[0]==='Lmia' && x.fb && x.fb[0].obj===0 && x.den===0.6), 'both options wait for their face pass (Mia, Medium) (' + JSON.stringify(g) + ')');
  let t = await T(); ok(!t.some(x => x.faces), 'nothing is sent before the options are done');
  await gtick(); t = await T(); ok(!t.some(x => x.faces), 'still nothing while they render');
  const o0 = await page.evaluate(() => REEL.clips()[0].takes.slice());
  await finish(); await gtick(); t = await T();
  let fx = t.filter(x => x.faces);
  ok(fid.length===2 && fx.length===2 && fx.every(x => x.zoom===true && x.den===0.6 && x.scale===1 && x.faces[0].obj===0) && o0.every(id => fx.some(x => x.src===id)), 'once done, each option gets its faces found and a zoomed, same-size face pass at Medium (' + JSON.stringify(fx) + ')');
  let c0 = await page.evaluate(() => { const c = REEL.clips()[0]; return {takes:c.takes, pick:c.pick, m:c.takes.map(id => c.meta[id] || {})}; });
  ok(c0.takes.length===4 && c0.takes[0]===o0[0] && c0.takes[2]===o0[1] && c0.m[1].faces && c0.m[1].same===o0[0] && c0.m[3].same===o0[1] && c0.pick===c0.takes[1], 'while it renders, each fixed option sits right after its own and the clip uses the fixed one (' + JSON.stringify(c0) + ')');
  // (2026-12-04, Jordan: "they're all standard def but I see one as upscaled") a rendering face pass reads 🎭 Face pass, never ⬆
  await eng.evaluate(() => H3.S.takes.filter(t => t.up && t.up.faces).forEach(t => { t.state = 'working'; t.upStage = 'running'; }));
  await page.evaluate(() => REEL.refresh()); await page.waitForTimeout(300);
  const lab = await page.evaluate(() => [...document.querySelectorAll('#opts .optGrid > .opt .st')].map(e => e.textContent));
  ok(lab.length===2 && lab.every(x => /🎭 Face pass/.test(x) && !/⬆/.test(x)), 'a rendering face pass of a standard option says 🎭 Face pass, not ⬆ (' + JSON.stringify(lab) + ')');
  const lab2 = await page.evaluate(() => { const c = REEL.clips()[0], id = c.takes[1], up = {state:'working', step:'⬆ 3/8', big:true}; c.meta.zz = Object.assign({}, c.meta[id], {fin:true, src:id});
    const r = [stepTxt(c, id, up), stepTxt(c, 'zz', up), stepTxt(c, 'zz', {step:'⬆', big:false}), stepTxt(c, 'q', {step:'waiting'})]; delete c.meta.zz; return r; });
  ok(lab2[0]==='🎭 Face pass 3/8' && lab2[1]==='⬆ Upscale 3/8' && lab2[2]==='✨ Redraw' && lab2[3]==='waiting', 'labels: an upscale of a face-fixed option is ⬆ Upscale, a same-size pass ✨ Redraw (' + JSON.stringify(lab2) + ')');
  // thumbnails that couldn't be made are never saved as given up, and are tried again
  const th = await page.evaluate(() => { TH['zz@0.1'] = 'v'; saveTh(); const saved = LZ.get('h3reel_th') || ''; return {saved:/zz@0\.1/.test(saved), gone:!('zz@0.1' in TH)}; });
  ok(!th.saved && th.gone, "a thumbnail that couldn't be made isn't saved as given up (" + JSON.stringify(th) + ')');
  // ⏱ takes waiting in a PC's line: each counts only what's ahead of it
  const tl = await eng.evaluate(() => { const u = 'http://render.test', P = pcOf(u), q0 = P.queue; const mk = (id, est) => ({id, pc:u, state:'working', pieces:[{state:'queued', pid:'q' + id, est}]});
    const ts = [mk('a', 600), mk('b', 600), mk('c', 600)]; S.takes.push(...ts);
    P.queue = {queue_running:[[0, 'other']], queue_pending:[[3, 'qc'], [1, 'qa'], [2, 'qb']]};
    const r = ts.map(t => timeLeft(t)); S.takes = S.takes.filter(t => !ts.includes(t)); P.queue = q0; return r; });
  ok(tl[0]==='about 15 min left' && tl[1]==='about 25 min left' && tl[2]==='about 35 min left', 'waiting takes each count only the jobs ahead of them (' + JSON.stringify(tl) + ')');
  await finish(); await gtick();
  g = await page.evaluate(() => REEL.R().gfx.items.map(x => x.st)); ok(g.join()==='done,done' && !(await page.evaluate(() => REEL.gfxBusy(REEL.R()))), 'all done (' + g + ')');
  { const sw = await page.evaluate(([a, b]) => { const c = REEL.clips()[0]; return {takes:c.takes, pick:c.pick, fx:c.takes.map(id => !!(c.meta[id] || {}).faces), same:c.takes.map(id => (c.meta[id] || {}).same)}; }, o0);
    const gone = await eng.evaluate(ids => ids.map(id => !!H3.S.takes.find(t => t.id===id)), o0);
    ok(sw.takes.length===2 && sw.fx.join()==='true,true' && sw.same[0]===o0[0] && sw.same[1]===o0[1] && sw.pick===sw.takes[0] && gone.join()==='false,false', 'done: each fixed option took its original\'s place (2 options, as asked), and the originals are deleted (' + JSON.stringify({sw, gone}) + ')'); }
  // ➕ Next remembers it on, and carries on from the face-fixed option
  await page.evaluate(() => REEL.go(0)); await page.waitForTimeout(300);
  await page.evaluate(() => document.querySelector('[data-act="next"]') ? document.querySelector('[data-act="next"]').click() : REEL.go(0)); await page.waitForTimeout(300);
  if(!(await page.evaluate(() => !!document.querySelector('#nxW')))){ await page.click('#nextBtn').catch(() => {}); await page.waitForTimeout(300); }
  ok(await page.evaluate(() => !!document.querySelector('#gfxOn') && document.querySelector('#gfxOn').checked), '➕ Next has the switch, remembered on');
  const pk1 = await page.evaluate(() => REEL.clips()[0].pick);
  await page.fill('#nxW', 'Mia sits down'); await page.click('#nSeg [data-n="1"]'); await page.click('#nxGo'); await page.waitForTimeout(2000);
  const cr = await eng.evaluate(() => H3.S.takes.slice(-1)[0]); 
  await finish(); await gtick(); t = await T(); fx = t.filter(x => x.faces);
  const c1 = await page.evaluate(() => { const c = REEL.clips()[1]; return {n:c.takes.length, fx:!!c.meta[c.pick].faces}; });
  ok(fx.length===3 && c1.n===2 && c1.fx, "the ➕ Next option gets its face pass too and is used (" + JSON.stringify(c1) + ')');
  // ↻ Redo with it turned off: no face pass
  await finish(); await gtick();
  await page.evaluate(() => REEL.go(1)); await page.waitForTimeout(300);
  await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => /Redo/.test(x.textContent) && x.offsetParent); if(b) b.click(); }); await page.waitForTimeout(300);
  ok(await page.evaluate(() => !!document.querySelector('#rdW') && document.querySelector('#gfxOn').checked), '↻ Redo has the switch too');
  await page.uncheck('#gfxOn'); await page.click('#nSeg [data-n="1"]'); await page.click('#rdGo'); await page.waitForTimeout(2000); await finish(); await gtick(); t = await T();
  ok(t.filter(x => x.faces).length===3 && await page.evaluate(() => REEL.R().gfx.items.length===1 || REEL.R().gfx.items.every(x => x.st==='done')), 'turned off, the new option gets no face pass');
  // nobody with Library pictures: told, no face pass
  const nb = await page.evaluate(() => { const S = REEL.S(); S.genFx = true; const r = REEL.R(), c = REEL.clips()[1]; r.cast = []; const w = c.who; c.who = []; c.words = 'A cat walks by'; const tw = Object.assign({}, c.tw); Object.keys(c.tw).forEach(k => c.tw[k] = 'A cat walks by'); const before = r.gfx.items.length; REEL.gfxAdd(c, ['zz']); const after = r.gfx.items.length; c.who = w; c.tw = tw; r.cast = ['Lmia']; return before===after; });
  ok(nb, 'with nobody from the Library in the clip, no face pass is queued');
  // ⏳ something carrying on from the original while its face pass finishes: the swap waits until that's done
  { await page.evaluate(() => { REEL.S().genFx = true; }); const c = await page.evaluate(() => REEL.clips().length);
    await page.evaluate(async () => { const c = REEL.clips()[1], x = await REEL.E().carry({take:REEL.clips()[0].pick, at:4, words:'Mia sits down', who:['Lmia'], secs:5, n:1}); if(!x.ids) throw new Error('carry: ' + JSON.stringify(x)); REEL.addTakes(c, x.ids, {}, 'Mia sits down'); REEL.gfxAdd(c, x.ids); });
    await page.waitForTimeout(1500); await finish(); await gtick();
    const orig = await page.evaluate(() => REEL.R().gfx.items.slice(-1)[0].up);
    // a ➕ Next from the original, still rendering
    await page.evaluate(async o => { const c = REEL.clips()[1], x = await REEL.E().carry({take:o, at:4, words:'She stands', who:['Lmia'], secs:3, n:1}); const nc = REEL.addClip(2, {kind:'next', words:'She stands', who:['Lmia']}); REEL.addTakes(nc, x.ids, {after:o}, 'She stands'); }, orig);
    await page.waitForTimeout(1500);
    await eng.evaluate(o => { H3.S.takes.forEach(t => { if(t.up && t.up.faces && t.state==='working'){ t.state = 'done'; t.pieces.forEach(p => { p.state = 'done'; p.file = {filename:t.name + '_p.webm', subfolder:'Output_Render/' + t.dir, type:'output'}; }); t.upStage = 'done'; t.upErr = ''; t.upPid = null; t.final = {filename:t.name + '.webm', subfolder:'Output_Render/' + t.dir, type:'output'}; } }); H3.saveNow(); }, orig);
    await page.evaluate(() => REEL.refresh()); await page.waitForTimeout(800); await gtick();
    const h = await page.evaluate(o => ({st:REEL.R().gfx.items.slice(-1)[0].st, has:REEL.clips()[1].takes.includes(o)}), orig);
    ok(h.st==='fx' && h.has, 'while ➕ Next still renders from the original, the original is kept (' + JSON.stringify(h) + ')');
    await finish(); await gtick();
    const h2 = await page.evaluate(o => ({st:REEL.R().gfx.items.slice(-1)[0].st, has:REEL.clips()[1].takes.includes(o)}), orig);
    ok(h2.st==='done' && !h2.has, 'once it is done, the fixed one replaces the original (' + JSON.stringify(h2) + ')'); }
  // ✕ a failed face pass: the original stays and the failed one goes
  { await page.evaluate(async () => { const c = REEL.clips()[1], x = await REEL.E().carry({take:REEL.clips()[0].pick, at:4, words:'Mia sits down', who:['Lmia'], secs:5, n:1}); if(!x.ids) throw new Error('carry: ' + JSON.stringify(x)); REEL.addTakes(c, x.ids, {}, 'Mia sits down'); REEL.gfxAdd(c, x.ids); });
    await page.waitForTimeout(1500); await finish(); await gtick();
    const it = await page.evaluate(() => REEL.R().gfx.items.slice(-1)[0]);
    await eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id); t.state = 'failed'; H3.saveNow(); }, it.fx); await page.evaluate(() => REEL.refresh()); await page.waitForTimeout(500); await gtick();
    const f = await page.evaluate(([u, x]) => { const c = REEL.clips()[1]; return {u:c.takes.includes(u), x:c.takes.includes(x)}; }, [it.up, it.fx]);
    ok(f.u && !f.x, 'a failed face pass is dropped and the original option stays (' + JSON.stringify(f) + ')'); }
  await br.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
