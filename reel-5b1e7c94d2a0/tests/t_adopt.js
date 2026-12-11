// 🧷 Restore finished videos that never reached a clip (Jordan 2026-12-10: ➕ Next rendered in Dropbox but not in Reel) and the cause:
// putting Reel away while a send was still going handed a mid-send copy to Render, and coming back reloaded from it. Fake PCs.
// Run: CLIP=<a ~5 s video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_adopt.js   (from the repo root)
// Run: CLIP=<a ~5 s video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_claude.js   (from the repo root)
const { chromium } = require('playwright');
const path = require('path'), http = require('http'), fs = require('fs');
const R = 'http://render.test', CLIP = process.env.CLIP;
if(!CLIP || !fs.existsSync(CLIP)){ console.log('set CLIP to a short video'); process.exit(2); }
// (saves over 20,000 characters are packed since build 2026-12-01-11: unpacked with Reel's own LZ)
const unz = v => { if(!v || !v.startsWith('\u0001lz1')) return v; const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8'); const m = src.match(/const LZ = \(\(\) => \{[\s\S]*?return \{pack, unpack, get, set, TAG\}; \}\)\(\);/); return new Function(m[0] + '; return LZ;')().unpack(v); };
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if(!c) fails++; };
const SCHEMA = {
  UNETLoader:{input:{required:{unet_name:[['DaSiWa-MiniMaxH3-Hybrid-Turbo-V2.safetensors', 'DaSiWa-MiniMaxH3-Hybrid-V2.safetensors', 'minimax_h3_ref2va_pruned_int8_convrot.safetensors', ].concat(process.env.NOPIKA ? [] : ['singularityV2X10eros_prismPIKA.safetensors'])], weight_dtype:[['default']]}}},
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
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream'}); r.end(b); }); }).listen(8061);
  const br = await chromium.launch(), ctx = await br.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2}), page = await ctx.newPage();
  page.on('pageerror', e => { console.log('PAGE ERROR', e.message); fails++; });
  const sent = [], faces = [];
  const MASK = (() => { const zlib = require('zlib'), W = 64, rows = []; for(let y = 0; y < W; y++){ const r = Buffer.alloc(W + 1); for(let x = 0; x < W; x++) r[x + 1] = (x >= 20 && x <= 35 && y >= 4 && y <= 19) ? 255 : 0; rows.push(r); }
    const crc = b => { let c, t = []; for(let n = 0; n < 256; n++){ c = n; for(let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } c = 0xffffffff; for(const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const ch = (ty, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
    const h = Buffer.alloc(13); h.writeUInt32BE(W, 0); h.writeUInt32BE(W, 4); h[8] = 8; h[9] = 0;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', h), ch('IDAT', zlib.deflateSync(Buffer.concat(rows))), ch('IEND', Buffer.alloc(0))]); })();
  const exps = [], drops = [], dels = []; let OLD = false;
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
    if(p==='/renderdeck/h3drop'){ drops.push(Object.assign(JSON.parse(rt.request().postData()), {_host:u.origin})); return OLD ? rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}) : J({dropped:1}); }
    if(p==='/renderdeck/delete'){ dels.push(JSON.parse(rt.request().postData())); return J({moved:1}); }
    if(p==='/view') return rt.fulfill({status:200, contentType:'video/webm', headers:{'Access-Control-Allow-Origin':'*'}, body:fs.readFileSync(CLIP)});
    if(p==='/upload/image') return J({name:'up_' + Date.now() + '.png', subfolder:'h3deck', type:'input'});
    if(p==='/prompt'){ const pid = 'p' + (sent.length + 1); sent.push({pid, g:JSON.parse(rt.request().postData()).prompt}); return J({prompt_id:pid}); }
    if(p.startsWith('/history')) return J({});
    return rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}); };
  const CL = {}, UPS = [], VIEWS = [];
  const UD = {}, beats = [], byes = []; let RUN = {want:false, wid:'', worker:false, go:true};
  const root2 = path.join(__dirname, '..', '..');
  const fake2 = async rt => { const q = rt.request(), u = new URL(q.url()), p = u.pathname, J = o => rt.fulfill({status:200, contentType:'application/json', headers:{'Access-Control-Allow-Origin':'*'}, body:JSON.stringify(o)});
    if(/^\/userdata\/h3(reel|deck)_run\.json$/.test(p)){ const k = p.slice(10); if(q.method()==='POST'){ UD[k] = q.postData(); return J({}); } return UD[k] ? rt.fulfill({status:200, contentType:'application/json', headers:{'Access-Control-Allow-Origin':'*'}, body:UD[k]}) : rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}); }
    if(p==='/renderdeck/h3run/beat'){ const b = JSON.parse(q.postData()); beats.push(b); if(b.who==='worker'){ RUN.wid = RUN.wid || b.wid; return J({go:RUN.go}); } RUN.want = b.want; return J({ok:true, worker:RUN.worker}); }
    if(p==='/renderdeck/h3run/bye'){ byes.push(Object.assign(JSON.parse(q.postData()), {_f:(() => { try{ return q.frame().url(); }catch(e){ return '?'; } })()})); RUN.worker = false; return J({ok:true}); }
    if(p==='/renderdeck/h3run') return J({h3run:1, worker:RUN.worker, want:RUN.want});
    if(p.startsWith('/renderdeck/h3app/')){ let t = p.slice(18); if(t==='' || t.endsWith('/')) t += 'index.html'; const f = path.join(root2, 'h3-a875336252cb', t);
      return fs.existsSync(f) ? rt.fulfill({status:200, contentType:/\.html$/.test(f) ? 'text/html' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream', body:fs.readFileSync(f)}) : rt.fulfill({status:404, body:''}); }
    if(p==='/view' && u.searchParams.get('subfolder')==='Claude'){ VIEWS.push(u.searchParams.get('filename')); const f = CL[u.searchParams.get('filename')]; return f ? rt.fulfill({status:200, contentType:'application/json', headers:{'Access-Control-Allow-Origin':'*'}, body:f}) : rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}); }
    if(p==='/upload/image' && /name="subfolder"\r\n\r\nClaude/.test((q.postDataBuffer() || '').toString())){ const b = q.postDataBuffer().toString(), f = k => (b.match(new RegExp('name="' + k + '"\\r\\n\\r\\n([^\\r]*)')) || [])[1];
      const fn = (b.match(/filename="([^"]+)"/) || [])[1], body = (b.match(/Content-Type: application\/json\r\n\r\n([\s\S]*?)\r\n--/) || [])[1]; UPS.push({subfolder:f('subfolder'), type:f('type'), overwrite:f('overwrite'), filename:fn}); CL[fn] = body; return J({name:fn, subfolder:'Claude', type:'output'}); }
    return fake(rt); };
  await page.route(R + '/**', fake2); await page.route('http://main.test/**', fake);
  // H3 Deck's own save: a Library character and its picture, one take of its own, the PCs
  const PNG = fs.readFileSync(path.join(root, 'reel-5b1e7c94d2a0', 'icon-violet-180.png')).toString('base64');
  const DECK = {pcs:[{name:'Render', url:R, on:true, speed:1}], f:{model:'', aspect:'16:9', mp:0.41, turbo:true, qtext:'Soft film grain and gentle handheld sway.', negOn:true, neg:'blurry hands', h3Style:'A quiet indie film.'}, takes:[{id:'tDeck', t:1, state:'done', prompt:'H3 Deck take', pieces:[], imgs:[], vids:[], auds:[], follow:[]}],
    lib:[{id:'Lmia', kind:'char', name:'Mia', stand:'woman', desc:'red hair', pics:['mPic'], keep:'exact', what:''}, {id:'Lpip', kind:'char', name:'Pip', stand:'cat girl', desc:'an anthro cat with orange fur', pics:['mPic'], keep:'exact', what:'', art:'3d'}, {id:'Lfrk', kind:'attr', name:'Freckles', stand:'', desc:'light freckles', pics:[], keep:'exact', what:''}, {id:'Lglow', kind:'lora', name:'Glow', stand:'', desc:'', pics:[], keep:'exact', what:'soft glow light', loras:[{name:'glow.safetensors', str:0.8}]}], media:{mPic:{id:'mPic', kind:'img', name:'mia.png', type:'image/png', w:180, h:180, thumb:'data:image/png;base64,' + PNG}, mOld:{id:'mOld', kind:'img', name:'old.png', type:'image/png'}}, up:{['mPic|' + R]:'h3deck/h3deck_mPic.png'}};
  await page.addInitScript(([deck, r]) => { if(!sessionStorage.getItem('init')){ localStorage.clear(); localStorage.setItem('h3deck', JSON.stringify(deck)); sessionStorage.setItem('init', '1'); } window.H3_PCS = [{name:'Render', url:r, on:true, speed:1}]; }, [DECK, R]);
  // the picture in IndexedDB (shared by both apps)
  await page.goto('http://127.0.0.1:8061/reel-5b1e7c94d2a0/');
  await page.waitForFunction(() => window.REEL && REEL.E() && REEL.E().ready(), null, {timeout:30000});

  await page.waitForTimeout(800);
  const eng = page.frames().find(f => /engine=1/.test(f.url()));
  const mk = async w => page.evaluate(async w => { const E = REEL.E(), r = await E.make({words:w, who:['Lmia'], secs:3, n:1}); const c = REEL.addClip(REEL.clips().length, {kind:'new', words:w}); c.takes = r.ids.slice(); c.pick = r.ids[0]; return r.ids[0]; }, w);
  // ── the Claude inbox: a file the chat writes, read through /view; state.json written back through /upload/image
  const T = () => new Date().toISOString();
  const finish = async ids => { for(const id of [].concat(ids)) await eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id); if(!t) return; t.state = 'done'; t.pieces.forEach(p => { p.state = 'done'; p.file = {filename:'ok_00001_.webm', subfolder:'Output_Render/' + t.dir, type:'output'}; }); t.final = t.pieces[0].file; H3.saveNow(); }, id); await page.waitForTimeout(1200); };
  const tick = async () => { await page.evaluate(() => REEL.clTick()); await page.waitForTimeout(300); };
  const st = () => CL['state.json'] ? JSON.parse(CL['state.json']) : null;
  const gsN = () => sent.filter(x => x.g).length;
  const tA = await mk('Mia stands on the beach.'); await finish(tA);
  await page.evaluate(() => { REEL.R().clips[0].pick = REEL.R().clips[0].takes[0]; REEL.refresh(); });
  // a take the phone lost mid-send: on the list as "not sent", though ComfyUI made it
  await eng.evaluate(() => { const t = JSON.parse(JSON.stringify(H3.S.takes[0])); Object.assign(t, {id:'tmxh1h25tabcd', t:Date.UTC(2026, 11, 10, 4, 10), name:'h3_202612100410_abcd', dir:'H3Deck/h3_202612100410_abcd', state:'failed', final:null});
    t.pieces = [{start:0, gen:121, deliv:121, ctx:5, prompt:'x', state:'failed', err:'not sent (the upload to render broke off)', pid:null}]; H3.S.takes.unshift(t); });
  ok(await page.evaluate(() => REEL.info('tmxh1h25tabcd').state)==='failed', 'the lost-mid-send take shows failed to start with');
  const R0 = await page.evaluate(() => REEL.R().name);
  CL['inbox.json'] = JSON.stringify({v:1, reqs:[{id:'a1', at:T(), op:'adopt', reel:R0, after:1, words:'A man walks up behind her.', folders:['Output_Render/H3Deck/h3_202612100410_abcd', 'Output_Main\\H3Deck\\h3_202612100412_wxyz', 'Output_Main/H3Deck/nope']}]});
  await tick(); await page.waitForTimeout(2500);
  let s = await page.evaluate(() => { const r = REEL.R(), c = r.clips[1], a = REEL.CL().a1; return {a, n:r.clips.length, kind:c && c.kind, takes:c && c.takes, pick:c && c.pick, by:c && c.by, st:c && c.takes.map(id => REEL.info(id).state), after:c && c.meta[c.takes[0]].after, first:r.clips[0].pick, words:c && c.takes.map(id => c.tw[id])}; });
  const ms = Date.UTC(2026, 11, 10, 4, 12), id2 = 't' + ms.toString(36) + 'wxyz';
  ok(s.a && s.a.state==='sent' && s.n===2 && s.kind==='next' && s.by==='claude', 'op adopt: a new ➕ clip 2 after clip 1 (' + JSON.stringify(s.a) + ')');
  ok(JSON.stringify(s.takes)===JSON.stringify(['tmxh1h25tabcd', id2]) && s.pick==='tmxh1h25tabcd', 'its options: the take already on the list + one made from the folder, id from the folder time (' + JSON.stringify(s.takes) + ')');
  ok(s.st.every(x => x==='done'), 'both options are finished, the "not sent" one too (' + JSON.stringify(s.st) + ')');
  ok(s.after===s.first && s.words.every(w => /man walks/.test(w)), 'they carry on from clip 1\'s pick and keep the words');
  ok(/nope/.test(s.a.msg || ''), 'a folder that is not an H3Deck clip folder is reported (' + s.a.msg + ')');
  const u2 = await page.evaluate(id => REEL.info(id).url, id2); ok(/subfolder=Output_Main%2FH3Deck%2Fh3_202612100412_wxyz/.test(u2), 'the new option plays from its folder (' + u2 + ')');
  CL['inbox.json'] = JSON.stringify({v:1, reqs:[{id:'a2', at:T(), op:'adopt', reel:R0, after:1, folders:['Output_Render/H3Deck/h3_202612100410_abcd']}]});
  await tick(); await page.waitForTimeout(1500);
  s = await page.evaluate(() => ({a:REEL.CL().a2, n:REEL.R().clips.length}));
  ok(s.a && /already/.test(s.a.msg || '') && s.n===2, 'adopting the same folder again adds nothing (' + JSON.stringify(s) + ')');
  // 📤 the cause: Reel put away while a send is still going doesn't hand over until the send is through
  await page.evaluate(() => { window.__H = false; Object.defineProperty(document, 'hidden', {configurable:true, get:() => window.__H}); Object.defineProperty(document, 'visibilityState', {configurable:true, get:() => window.__H ? 'hidden' : 'visible'}); });
  await page.waitForTimeout(16000); // (the phone's 15 s beat: Render answers, so a hand-over is possible)
  ok(beats.some(b => b.who==='phone' && b.want), 'there is work (🤖 on), so putting Reel away would hand over');
  const away = () => beats.filter(b => b.who==='phone' && b.away).length;
  const a0 = away(), ud0 = UD['h3reel_run.json'];
  await page.evaluate(() => { window.__go = null; REEL.eOne(() => new Promise(ok => { window.__go = ok; })); });
  await page.evaluate(() => { window.__H = true; document.dispatchEvent(new Event('visibilitychange')); }); await page.waitForTimeout(1200);
  ok(away()===a0 && UD['h3reel_run.json']===ud0, 'put away mid-send: no hand-over yet (' + (away() - a0) + ')');
  await page.evaluate(() => window.__go({ids:[]})); await page.waitForTimeout(2500);
  ok(away()===a0 + 1, 'the send finished while away: now it hands over (' + (away() - a0) + ')');
  // came back before the send finished: nothing to hand back, no reload
  await page.evaluate(() => { window.__H = false; document.dispatchEvent(new Event('visibilitychange')); }); await page.waitForTimeout(3000);
  const a1 = away(); await page.evaluate(() => { window.__mark = 1; REEL.eOne(() => new Promise(ok => { window.__go = ok; })); window.__H = true; document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(500); await page.evaluate(() => { window.__H = false; document.dispatchEvent(new Event('visibilitychange')); window.__go({ids:[]}); }); await page.waitForTimeout(2500);
  ok(away()===a1 && await page.evaluate(() => window.__mark===1), 'back before the send was through: no hand-over and no reload');
  // 🌙 the 2026-12-11 case: back from away, a send tapped during the check-in waits for it (and never goes out if the check-in reloads)
  const handOff = async () => { await page.evaluate(() => { window.__H = true; document.dispatchEvent(new Event('visibilitychange')); }); await page.waitForTimeout(1500); };
  await handOff(); ok(await page.evaluate(() => REEL.RHOLD()), 'put away with work: handed over (held)');
  RUN.worker = true; await page.evaluate(() => { window.__ran = 0; window.__H = false; document.dispatchEvent(new Event('visibilitychange')); }); await page.waitForTimeout(800);
  await page.evaluate(() => { REEL.eOne(() => { window.__ran = 1; return {ids:[]}; }); }); await page.waitForTimeout(3000);
  ok(await page.evaluate(() => window.__ran)===0, 'a send tapped during the check-in waits');
  RUN.worker = false; await page.waitForTimeout(5000);
  ok(await page.evaluate(() => window.__ran===1 && !REEL.RHOLD()), 'once the check-in is over (nothing newer on Render) the send goes');
  // the check-in takes Render's newer copy and reloads: the waiting send never ran
  await handOff(); RUN.worker = true;
  await page.evaluate(() => { sessionStorage.setItem('ranB', '0'); window.__H = false; document.dispatchEvent(new Event('visibilitychange')); }); await page.waitForTimeout(800);
  await page.evaluate(() => { REEL.eOne(() => { sessionStorage.setItem('ranB', '1'); return {ids:[]}; }); });
  { const ls = await page.evaluate(() => { const o = {}; for(const k of ['h3reel', 'h3reel_engine', 'h3deck']){ const v = localStorage.getItem(k); if(v!=null) o[k] = v; } return o; });
    UD['h3reel_run.json'] = JSON.stringify({v:1, t:Date.now() + 1000, by:'worker', ls}); }
  RUN.worker = false; await page.waitForNavigation({timeout:20000}).catch(() => {}); await page.waitForTimeout(1500);
  ok(await page.evaluate(() => sessionStorage.getItem('ranB'))==='0', 'the check-in reloaded from Render\'s copy and the waiting send never went out (so nothing renders off the timeline)');
  await br.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
