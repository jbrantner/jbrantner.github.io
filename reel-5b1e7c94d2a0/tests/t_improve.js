// ✨ Improve my words (2026-12-08): the words box sends her rough words to the LLM on Render (Ollama :8443) with words-coach.md;
// 💬 lines and 🧩 chips go out as ⟦n⟧ and come back word for word; ✓ Use this / ↶ Undo / 💬 change notes; a carry-on drops a leading [1s-] tag;
// it waits while Render renders. Fake PCs + fake Ollama.
// Run: CLIP=<a ~5 s video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_improve.js   (from the repo root)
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
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream'}); r.end(b); }); }).listen(8093);
  const br = await chromium.launch(), ctx = await br.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2}), page = await ctx.newPage();
  page.on('pageerror', e => { console.log('PAGE ERROR', e.message); fails++; });
  const sent = [], faces = [];
  const MASK = (() => { const zlib = require('zlib'), W = 64, rows = []; for(let y = 0; y < W; y++){ const r = Buffer.alloc(W + 1); for(let x = 0; x < W; x++) r[x + 1] = (x >= 20 && x <= 35 && y >= 4 && y <= 19) ? 255 : 0; rows.push(r); }
    const crc = b => { let c, t = []; for(let n = 0; n < 256; n++){ c = n; for(let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } c = 0xffffffff; for(const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const ch = (ty, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
    const h = Buffer.alloc(13); h.writeUInt32BE(W, 0); h.writeUInt32BE(W, 4); h[8] = 8; h[9] = 0;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', h), ch('IDAT', zlib.deflateSync(Buffer.concat(rows))), ch('IEND', Buffer.alloc(0))]); })();
  const exps = [], drops = [], dels = []; let OLD = false, EXPN = 0, BUSY = false; const chats = []; let NEXT = null;
  const fake = async rt => { const u = new URL(rt.request().url()), p = u.pathname, J = o => rt.fulfill({status:200, contentType:'application/json', headers:{'Access-Control-Allow-Origin':'*'}, body:JSON.stringify(o)});
    if(p==='/system_stats') return J({devices:[]});
    // 🙂 the face finder: a 64x64 mask with the face box at x 20-35, y 4-19
    if(p==='/object_info/UltralyticsDetectorProvider') return J({UltralyticsDetectorProvider:{input:{required:{model_name:[['bbox/hand_yolov8s.pt', 'bbox/face_yolov8m.pt']]}}}});
    if(p==='/prompt' && /BboxDetectorSEGS/.test(rt.request().postData() || '')){ const g = JSON.parse(rt.request().postData()).prompt; faces.push(g); return J({prompt_id:'face' + faces.length}); }
    if(p.startsWith('/history/face')){ const id = p.slice(9); return J({[id]:{status:{completed:true, status_str:'success'}, outputs:{6:{images:[{filename:'m.png', subfolder:'', type:'temp'}]}}}}); }
    if(p==='/view' && u.searchParams.get('type')==='temp') return rt.fulfill({status:200, contentType:'image/png', headers:{'Access-Control-Allow-Origin':'*'}, body:MASK});
    if(p==='/object_info' || p.startsWith('/object_info/')){ const c = decodeURIComponent(p.slice(13)); if(!c){ const all = Object.assign({}, SCHEMA); OTHER.forEach(o => all[o] = {input:{required:{}}}); return J(all); } return J(SCHEMA[c] ? {[c]:SCHEMA[c]} : OTHER.includes(c) ? {[c]:{input:{required:{}}}} : {}); }
    if(p==='/agent/status') return J({agent:1, comfy:'up', wanted:true});
    if(p==='/free'){ FREES.push({host:u.origin, b:rt.request().postData()}); return J({}); }
    if(p==='/queue') return J({queue_running:BUSY ? [[1]] : [], queue_pending:[]});
    if(p==='/renderdeck/images') return J({shared:true, pc:'Output_Render', images:[]});
    if(p.startsWith('/userdata/')){ if(rt.request().method()!=='GET') sent.push({userdata:p}); return rt.request().method()==='GET' ? rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}) : J({}); }
    if(p.startsWith('/renderdeck/h3run')){ sent.push({run:p}); return J({}); }
    if(p==='/renderdeck/h3export'){ if(rt.request().method()==='POST'){ exps.push(Object.assign(JSON.parse(rt.request().postData()), {_host:u.origin})); EXPN = 0; return J({id:'ex1', state:'working'}); } EXPN++; return J(EXPN <= 3 ? {id:'ex1', state:'working', done:EXPN, total:10} : {id:'ex1', state:'done', done:10, total:10, file:{filename:'reel_ex1.mp4', subfolder:'H3Film/reel', type:'output'}}); }
    if(p==='/renderdeck/h3drop'){ drops.push(Object.assign(JSON.parse(rt.request().postData()), {_host:u.origin})); return OLD ? rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}) : J({dropped:1}); }
    if(p==='/renderdeck/delete'){ dels.push(JSON.parse(rt.request().postData())); return J({moved:1}); }
    if(p==='/view') return rt.fulfill({status:200, contentType:'video/webm', headers:{'Access-Control-Allow-Origin':'*'}, body:fs.readFileSync(CLIP)});
    if(p==='/upload/image'){ await new Promise(z => setTimeout(z, 250)); return J({name:'up_' + Date.now() + Math.random().toString(36).slice(2, 6) + '.png', subfolder:'h3deck', type:'input'}); }
    if(p==='/prompt'){ await new Promise(z => setTimeout(z, 200)); const pid = 'p' + (sent.length + 1); sent.push({pid, host:u.origin, g:JSON.parse(rt.request().postData()).prompt}); return J({prompt_id:pid}); }
    if(p.startsWith('/history')) return J({});
    return rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}); };
  const FREES = global.FREES = [];
  await page.route('http://render.test:8443/**', async rt => { const b = JSON.parse(rt.request().postData()); chats.push(b);
    const user = b.messages.filter(m => m.role==='user').slice(-1)[0].content, w = (user.match(/WORDS:\n([\s\S]*?)\n\nReturn/) || [])[1] || '';
    const words = NEXT ? NEXT(w, user) : '[0s-2s] Mia steps forward and waves at the camera with her right hand, smiling. ' + (w.match(/⟦\d+⟧/g) || []).join(' ') + ' [2s-5s] Mia lowers her hand and settles, still looking into the lens. The camera stays static.';
    return rt.fulfill({status:200, contentType:'application/json', headers:{'Access-Control-Allow-Origin':'*'}, body:JSON.stringify({message:{role:'assistant', content:JSON.stringify({words, changes:['Split into two timed beats', 'Added the camera']})}})}); });
  await page.route(R + '/**', fake); await page.route(M + '/**', fake);
  const PNG = fs.readFileSync(path.join(root, 'reel-5b1e7c94d2a0', 'icon-violet-180.png')).toString('base64');
  const DECK = {pcs:[{name:'Render', url:R, on:true, speed:1}], f:{model:'', aspect:'16:9', mp:0.41, turbo:true}, takes:[],
    lib:[{id:'Lmia', kind:'char', name:'Mia', stand:'woman', desc:'red hair', pics:['mPic'], keep:'exact', what:''}], media:{mPic:{id:'mPic', kind:'img', name:'mia.png', type:'image/png', w:180, h:180, thumb:'data:image/png;base64,' + PNG}}, up:{['mPic|' + R]:'h3deck/h3deck_mPic.png'}};
  await page.addInitScript(([deck, r]) => { if(!sessionStorage.getItem('init')){ localStorage.clear(); localStorage.setItem('h3deck', JSON.stringify(deck)); sessionStorage.setItem('init', '1'); } window.H3_PCS = [{name:'Render', url:r, on:true, speed:1}]; }, [DECK, R]);
  await page.goto('http://127.0.0.1:8093/reel-5b1e7c94d2a0/'); await page.waitForFunction(() => window.REEL && REEL.E() && REEL.E().ready(), null, {timeout:30000}); await page.waitForTimeout(800);

  await page.evaluate(() => { REEL.R().cast = ['Lmia']; }); await page.click('[data-act="make"]'); await page.waitForTimeout(200);
  ok(await page.isVisible('[data-imp="go"]'), '✨ Improve my words under the words box');
  await page.fill('#mkW', 'Mia waves 💬 Mia (softly): "Hi there"'); await page.dispatchEvent('#mkW', 'input');
  await page.click('[data-imp="go"]'); await page.waitForSelector('.impTxt', {timeout:8000});
  const c0 = chats[0], sys = c0.messages[0].content, u0 = c0.messages[1].content;
  ok(c0.model==='huihui_ai/qwen3-abliterated:14b' && c0.format==='json' && c0.think===false && /words coach inside Reel/.test(sys), 'asks the Qwen3 model on Render with the coaching document');
  ok(FREES.length >= 1 && /unload_models/.test(FREES[0].b), 'asks Render\'s idle ComfyUI to let go of its models first (the 14B needs the card)');
  ok(/CLIP: new/.test(u0) && /LENGTH: 5/.test(u0) && /PEOPLE: Mia \(she\)/.test(u0) && /WORDS:\nMia waves ⟦1⟧/.test(u0) && !/Hi there/.test(u0), 'tells it the clip kind, length, people, and sends the 💬 line as ⟦1⟧: ' + JSON.stringify(u0.slice(0, 160)));
  const shown = await page.textContent('.impTxt'); ok(/💬 Mia \(softly\): "Hi there"/.test(shown) && /\[2s-5s\]/.test(shown), 'the suggestion shows the line back word for word');
  ok((await page.$$eval('.impCh li', l => l.length))===2, 'what it changed is listed');
  await page.click('[data-imp="use"]'); const v1 = await page.inputValue('#mkW');
  ok(/^\[0s-2s\] Mia steps forward/.test(v1) && v1.includes('💬 Mia (softly): "Hi there"'), '✓ Use this puts it in the words box');
  ok(await page.isVisible('[data-imp="undo"]'), '↶ Undo shows'); await page.click('[data-imp="undo"]'); ok((await page.inputValue('#mkW'))==='Mia waves 💬 Mia (softly): "Hi there"', '↶ Undo puts hers back');
  // 💬 notes carry on the same chat
  await page.fill('.impAsk', 'slower please'); await page.click('[data-imp="ask"]'); await page.waitForFunction(n => window.__x || true, null); await page.waitForTimeout(600);
  const c1 = chats[1]; ok(c1 && c1.messages.length===4 && /NOTES from the artist about your last words: slower please/.test(c1.messages[3].content), '💬 change notes go back into the same conversation');
  await page.click('[data-close]');
  // ➕ a carry-on: a leading [1s-…] tag is dropped (the engine writes "[1s-]" itself), and it waits while Render renders
  await page.click('[data-act="make"]'); await page.waitForTimeout(200); await page.fill('#mkW', 'Mia waves'); await page.click('#mkGo'); await page.waitForTimeout(1500);
  BUSY = true; NEXT = w => '[1s-3s] Mia turns to the door. [3s-5s] Mia walks out.';
  const cl = await page.evaluate(() => REEL.R().clips.length); ok(cl===1, 'a clip to carry on from');
