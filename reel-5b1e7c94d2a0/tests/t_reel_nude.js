// 🫥 Reel nude fix (2026-11-23, Reel 5): Redo options came out nude because the engine's cast entry had lost her pictures. Based on t_reel.js.
// (old header) 🎞 Reel (2026-11-20): the simple clip app on H3 Deck's engine. Fake PCs; checks the engine keeps its own takes, the Library is
// shared, and New clip / ➕ Next / ⇿ Insert / ↻ Redo / ✂ trim with 🪄 blend / 🎨 change / the wheel all work.
// Run: CLIP=<a ~5 s video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_reel.js   (from the repo root)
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
const OTHER = ['ColorMatch','ConditioningSetTimestepRange','ConditioningCombine','MiniMaxH3ReferenceToVideo','NAGGuiderMiniMaxH3','CLIPTextEncode','MiniMaxH3MotionContextTrim','MiniMaxH3MotionContextSaveLatent','MiniMaxH3MotionContextLoadLatent','MiniMaxH3AddGuide','MMH3FitReferences','RenderDeckH3Join',
  'LoadImage','LoadVideo','BasicGuider','BasicScheduler','KSamplerSelect','RandomNoise','SamplerCustomAdvanced','VAEDecodeTiled','VAEDecodeAudio','CreateVideo','SaveVideo','ConcatenateVideo','GetVideoComponents','ImageScale',
  'BboxDetectorSEGS','UltralyticsDetectorProvider','SplitSigmas','DisableNoise','SegsToCombinedMask','MaskToImage','PreviewImage','Video Slice','ImageFromBatch','TrimAudioDuration','VAEEncode','LTXVSeparateAVLatent','LTXVConcatAVLatent','ManualSigmas'];
