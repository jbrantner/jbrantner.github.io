// 📁 Reel folders (Jordan 2026-11-30): a folder holds reels and a cast every reel in it has; new reels in it copy the newest one's looks.
// Harness from t_places.js, fake PCs. Run: CLIP=<a ~5 s video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_folders.js   (from the repo root)
const { chromium } = require('playwright');
const path = require('path'), http = require('http'), fs = require('fs');
const R = 'http://render.test', CLIP = process.env.CLIP;
if(!CLIP || !fs.existsSync(CLIP)){ console.log('set CLIP to a short video'); process.exit(2); }
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if(!c) fails++; };
const SCHEMA = {
  UNETLoader:{input:{required:{unet_name:[['DaSiWa-MiniMaxH3-Hybrid-Turbo-V2.safetensors', 'DaSiWa-MiniMaxH3-Hybrid-V2.safetensors', 'minimax_h3_ref2va_pruned_int8_convrot.safetensors', 'singularityV2X10eros_prismPIKA.safetensors']], weight_dtype:[['default']]}}},
  LoraLoaderModelOnly:{input:{required:{lora_name:[['minimax_h3_ref2v_turbo_4step.safetensors', 'glow.safetensors', 'minimax_h3_anime_style.safetensors']], strength_model:['FLOAT', {default:1}]}}},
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
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream'}); r.end(b); }); }).listen(8047);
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
    if(p==='/prompt'){ const pid = 'p' + (sent.length + 1); sent.push({pid, host:u.host, g:JSON.parse(rt.request().postData()).prompt}); return J({prompt_id:pid}); }
    if(p.startsWith('/history')) return J({});
    return rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}); };
  await page.route(R + '/**', fake); await page.route('http://main.test/**', fake);
  // H3 Deck's own save: a Library character and its picture, one take of its own, the PCs
  const PNG = fs.readFileSync(path.join(root, 'reel-5b1e7c94d2a0', 'icon-violet-180.png')).toString('base64');
  const DECK = {pcs:[{name:'Render', url:R, on:true, speed:1}], f:{model:'', aspect:'16:9', mp:0.41, turbo:true, qtext:'Soft film grain and gentle handheld sway.', negOn:true, neg:'blurry hands', h3Style:'A quiet indie film.'}, takes:[{id:'tDeck', t:1, state:'done', prompt:'H3 Deck take', pieces:[], imgs:[], vids:[], auds:[], follow:[]}],
    lib:[{id:'Lroof', kind:'place', name:'The rooftop bar', stand:'a place', desc:'a rooftop bar at night with string lights', pics:['mPic'], keep:'exact', what:''}, {id:'Lmia', kind:'char', name:'Mia', stand:'woman', desc:'red hair', pics:['mPic'], keep:'exact', what:''}, {id:'Lpip', kind:'char', name:'Pip', stand:'cat girl', desc:'an anthro cat with orange fur', pics:['mPic'], keep:'exact', what:'', art:'3d'}, {id:'Lfrk', kind:'attr', name:'Freckles', stand:'', desc:'light freckles', pics:[], keep:'exact', what:''}, {id:'Lglow', kind:'lora', name:'Glow', stand:'', desc:'', pics:[], keep:'exact', what:'soft glow light', loras:[{name:'glow.safetensors', str:0.8}]}], media:{mPic:{id:'mPic', kind:'img', name:'mia.png', type:'image/png', w:180, h:180, thumb:'data:image/png;base64,' + PNG}, mOld:{id:'mOld', kind:'img', name:'old.png', type:'image/png'}}, up:{['mPic|' + R]:'h3deck/h3deck_mPic.png'}};
  await page.addInitScript(([deck, r]) => { if(!sessionStorage.getItem('init')){ localStorage.clear(); localStorage.setItem('h3deck', JSON.stringify(deck)); sessionStorage.setItem('init', '1'); } window.H3_PCS = [{name:'Render', url:r, on:true, speed:1}]; }, [DECK, R]);
  // the picture in IndexedDB (shared by both apps)
  await page.goto('http://127.0.0.1:8047/reel-5b1e7c94d2a0/');
  await page.waitForFunction(() => window.REEL && REEL.E() && REEL.E().ready(), null, {timeout:30000});
  await page.waitForTimeout(800);
  const eng = page.frames().find(f => /engine=1/.test(f.url()));
  ok(!!eng, 'H3 Deck runs hidden as the engine');
  const ans = []; page.on('dialog', d => d.accept(ans.length ? ans.shift() : undefined));
  const ev = f => page.evaluate(f), shot = n => process.env.SHOTS && page.screenshot({path:path.join(process.env.SHOTS, n + '.png')});
  // a reel made before folders: its own cast and an outfit + art style on Mia
  await ev(() => { const r = REEL.R(); r.name = 'Pilgrim'; r.cast = ['Lmia', 'Lroof']; r.attrs = {Lmia:['Xhat']}; r.fit = {Lmia:true}; r.art = {Lmia:'anime'}; REEL.refresh(); });
  ok(await ev(() => !REEL.R().folder && REEL.castOf().join()==='Lmia,Lroof'), 'an old reel with no folder keeps its own cast');
  // 📁 on the reel › ＋ New folder with this reel
  await page.click('#reelBtn'); await page.waitForTimeout(200);
  ok(await ev(() => !!document.querySelector('#card [data-mv]') && !!document.querySelector('#rlNewF')), 'the Reels sheet has 📁 on each reel and 📁 New folder');
  await page.click('#card [data-mv]'); await page.waitForTimeout(150);
  ans.push('Pilgrim'); await page.click('#mvNew'); await page.waitForTimeout(300);
  let st = await ev(() => { const S = REEL.S(), f = S.folders[0], r = REEL.R(); return {fn:f && f.name, fc:f && f.cast.join(), rf:r.folder===(f && f.id), own:(r.cast || []).join(), all:REEL.castOf().join(), top:document.querySelector('#reelName').textContent, castN:document.querySelector('#castN').textContent}; });
  ok(st.fn==='Pilgrim' && st.fc==='Lmia,Lroof' && st.rf && st.own==='' && st.all==='Lmia,Lroof', 'a new folder from a reel takes its cast as the folder cast (' + JSON.stringify(st) + ')');
  ok(/📁 Pilgrim › Pilgrim/.test(st.top) && /📁 Pilgrim · Mia/.test(st.castN), 'the top and 👥 In this reel show the folder (' + st.top + ' / ' + st.castN + ')');
  // ＋ New reel here: the folder's cast, the newest reel's looks
  await page.click('#card [data-fnew]'); await page.waitForTimeout(400);
  st = await ev(() => { const r = REEL.R(), f = REEL.S().folders[0]; return {name:r.name, inF:r.folder===f.id, all:REEL.castOf().join(), own:(r.cast || []).length, attrs:JSON.stringify(r.attrs), fit:JSON.stringify(r.fit), art:JSON.stringify(r.art), n:REEL.S().reels.length}; });
  ok(st.name==='Pilgrim part 2' && st.inF && st.all==='Lmia,Lroof' && st.own===0 && st.n===2, '＋ New reel here opens "Pilgrim part 2" in the folder with its cast (' + JSON.stringify(st) + ')');
  ok(st.attrs==='{"Lmia":["Xhat"]}' && st.fit==='{"Lmia":true}' && st.art==='{"Lmia":"anime"}', "it starts with the newest reel's outfits and art style");
  await ev(() => { REEL.R().attrs.Lmia = []; }); ok(await ev(() => REEL.S().reels.find(r => r.name==='Pilgrim').attrs.Lmia.join()==='Xhat'), "changing part 2's outfit leaves part 1's alone");
  // ✍ a clip in part 2 has Mia to tap
  await page.click('[data-act="make"]'); await page.waitForTimeout(200);
  ok(await ev(() => !!document.querySelector('#who [data-w="Lmia"]') && !!document.querySelector('#who [data-w="Lroof"]')), 'a new clip in part 2 lists the folder cast under the words');
  let n0 = sent.filter(x => x.g).length; await page.fill('#mkW', 'Mia walks on'); await page.click('#mkGo'); await page.waitForTimeout(3000);
  { const g = (sent.filter(x => x.g).slice(n0)[0] || {}).g, r = g && nodes(g, 'MiniMaxH3ReferenceToVideo')[0], p = r ? r.inputs.prompt : '';
    ok(/is Mia/.test(p) && nodes(g, 'LoadImage').length >= 1, 'and the clip is sent with Mia from the folder'); }
  // 👥 a character card in a folder reel: Not in it / This reel only / 📁 Whole folder
  await page.click('#tabs [data-tab="lib"]'); await page.waitForTimeout(300); await page.click('#libAll [data-ch="Lpip"]'); await page.waitForTimeout(200);
  ok(await ev(() => !!document.querySelector('#chWhere') && !document.querySelector('#chIn') && document.querySelector('#chWhere .on').dataset.w==='0'), 'a card in a folder reel has the three-way Where she is row');
  await shot('card-where');
  await page.click('#chWhere [data-w="2"]'); await page.waitForTimeout(300);
  ok(await ev(() => REEL.S().folders[0].cast.includes('Lpip') && REEL.castOf().includes('Lpip')), '📁 Whole folder puts Pip in the folder');
  await ev(() => { const S = REEL.S(); S.open = S.reels.find(r => r.name==='Pilgrim').id; REEL.refresh(); }); await page.waitForTimeout(200);
  ok(await ev(() => REEL.castOf().includes('Lpip') && /📁/.test(document.querySelector('#castRow [data-ch="Lpip"]').textContent)), 'Pip is in part 1 too, marked 📁 in 👥 In this reel');
  await page.click('#libAll [data-ch="Lpip"]'); await page.waitForTimeout(200); await page.click('#chWhere [data-w="1"]'); await page.waitForTimeout(300);
  st = await ev(() => ({inF:REEL.S().folders[0].cast.includes('Lpip'), own:REEL.R().cast.includes('Lpip'), p2:REEL.S().reels.find(r => r.name==='Pilgrim part 2'), toast:[...document.querySelectorAll('.toast')].map(t => t.textContent).join()}));
  ok(!st.inF && st.own && /other reel/.test(st.toast), 'This reel only takes Pip out of the folder, keeps her in this reel, and says so (' + st.toast + ')');
  // ＋ New in a folder reel: made into the folder
  ok(await ev(() => { document.querySelector('#libAll [data-ch="new"]').click(); return /in 📁 Pilgrim/.test(document.querySelector('#chGo').textContent); }), '＋ New character in a folder reel says it goes in the folder');
  await page.click('[data-close]'); await page.click('#tabs [data-tab="reel"]');
  // a reel in no folder moved in: its own cast drops who the folder has
  await page.click('#reelBtn'); await page.waitForTimeout(150); await page.click('#rlNew'); await page.waitForTimeout(300);
  await ev(() => { REEL.R().cast = ['Lmia', 'Lpip']; }); await page.click('#reelBtn'); await page.waitForTimeout(150);
  await shot('sheet-loose');
  await page.click('#card [data-mv="' + await ev(() => REEL.R().id) + '"]'); await page.waitForTimeout(150); await page.click('#card [data-to]'); await page.waitForTimeout(300);
  ok(await ev(() => REEL.R().folder===REEL.S().folders[0].id && REEL.R().cast.join()==='Lpip' && REEL.castOf().join()==='Lmia,Lroof,Lpip'), 'moving a reel in keeps everyone, its own list drops who the folder has');
  ok(await ev(() => document.querySelectorAll('.rf .list .it').length===3 && /3/.test(document.querySelector('.rf .fn').textContent)), 'the folder shows its 3 reels');
  await shot('sheet-folder');
  // ⧉ a copy stays in the folder
  await page.click('.rf [data-dup]'); await page.waitForTimeout(300);
  ok(await ev(() => REEL.R().folder===REEL.S().folders[0].id && / copy$/.test(REEL.R().name)), '⧉ a copy of a folder reel stays in the folder');
  // remove the folder: reels stay, with the whole cast; ↩ Undo puts it back
  await page.click('#reelBtn'); await page.waitForTimeout(150); await page.click('[data-fdel]'); await page.click('[data-fdel]'); await page.waitForTimeout(300);
  st = await ev(() => ({nf:REEL.S().folders.length, nr:REEL.S().reels.length, loose:REEL.S().reels.every(r => !r.folder), p2:REEL.S().reels.find(r => r.name==='Pilgrim part 2').cast.join()}));
  ok(st.nf===0 && st.nr===4 && st.loose && st.p2==='Lmia,Lroof', 'removing a folder keeps its reels, each with the whole cast (' + JSON.stringify(st) + ')');
  await page.click('.toast.und button'); await page.waitForTimeout(300);
  ok(await ev(() => REEL.S().folders.length===1 && REEL.S().reels.filter(r => r.folder).length===4 && (REEL.S().reels.find(r => r.name==='Pilgrim part 2').cast || []).length===0), '↩ Undo puts the folder and its reels back');
  // 🛟 the PC copy carries folders: a folder from a PC comes in, a newer one wins, a removed one stays removed
  st = await ev(() => { const f = REEL.S().folders[0]; REEL.mergeReels({reels:[], folders:[{id:'fPC', name:'From PC', cast:['Lpip'], mt:1}, Object.assign({}, f, {name:'Pilgrim (PC)', mt:f.mt + 5})]});
    const a = REEL.S().folders.map(x => x.name).sort().join(); REEL.mergeReels({reels:[], folders:[], goneF:['fPC']}); return {a, b:REEL.S().folders.map(x => x.name).join()}; });
  ok(st.a==='From PC,Pilgrim (PC)' && st.b==='Pilgrim (PC)', 'folders merge from the PCs copy (' + JSON.stringify(st) + ')');
  console.log(fails ? fails + ' FAILED' : 'ALL PASS');
  await br.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