await page.evaluate(() => nextSheet()); await page.waitForTimeout(300);
  if(await page.$('#nxW')){ const nb = chats.length; await page.fill('#nxW', 'she leaves'); await page.click('[data-imp="go"]'); await page.waitForTimeout(700);
    ok(/Waiting for Render/.test(await page.textContent('.imp')) && chats.length===nb, 'waits while Render is rendering');
    BUSY = false; await page.waitForSelector('.impTxt', {timeout:15000});
    const u2 = chats[nb].messages[1].content; ok(/CLIP: carry on/.test(u2), 'a ➕ Next is sent as a carry on');
    ok(/WORDS:\nMia leaves/.test(u2), 'her "she" becomes the one character\'s name: ' + JSON.stringify(u2.slice(-40)));
    ok((await page.textContent('.impTxt')).startsWith('Mia turns to the door. [3s-5s]'), 'its leading [1s-3s] tag is dropped: ' + await page.textContent('.impTxt')); }
  else ok(false, '➕ Next sheet opened');
  // 🔍 an example's name or a body word she didn't write → asked once more with the problems named
  { let k = 0; NEXT = () => ++k === 1 ? 'Rook pulls Mia close, her chest heaving. [3s-5s] Mia steps back.' : 'Mia steps toward the door. [3s-5s] Mia steps back.';
    const n0 = chats.length; await page.fill('#nxW', 'she steps back'); await page.click('[data-imp="x"]').catch(() => {}); await page.click('[data-imp="go"]'); await page.waitForSelector('.impTxt', {timeout:15000}); await page.waitForTimeout(300);
    const fix = chats[n0 + 1]; ok(chats.length === n0 + 2 && fix && /Rook/.test(fix.messages.slice(-1)[0].content) && /chest/.test(fix.messages.slice(-1)[0].content), 'asked once more naming Rook and "chest"');
    ok((await page.textContent('.impTxt')).startsWith('Mia steps toward the door'), 'the fixed answer is shown'); }
  await br.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'all ok'); process.exit(fails ? 1 : 0);
})();