const nodes = (g, t) => Object.values(g).filter(n => n.class_type===t);
(async () => {
  const root = path.join(__dirname, '..', '..'); const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream'}); r.end(b); }); }).listen(8041);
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
  await page.addInitScript(([deck, r]) => { if(!sessionStorage.getItem('init')){ localStorage.clear(); localStorage.setItem('h3deck', JSON.stringify(deck)); sessionStorage.setItem('init', '1'); } window.H3_PCS = [{name:'Render', url:r, on:true, speed:1}]; }, [DECK, R]);
  // the picture in IndexedDB (shared by both apps)
  await page.goto('http://127.0.0.1:8041/reel-5b1e7c94d2a0/');
  await page.waitForFunction(() => window.REEL && REEL.E() && REEL.E().ready(), null, {timeout:30000});
  await page.waitForTimeout(800);
  const eng = page.frames().find(f => /engine=1/.test(f.url()));
  ok(!!eng, 'H3 Deck runs hidden as the engine');
  const iso = await eng.evaluate(() => ({key:Object.keys(localStorage), deckTakes:H3.S.takes.length, lib:H3.S.lib.map(L => L.name), media:Object.keys(H3.S.media), tab:H3.S.tab, films:!!document.querySelector('#filmTab iframe')}));
  ok(iso.deckTakes===0 && iso.lib.join()==='Mia,Pip,Freckles,Glow' && iso.media.join()==='mPic' && iso.tab==='lib' && !iso.films, 'the engine has its own takes (none of H3 Deck\'s), H3 Deck\'s Library and only its pictures, and no Films frame (' + JSON.stringify(iso) + ')');
  ok(await page.evaluate(() => /Make your first clip/.test(document.querySelector('#vmsg').textContent)), 'an empty reel asks for the first clip');

  const rv = g => nodes(g, 'MiniMaxH3ReferenceToVideo').map(n => n.inputs.prompt).join('\n');
  const mk = async (words, prep) => { const n0 = sent.filter(x => x.g).length;
    const r = await eng.evaluate(async ([w, prep]) => { if(prep) (new Function(prep))(); H3Engine.setAttrs({Lmia:[]}, {Lmia:true}, {}, 'auto'); try{ return await H3Engine.make({words:w, who:['Lmia'], n:1, secs:3}); }catch(e){ return {err:e.message}; } }, [words, prep || '']);
    await page.waitForTimeout(1500); return {r, g:sent.filter(x => x.g).slice(n0).map(x => x.g)}; };
  const a = await mk('Mia waves at the camera');
  ok(a.g.length===1 && nodes(a.g[0], 'LoadImage').length >= 1 && /wears|wearing/.test(rv(a.g[0])) && !/nude/i.test(rv(a.g[0])), 'first option: her picture goes, she wears her own outfit, no nude line');
  // the cast entry loses its pictures (as on Jordan's phone: ids dropped while the pictures' entries weren't loaded yet)
  const b = await mk('Mia waves again', "H3.S.cast.forEach(c => { if(c.lib==='Lmia') c.pics = []; });");
  ok(b.g.length===1 && nodes(b.g[0], 'LoadImage').length >= 1 && !/nude/i.test(rv(b.g[0])), 'a cast entry that lost its pictures is filled again from the Library: picture sent, no nude line (' + rv(b.g[0] || {}).slice(0, 300) + ')');
  // the Library picture itself is gone: a clear error, never a nude stranger
  const c = await mk('Mia waves once more', "const m = H3.S.media.mPic; window.__m = m; delete H3.S.media.mPic;");
  ok(c.g.length===0 && c.r && /pictures/.test(c.r.err || ''), 'a character whose pictures can\'t be found stops with a message (' + JSON.stringify(c.r) + ')');
  await eng.evaluate(() => { H3.S.media.mPic = window.__m; const L = H3.S.lib.find(x => x.id==='Lmia'); if(!L.pics.length) L.pics = ['mPic']; delete L.lost; });
  // 🫥 no outfit: Reel never adds a nude line by itself (Jordan 2026-11-29), and never when the words read as a teen
  const n0 = sent.filter(x => x.g).length;
  await eng.evaluate(async () => { H3Engine.setAttrs({Lmia:[]}, {Lmia:false}, {}, 'auto'); await H3Engine.make({words:'Mia waves', who:['Lmia'], n:1, secs:3}); }); await page.waitForTimeout(1500);
  const d = sent.filter(x => x.g).slice(n0).map(x => x.g);
  ok(d.length===1 && !/nude/i.test(rv(d[0])), '🫥 no outfit on: no nude line in Reel (only when the words say so)');
  const n1 = sent.filter(x => x.g).length;
  await eng.evaluate(async () => { H3Engine.setAttrs({Lmia:[]}, {Lmia:false}, {}, 'auto'); await H3Engine.make({words:'Mia waves, she laughs like a silly teenager', who:['Lmia'], n:1, secs:3}); }); await page.waitForTimeout(1500);
  const e = sent.filter(x => x.g).slice(n1).map(x => x.g);
  ok(e.length===1 && !/nude/i.test(rv(e[0])), '🫥 words that read as a teen never get the nude line');
  // ➕ carry-on steps with no pictures (refLate) still say she's dressed
  await eng.evaluate(() => { H3.S.takes.forEach(t => { if(t.state!=='working') return; t.state = 'done'; t.pieces.forEach(p => { p.state = 'done'; p.file = {filename:t.name + '_p.webm', subfolder:'Output_Render/' + t.dir, type:'output'}; }); t.final = t.pieces[0].file; t.smoothed = t.final; }); });
  const first = await eng.evaluate(() => H3.S.takes[H3.S.takes.length - 1].id), n2 = sent.filter(x => x.g).length;
  const cr = await eng.evaluate(async id => { H3Engine.setAttrs({Lmia:[]}, {Lmia:true}, {}, 'auto'); return await H3Engine.carry({take:id, words:'Mia sits down', who:['Lmia'], n:1, secs:3}); }, first); await page.waitForTimeout(1500);
  const f = sent.filter(x => x.g).slice(n2).map(x => x.g), G = f[0] || {}, tr = nodes(G, 'ConditioningSetTimestepRange'), e0 = tr.find(n => n.inputs.start===0), early = e0 && G[e0.inputs.conditioning[0]];
  const ek = early ? Object.keys(early.inputs).filter(k => /ref_image_\d/.test(k)) : [], fr = ek.length===1 && G[early.inputs[ek[0]][0]], fb = fr && (fr.class_type==='ImageScale' ? G[fr.inputs.image[0]] : fr);
  ok(early && ek.length===1 && fb && fb.class_type==='ImageFromBatch' && fb.inputs.batch_index===4095 && /Picture 1/.test(early.inputs.prompt) && /in exactly the clothes shown in <Picture 1>, the moment before/.test(early.inputs.prompt) && !/nude/i.test(early.inputs.prompt),
    '➕ the carry-on steps before her pictures get the last frame of the clip before as their one picture, and say she wears exactly those clothes (' + JSON.stringify(cr) + ' ' + (early ? early.inputs.prompt.slice(0, 3000) : 'no early stage') + ')');
  // 🏷 description chips: one tapped off is left out of the words (Jordan 2026-11-24: "click off any I don't need for the shot like jeans")
  { const n3 = sent.filter(x => x.g).length;
    await eng.evaluate(async () => { H3Engine.setAttrs({Lmia:[]}, {Lmia:true}, {}, 'auto', {Lmia:['red hair']}); await H3Engine.make({words:'Mia waves', who:['Lmia'], n:1, secs:3}); }); await page.waitForTimeout(1500);
    const g = sent.filter(x => x.g).slice(n3).map(x => x.g);
    ok(g.length===1 && !/red hair/i.test(rv(g[0])) && /wearing/.test(rv(g[0])), '🏷 a description chip tapped off is left out, the outfit stays (' + rv(g[0] || {}).slice(0, 200) + ')');
    const n4 = sent.filter(x => x.g).length;
    await eng.evaluate(async () => { H3Engine.setAttrs({Lmia:[]}, {Lmia:true}, {}, 'auto', {}); await H3Engine.make({words:'Mia waves', who:['Lmia'], n:1, secs:3}); }); await page.waitForTimeout(1500);
    const g2 = sent.filter(x => x.g).slice(n4).map(x => x.g);
    ok(g2.length===1 && /red hair/i.test(rv(g2[0])), '🏷 with every chip on, the whole description goes'); }
  { await page.evaluate(() => { REEL.R().cast = ['Lmia']; }); await page.click('[data-act="make"]'); await page.waitForTimeout(300);
    const ch = await page.evaluate(() => [...document.querySelectorAll('.lkd [data-d]')].map(b => [b.textContent, b.classList.contains('on')]));
    ok(ch.length===1 && ch[0][0]==='red hair' && ch[0][1], '🏷 the clip sheet shows her description as chips, all on (' + JSON.stringify(ch) + ')');
    await page.click('.lkd [data-d="red hair"]'); const on = await page.evaluate(() => document.querySelector('.lkd [data-d="red hair"]').classList.contains('on'));
    ok(!on, '🏷 tapping a chip turns it off'); }
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await br.close(); srv.close(); process.exit(fails ? 1 : 0); })();
