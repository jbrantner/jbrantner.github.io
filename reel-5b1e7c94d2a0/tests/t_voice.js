// 🎤 Reel (2026-12-19): a character's voice recording (audio, or a video's sound) goes with her 💬 lines as a MiniMax reference audio. Harness from t_reel.js.
// Checks the engine's setVoice/voice, the graph (LoadAudio → TrimAudioDuration → ref_audios), the H3 words, and the 🎤 box on her card.
// Run: VOICE=<a wav> VCLIP=<a webm with sound> MUTE=<an mp4 with no sound> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_voice.js   (from the repo root)
const { chromium } = require('playwright');
const path = require('path'), http = require('http'), fs = require('fs');
const R = 'http://render.test', CLIP = process.env.VCLIP;
if(!CLIP || !fs.existsSync(CLIP) || !fs.existsSync(process.env.VOICE || '')){ console.log('set VOICE and VCLIP'); process.exit(2); }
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
    lib:[{id:'Lmia', kind:'char', name:'Mia', stand:'woman', desc:'red hair', pics:['mPic'], keep:'exact', what:''}, {id:'Lpip', kind:'char', name:'Pip', stand:'cat girl', desc:'an anthro cat with orange fur', pics:['mPic'], keep:'exact', what:'', art:'3d'}, {id:'Lfrk', kind:'attr', name:'Freckles', stand:'', desc:'light freckles', pics:[], keep:'exact', what:''}, {id:'Lglow', kind:'lora', name:'Glow', stand:'', desc:'', pics:[], keep:'exact', what:'soft glow light', loras:[{name:'glow.safetensors', str:0.8}]}], media:{mPic:{id:'mPic', kind:'img', name:'mia.png', type:'image/png', w:180, h:180, thumb:'data:image/png;base64,' + PNG}, mOld:{id:'mOld', kind:'img', name:'old.png', type:'image/png'}}, up:{['mPic|' + R]:'h3deck/h3deck_mPic.png'}};
  await page.addInitScript(([deck, r]) => { if(!sessionStorage.getItem('init')){ localStorage.clear(); localStorage.setItem('h3deck', JSON.stringify(deck)); sessionStorage.setItem('init', '1'); } window.H3_PCS = [{name:'Render', url:r, on:true, speed:1}]; }, [DECK, R]);
  // the picture in IndexedDB (shared by both apps)
  await page.goto('http://127.0.0.1:8047/reel-5b1e7c94d2a0/');
  await page.waitForFunction(() => window.REEL && REEL.E() && REEL.E().ready(), null, {timeout:30000});
  await page.waitForTimeout(800);
  const eng = page.frames().find(f => /engine=1/.test(f.url()));
  ok(!!eng && await eng.evaluate(() => typeof H3Engine.setVoice==='function'), 'the engine has 🎤 voices');
  const put = async (file, type, name, o) => eng.evaluate(async ([b64, type, name, o]) => { const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); return H3Engine.setVoice('Lmia', new File([bin], name, {type}), o); }, [fs.readFileSync(file).toString('base64'), type, name, o]);
  const graphs = async (words) => { const n0 = sent.filter(x => x.g).length; const r = await eng.evaluate(async w => H3Engine.make({words:w, who:[], n:1}), words); await page.waitForTimeout(2500); return {r, gs:sent.filter(x => x.g).slice(n0).map(x => x.g)}; };
  const rv = g => nodes(g, 'MiniMaxH3ReferenceToVideo')[0];
  const audioOf = g => { const v = rv(g); const ins = v ? Object.entries(v.inputs).filter(([k]) => /^ref_audios\./.test(k)) : []; return ins.map(([k, src]) => { const n = g[src[0]]; const ld = n && n.class_type==='TrimAudioDuration' ? g[n.inputs.audio[0]] : n; return {k, cls:n && n.class_type, s:n && n.inputs.start_index, d:n && n.inputs.duration, file:ld && ld.inputs.audio}; }); };
  // a video with no sound is turned away
  const m0 = await put(process.env.MUTE || CLIP, 'video/mp4', 'mute.mp4'); ok(!process.env.MUTE || (m0 && /no sound/.test(m0.err || '')), 'a video with no sound is turned away (' + JSON.stringify(m0) + ')');
  // a 20 s audio file: its first 12 s are used
  const r1 = await put(process.env.VOICE, 'audio/wav', 'mia-voice.wav'); const v1 = await eng.evaluate(() => H3Engine.voice('Lmia'));
  ok(r1 && r1.ok && v1 && Math.abs(v1.dur - 20) < 0.5 && v1.s===0 && v1.d===12 && v1.name==='mia-voice.wav', 'an audio file is kept as Mia\'s voice, first 12 s (' + JSON.stringify(v1) + ')');
  let G = await graphs('Mia leans on the counter. 💬 Mia (softly): "Did you bring it?"'); let g = G.gs[0];
  ok(!!g, 'a clip where Mia says a line is sent (' + JSON.stringify(G.r) + ')');
  if(g){ const a = audioOf(g), p = rv(g).inputs.prompt;
    ok(a.length===1 && a[0].cls==='TrimAudioDuration' && a[0].s===0 && a[0].d===12 && /h3deck/.test(a[0].file || ''), 'her recording goes to MiniMax as reference audio 1, trimmed to 0-12 s (' + JSON.stringify(a) + ')');
    ok(/<Audio 1> is a recording of the voice of <Subject 1>\./.test(p) && /<Audio 1>: reference - whenever <Subject 1> speaks, it is in exactly this voice/.test(p) && /audio reference/.test(p) && /<Subject 1> speaks in the voice of <Audio 1>\./.test(p) && /<Subject 1> \(S1\) says softly, <d>\[English\] Did you bring it\?<\/d>/.test(p),
      'the H3 words name <Audio 1> as Mia\'s voice and keep her line'); if(fails) console.log(p); }
  // ➕ Next (Jordan 2026-12-25: "the voice line reference doesn't work if the clip is a continuation of a previous clip"): a carry-on pins the
  // clip before's frames AND its sound (MotionContext context_audio), and that sound's voice won over hers. With her voice in the clip, the
  // clip before's sound is left out of the context (its picture still is); a carry-on with no voice keeps both.
  { const src = G.r.ids[0];
    await eng.evaluate(() => { H3.S.takes.forEach(t => { if(t.state!=='working') return; t.state = 'done'; t.pieces.forEach(p => { p.state = 'done'; p.file = {filename:t.name + '_p.webm', subfolder:'Output_Render/' + t.dir, type:'output'}; }); t.final = {filename:t.name + '.webm', subfolder:'Output_Render/' + t.dir, type:'output'}; }); H3.saveNow(); });
    const carry = async w => { const n0 = sent.filter(x => x.g).length; const r = await eng.evaluate(async ([id, w]) => H3Engine.carry({take:id, words:w, who:[], n:1}), [src, w]); await page.waitForTimeout(2500); return {r, g:(sent.filter(x => x.g).slice(n0)[0] || {}).g}; };
    let C = await carry('💬 Mia (quietly): "Wait for me."'); const mc = C.g && nodes(C.g, 'MiniMaxH3MotionContext')[0];
    ok(!!C.g && audioOf(C.g).length===1 && /<Audio 1> is a recording of the voice of <Subject 1>/.test(rv(C.g).inputs.prompt), '➕ Next with Mia\'s line still sends her voice as reference audio 1 (' + JSON.stringify(C.r) + ' ' + JSON.stringify(C.g ? audioOf(C.g) : null) + ')');
    // (2026-12-25, still wrong) a carry-on's first steps have no pictures: there her line says "A woman (S1)", so the voice must be the woman's too
    // (2026-12-25, still wrong after that) one prompt from the first step: her pictures and the clip before's last frame all along, no picture-less first stage
    { const ps = nodes(C.g, 'MiniMaxH3ReferenceToVideo').map(n => n.inputs.prompt);
      ok(ps.length===1 && !nodes(C.g, 'ConditioningSetTimestepRange').length && /<Subject 1> speaks in the voice of <Audio 1>\./.test(ps[0]) && /the moment just before this shot, the last frame of the clip/.test(ps[0]),
        '➕ Next with her voice: one prompt for every step, with her pictures and the clip before\'s last frame (' + ps.length + ' prompts)'); }
    ok(!!mc && !!mc.inputs.context_frames && !mc.inputs.context_audio, '➕ Next with her voice: the clip before\'s picture is pinned, its sound is not (' + JSON.stringify(mc && Object.keys(mc.inputs)) + ')');
    C = await carry('Mia sits down.'); const mc2 = C.g && nodes(C.g, 'MiniMaxH3MotionContext')[0];
    ok(nodes(C.g, 'MiniMaxH3ReferenceToVideo').length===2, '➕ Next with no line keeps the picture-less first steps');
    ok(!!mc2 && !!mc2.inputs.context_audio && !audioOf(C.g).length, '➕ Next with no line keeps the clip before\'s sound running on (' + JSON.stringify(mc2 && Object.keys(mc2.inputs)) + ')'); }
  G = await graphs('Mia leans on the counter and smiles.'); g = G.gs[0];
  ok(g && !audioOf(g).length && !nodes(g, 'LoadAudio').length && !/<Audio/.test(rv(g).inputs.prompt), 'Mia in a clip with no line: no voice sent');
  G = await graphs('A quiet kitchen. 💬 : "Hello?"'); g = G.gs[0];
  ok(g && !audioOf(g).length, 'a line by an unnamed voice sends no recording');
  // a later start, from her card's slider
  await eng.evaluate(() => H3Engine.setVoice('Lmia', undefined, {s:15})); const v2 = await eng.evaluate(() => H3Engine.voice('Lmia'));
  ok(v2.s===15 && v2.d===5, 'start at 15 s: only the 5 s left are used (' + JSON.stringify(v2) + ')');
  G = await graphs('🎙 Mia: "Nobody is home."'); g = G.gs[0];
  if(g){ const a = audioOf(g); ok(a.length===1 && a[0].s===15 && a[0].d===5, 'an off-screen line by Mia sends her voice from 15 s (' + JSON.stringify(a) + ')'); }
  // the backup on the PCs carries it
  const cb = await eng.evaluate(() => JSON.parse(charsBody() || '{}'));
  ok(cb.voices && cb.voices.Lmia && cb.voices.Lmia.id===v1.id && cb.media && cb.media[v1.id], 'the voice is in the characters\' copy on the PCs (h3reel_chars.json)');
  // a video: only its sound is used
  const r3 = await put(CLIP, 'video/webm', 'mia-talking.webm'); const v3 = await eng.evaluate(() => H3Engine.voice('Lmia'));
  ok(r3 && r3.ok && v3 && v3.name==='mia-talking.webm' && Math.abs(v3.dur - 6) < 0.6 && v3.s===0 && Math.abs(v3.d - v3.dur) < 0.01, 'a video is taken as her voice (its sound) (' + JSON.stringify(r3) + ' ' + JSON.stringify(v3) + ')');
  // 🎤 on her card in Reel
  await page.evaluate(() => { REEL.R().cast = ['Lmia']; REEL.save(); charSheet('Lmia'); }); await page.waitForTimeout(400);
  const card = await page.evaluate(() => { const b = document.querySelector('#chVo'); return b ? b.textContent : ''; });
  ok(/mia-talking\.webm/.test(card) && /MiniMax hears/.test(card) && !!(await page.$('#voDel')) && !!(await page.$('#voPlay')), '🎤 her card shows the recording with ▶ and 🗑 (' + card.replace(/\s+/g, ' ') + ')');
  await page.click('#voDel'); await page.click('#voDel'); await page.waitForTimeout(300);
  ok(await eng.evaluate(() => H3Engine.voice('Lmia')===null) && /Add her voice/.test(await page.evaluate(() => document.querySelector('#chVo').textContent)), '🗑 takes the voice out');
  G = await graphs('💬 Mia: "Hi."'); g = G.gs[0];
  ok(g && !audioOf(g).length, 'with no voice, her lines send no recording');
  console.log(fails ? fails + ' FAILED' : 'ALL PASS');
  await br.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
