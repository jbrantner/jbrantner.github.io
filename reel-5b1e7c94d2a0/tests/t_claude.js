// 🤖 Claude inbox (Jordan 2026-12-08: "you can queue videos and I can see them being rendered as though I did them myself"): a Claude chat writes
// Dropbox\Comfy_UI_Output\Claude\inbox.json; Reel reads it via /view, sends each new request like its own sheets, marks it 🤖 and writes
// Claude/state.json back via /upload/image. Fake PCs.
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
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream'}); r.end(b); }); }).listen(8053);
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
  await page.goto('http://127.0.0.1:8053/reel-5b1e7c94d2a0/');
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
  ok(await page.evaluate(() => !REEL.reelWork()) && beats.length >= 0, 'nothing rendering yet');
  CL['inbox.json'] = JSON.stringify({v:1, reqs:[{id:'c1', at:T(), op:'new', reel:'Claude test', words:'Mia walks along the beach at sunset, waves rolling in.', who:['Mia'], secs:3, n:2}]});
  let g0 = gsN(); await tick(); await page.waitForTimeout(1500);
  let s = await page.evaluate(() => { const r = REEL.S().reels.find(x => x.name==='Claude test'); return r && {clips:r.clips.length, by:r.clips[0].by, kind:r.clips[0].kind, takes:r.clips[0].takes.length, mby:r.clips[0].takes.map(id => r.clips[0].meta[id].by), cast:REEL.castOf ? null : null, own:r.cast, open:REEL.S().open===r.id, cl:REEL.CL().c1}; });
  ok(s && s.clips===1 && s.by==='claude' && s.kind==='new' && s.takes===2 && s.mby.every(x => x==='claude'), 'op new: a new reel "Claude test" with one 🤖 clip and 2 🤖 options (' + JSON.stringify(s) + ')');
  ok(s && !s.open, 'her open reel stays open');
  ok(s && (s.own || []).includes('Lmia'), 'Mia joined the new reel\'s cast');
  ok(gsN() - g0 >= 1, 'the render went to a PC (' + (gsN() - g0) + ' graphs)');
  ok(s && s.cl && s.cl.state==='sent' && s.cl.clip===1 && s.cl.takes.length===2, 'the request is marked sent with where it went');
  let S1 = st(); ok(S1 && S1.done.c1 && S1.done.c1.state==='sent' && S1.reels.some(r => r.name==='Claude test' && r.clips[0].takes.length===2 && r.clips[0].takes[0].by==='claude' && r.clips[0].takes[0].state==='working'), 'state.json written to the output folder\'s Claude subfolder with the reel, its options and the request');
  { const tk = S1 && (S1.reels.find(r => r.name==='Claude test') || {clips:[{takes:[]}]}).clips[0].takes; ok(tk && tk.length && tk.every(t => (t.pids || []).length && t.pids.every(id => sent.some(x => x.pid===id))), '📶 a rendering option lists its ComfyUI job ids, so the board can show its live steps (' + JSON.stringify(tk && tk.map(t => t.pids)) + ')'); }
  ok(S1 && S1.models && S1.models.length && S1.characters.some(c => c.name==='Mia') && S1.look && S1.look.shape, 'state.json lists models, characters and the ⚙ look');
  ok(UPS.every(u => u.subfolder==='Claude' && u.type==='output' && u.overwrite==='true' && u.filename==='state.json'), 'it is uploaded as Claude/state.json, overwrite, into output (' + JSON.stringify(UPS.slice(-1).map(u => [u.subfolder, u.type, u.overwrite, u.filename])) + ')');
  g0 = gsN(); await tick(); ok(gsN()===g0 && await page.evaluate(() => REEL.S().reels.find(x => x.name==='Claude test').clips.length)===1, 'the same request is not sent twice');
  // it shows as 🤖
  await page.evaluate(() => { const r = REEL.S().reels.find(x => x.name==='Claude test'); REEL.S().open = r.id; REEL.refresh(); }); await page.waitForTimeout(800);
  ok(await page.evaluate(() => document.querySelectorAll('#opts .opt .bot').length)===2, 'both options show 🤖');
  const c1takes = s.cl.takes; await finish(c1takes);
  // op next + op more + errors + an old one, in one file
  const old = new Date(Date.now() - 13 * 3600e3).toISOString();
  CL['inbox.json'] = JSON.stringify({v:1, reqs:[{id:'c1', at:T(), op:'new', reel:'Claude test', words:'dup'}, {id:'c2', at:T(), op:'next', reel:'Claude test', words:'She stops and looks out to sea.', secs:4, n:1},
    {id:'c3', at:T(), op:'more', reel:'Claude test', clip:1, n:1, land:false}, {id:'c4', at:T(), op:'new', reel:'Claude test', words:'x', who:['Nobody']}, {id:'c5', at:old, op:'new', reel:'Claude test', words:'old'}, {id:'c6', at:T(), op:'new', reel:'Claude test', words:'Turbo shot', model:'nope'}]});
  g0 = gsN(); await tick(); await page.waitForTimeout(1500);
  s = await page.evaluate(() => { const r = REEL.S().reels.find(x => x.name==='Claude test'), C = REEL.CL(); return {clips:r.clips.map(c => c.kind + ':' + c.takes.length + ':' + (c.by || '')), c2:C.c2, c3:C.c3, c4:C.c4, c5:C.c5, c6:C.c6}; });
  ok(s.c2 && s.c2.state==='sent' && s.clips[1]==='next:1:claude', 'op next: a ➕ carry-on clip 2 (' + JSON.stringify(s.clips) + ' ' + JSON.stringify(s.c2) + ')');
  ok(s.c3 && s.c3.state==='sent' && /^new:3:/.test(s.clips[0]), 'op more: one more option on clip 1 (' + JSON.stringify(s.c3) + ')');
  ok(s.c4 && s.c4.state==='error' && /Nobody/.test(s.c4.msg), 'an unknown character is an error, nothing sent (' + JSON.stringify(s.c4) + ')');
  ok(s.c5 && s.c5.state==='skipped', 'a request more than 12 h old is skipped');
  ok(s.c6 && s.c6.state==='error' && /model/.test(s.c6.msg) && s.clips.length===2, 'an unknown model is an error');
  const carry = sent.filter(x => x.g).slice(g0).some(x => Object.values(x.g).some(n => /MotionContext/.test(n.class_type)));
  ok(carry, 'the carry-on graph carries on (Motion Context)');
  // friendly model names (2026-12-08 real test: "MiniMax Turbo" wasn't found)
  { const mm = await page.evaluate(() => { const f = n => { const x = REEL.clModel(n); return x ? x.key : null; }; return {all:REEL.E().models().map(x => x.key + '|' + x.an + '|' + x.bn), mm:f('MiniMax'), h3:f('H3 Reference'), van:f('vanilla'), tz:f('MiniMax Turbo'), t2:f('turbo'), pk:f('PIKA'), duo:f('PIKA → MiniMax'), duo2:f('pika -> h3 reference'), bad:f('Nope')}; });
    { const plain = await page.evaluate(() => REEL.E().models().filter(x => !x.b && (x.an==='MiniMax')).map(x => x.key)); ok(plain.length===1 && /#v$/.test(plain[0]), 'only one plain "MiniMax" entry, MiniMax alone (' + plain + (process.env.NOPIKA ? ', no PIKA file' : '') + ')'); }
    ok(/#v$/.test(mm.mm || '') && mm.mm===mm.h3 && mm.mm===mm.van, '"MiniMax", "H3 Reference" and "vanilla" all find MiniMax alone (' + mm.mm + ')');
    const hasZ = mm.all.some(x => /#z\|/.test(x)); ok(!hasZ || (/#z$/.test(mm.tz || '') && mm.tz===mm.t2), '"MiniMax Turbo" and "turbo" find ⚡ MiniMax Turbo (' + mm.tz + ', listed:' + hasZ + ')');
    ok(process.env.NOPIKA ? !mm.pk : mm.pk && !/#d=/.test(mm.pk), '"PIKA" finds PRISM PIKA alone (' + mm.pk + ')');
    ok(process.env.NOPIKA ? !mm.duo : /#d=/.test(mm.duo || '') && mm.duo===mm.duo2, '"PIKA → MiniMax" finds the duo (' + mm.duo + ')');
    ok(mm.bad===null, 'an unknown name finds nothing'); }
  { const sm = st().models; ok(sm.every(x => x.name && !/\(/.test(x.name)) && sm.some(x => x.start && / → /.test(x.name)), 'state.json model names are the short ones, duos as "A → B" (' + sm.slice(0, 4).map(x => x.name).join(', ') + ')'); }
  // a model picked just for one request, then ⚙ is put back
  const look0 = await page.evaluate(() => REEL.E().look().model), M = await page.evaluate(() => REEL.E().models().map(x => ({key:x.key, al:x.al, label:x.label})));
  const other = M.find(x => x.key!==look0 && !/\|/.test(x.key)) || M[0];
  CL['inbox.json'] = JSON.stringify({v:1, reqs:[{id:'c7', at:T(), op:'new', reel:'Claude test', words:'A wide shot of the beach.', model:other.al || other.label, shape:'square', n:1, secs:2}]});
  let seen = null; await page.exposeFunction('__seen', v => { seen = v; }).catch(() => {});
  await tick(); await page.waitForTimeout(1500);
  s = await page.evaluate(() => ({c7:REEL.CL().c7, look:REEL.E().look()}));
  ok(s.c7 && s.c7.state==='sent', 'a request with its own model + shape is sent (' + JSON.stringify(s.c7) + ' via ' + (other.al || other.label) + ')');
  ok(s.look.model===look0 && s.look.aspect!=='1:1', '⚙ model and shape are put back afterwards (' + s.look.model + ' / ' + s.look.aspect + ')');
  const w7 = s.c7.takes[0];
  // ⬆ upscale clip 1's option in use: AFKJ preset, then a plain MiniMax one that waits while another reel is open on the phone
  CL['inbox.json'] = JSON.stringify({v:1, reqs:[{id:'u1', at:T(), op:'upscale', reel:'Claude test', clip:1, preset:'afkj'}]});
  g0 = gsN(); await tick(); await page.waitForTimeout(1500);
  s = await page.evaluate(() => { const r = REEL.S().reels.find(x => x.name==='Claude test'), c = r.clips[0], u = REEL.CL().u1; return {u, m:u && u.takes ? u.takes.map(id => c.meta[id]) : null}; });
  ok(s.u && s.u.state==='sent' && s.m && s.m.every(m => m.fin && m.by==='claude' && m.upTag==='AFKJ'), 'op upscale preset afkj: an AFKJ ⬆ option on clip 1, marked 🤖 (' + JSON.stringify(s) + ' ' + (gsN() - g0) + ')');
  const other0 = await page.evaluate(() => { const o = REEL.S().reels.find(x => x.name!=='Claude test'); REEL.S().open = o.id; REEL.refresh(); return o.name; });
  CL['inbox.json'] = JSON.stringify({v:1, reqs:[{id:'u2', at:T(), op:'upscale', reel:'Claude test', clip:1, strength:0.6}]});
  await tick(); await page.waitForTimeout(800);
  s = await page.evaluate(() => ({u:REEL.CL().u2, w:REEL.clState().waiting.u2, open:REEL.R().name}));
  ok(!s.u && /waits/.test(s.w || '') && s.open===other0, 'with another reel open on the phone, an upscale waits and her reel stays open (' + JSON.stringify(s) + ')');
  await page.evaluate(() => { const r = REEL.S().reels.find(x => x.name==='Claude test'); REEL.S().open = r.id; REEL.refresh(); });
  await tick(); await page.waitForTimeout(1500);
  s = await page.evaluate(() => ({u:REEL.CL().u2}));
  ok(s.u && s.u.state==='sent', 'once that reel is open it goes (' + JSON.stringify(s.u) + ')');
  // 🎯 per-shot pictures: Mia gets a second (back) picture; refs {Mia:['face']} sends only the face one
  await eng.evaluate(() => { const L = H3.S.lib.find(x => x.id==='Lmia'); H3.S.media.mPic2 = Object.assign({}, H3.S.media.mPic, {id:'mPic2'}); L.pics = ['mPic', 'mPic2']; });
  await page.evaluate(() => { REEL.S().views = {mPic:'face', mPic2:'back'}; });
  s = await page.evaluate(() => ({face:REEL.clPick({refs:{Mia:['face']}}), back:REEL.clPick({refs:{mia:['back', 'full']}}), none:REEL.clPick({refs:{Mia:['side']}}), ids:REEL.clPick({refs:{Mia:['mPic2']}}), bad:(() => { try{ REEL.clPick({refs:{Nobody:['face']}}); return 'no error'; }catch(e){ return e.message; } })()}));
  ok(JSON.stringify(s.face)==='{"Lmia":["mPic"]}' && JSON.stringify(s.back)==='{"Lmia":["mPic2"]}' && s.none===null && JSON.stringify(s.ids)==='{"Lmia":["mPic2"]}' && /Nobody/.test(s.bad), 'refs pick her pictures by view or id; no match = all of them (' + JSON.stringify(s) + ')');
  CL['inbox.json'] = JSON.stringify({v:1, reqs:[{id:'r1', at:T(), op:'new', reel:'Claude test', words:'A close-up of Mia smiling.', who:['Mia'], refs:{Mia:['face']}, n:1, secs:2}]});
  await tick(); await page.waitForTimeout(1500);
  s = await page.evaluate(() => REEL.CL().r1); const castPics = await eng.evaluate(() => (H3.S.cast.find(c => c.lib==='Lmia') || {}).pics);
  ok(s && s.state==='sent' && JSON.stringify(castPics)==='["mPic"]', 'a request with refs sends only her face picture (' + JSON.stringify(s) + ' ' + JSON.stringify(castPics) + ')');
  await tick(); const S2 = st(); const mia = S2 && S2.characters.find(c => c.name==='Mia');
  ok(mia && JSON.stringify(mia.pics.map(p => ({id:p.id, view:p.view})))==='[{"id":"mPic","view":"face"},{"id":"mPic2","view":"back"}]' && /^h3deck\//.test(mia.pics[0].file || ''), 'state.json lists her pictures with their views (' + JSON.stringify(mia && mia.pics) + ')');
  // 🎯 op views: Claude tags pictures that have no view yet; one she set herself stays
  await page.evaluate(() => { REEL.S().views = {mPic:'face'}; });
  CL['inbox.json'] = JSON.stringify({v:1, reqs:[{id:'v1', at:T(), op:'views', views:{mPic:'full', mPic2:'back', nope:'face'}}]});
  await tick(); await page.waitForTimeout(800);
  s = await page.evaluate(() => ({v1:REEL.CL().v1, views:REEL.S().views}));
  ok(s.v1 && s.v1.state==='done' && /tagged 1 picture, kept 1 you had set, 1 unknown/.test(s.v1.msg) && s.views.mPic==='face' && s.views.mPic2==='back', 'op views tags untagged pictures only (' + JSON.stringify(s) + ')');
  CL['inbox.json'] = JSON.stringify({v:1, reqs:[{id:'v2', at:T(), op:'views', views:{mPic2:'sideways'}}]});
  await tick(); await page.waitForTimeout(800);
  s = await page.evaluate(() => REEL.CL().v2);
  ok(s && s.state==='done' && /tagged 0 pictures, 1 unknown/.test(s.msg), 'op views skips a view Reel has no button for (' + JSON.stringify(s) + ')');
  // ✂ op trim: takes a picture off her card, never her last one
  await eng.evaluate(() => { H3.S.lib.find(x => x.id==='Lmia').reel = true; });
  CL['inbox.json'] = JSON.stringify({v:1, reqs:[{id:'t1', at:T(), op:'trim', drop:{Mia:['mPic2', 'nope'], Nobody:['x']}}]});
  await tick(); await page.waitForTimeout(800);
  s = await page.evaluate(() => ({t1:REEL.CL().t1, view:REEL.S().views.mPic2})); let pics = await eng.evaluate(() => H3.S.lib.find(x => x.id==='Lmia').pics);
  ok(s.t1 && s.t1.state==='done' && /Mia: took off 1/.test(s.t1.msg) && /Nobody: not in the Library/.test(s.t1.msg) && JSON.stringify(pics)==='["mPic"]' && s.view===undefined, 'op trim takes the picture off her card (' + JSON.stringify(s) + ' ' + JSON.stringify(pics) + ')');
  CL['inbox.json'] = JSON.stringify({v:1, reqs:[{id:'t2', at:T(), op:'trim', drop:{Mia:['mPic']}}]});
  await tick(); await page.waitForTimeout(800);
  s = await page.evaluate(() => REEL.CL().t2); pics = await eng.evaluate(() => H3.S.lib.find(x => x.id==='Lmia').pics);
  ok(s && /no pictures left, skipped/.test(s.msg) && JSON.stringify(pics)==='["mPic"]', 'op trim never takes her last picture (' + JSON.stringify(s) + ')');
  await eng.evaluate(() => { delete H3.S.lib.find(x => x.id==='Lmia').reel; });
  await eng.evaluate(() => { const L = H3.S.lib.find(x => x.id==='Lmia'); L.pics = ['mPic']; delete H3.S.media.mPic2; });
  // stop one of its options
  CL['inbox.json'] = JSON.stringify({v:1, reqs:[{id:'c8', at:T(), op:'stop', takes:[w7]}]});
  await tick(); await page.waitForTimeout(800);
  s = await page.evaluate(id => ({c8:REEL.CL().c8, st:REEL.info(id).state}), w7);
  ok(s.c8 && s.c8.state==='done' && /stopped/.test(s.c8.msg), 'op stop stops a rendering option (' + JSON.stringify(s) + ')');
  // the phone loses its save: the ids in state.json keep old requests from running again
  CL['inbox.json'] = JSON.stringify({v:1, reqs:[{id:'c1', at:T(), op:'new', reel:'Claude test', words:'Mia walks along the beach at sunset, waves rolling in.', who:['Mia'], secs:3, n:2}]});
  await page.evaluate(() => { localStorage.removeItem('h3reel'); }); await page.evaluate(() => { REEL.S().cl = {}; });
  await page.reload(); await page.waitForFunction(() => window.REEL && REEL.E() && REEL.E().ready(), null, {timeout:30000}); await page.waitForTimeout(1500);
  g0 = gsN(); await page.evaluate(() => { REEL.S().cl = {}; }); await tick(); await page.waitForTimeout(500); await tick();
  ok(gsN()===g0 && await page.evaluate(() => !!(REEL.CL().c1)), 'after losing its save, state.json\'s list keeps c1 from running again');
  // ⚙ off: nothing read
  const reads = VIEWS.length; await page.evaluate(() => { REEL.S().claudeOn = false; }); await tick(); ok(VIEWS.length===reads, '⚙ 🤖 off: the inbox is not read');
  await page.evaluate(() => { REEL.S().claudeOn = true; });
  // the phone going away with nothing rendering still hands over to Render (so requests go out with the phone off)
  await page.waitForTimeout(16000);
  ok(beats.some(b => b.who==='phone' && b.want), 'with 🤖 on, the phone tells Render someone should keep watching even with nothing rendering');
  await br.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
