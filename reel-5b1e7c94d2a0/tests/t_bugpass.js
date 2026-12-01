// 🧹 Reel bug pass (2026-12-01): two sends at once each keep their own options and words (🔒 one engine send at a time); ⬇ export picks up
// again after another reel was opened mid-export (▶ Run it all's export step used to wait forever); ⧉ a copy leaves the original's run
// behind and keeps its ⇿ picks on its own clips; leaving a reel mid-run says it waits; the clip after's stale trim isn't sent. Fake PCs.
// Run: CLIP=<a ~5 s video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_bugpass.js   (from the repo root)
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
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream'}); r.end(b); }); }).listen(8069);
  const br = await chromium.launch(), ctx = await br.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2}), page = await ctx.newPage();
  page.on('pageerror', e => { console.log('PAGE ERROR', e.message); fails++; });
  const sent = [], faces = [];
  const MASK = (() => { const zlib = require('zlib'), W = 64, rows = []; for(let y = 0; y < W; y++){ const r = Buffer.alloc(W + 1); for(let x = 0; x < W; x++) r[x + 1] = (x >= 20 && x <= 35 && y >= 4 && y <= 19) ? 255 : 0; rows.push(r); }
    const crc = b => { let c, t = []; for(let n = 0; n < 256; n++){ c = n; for(let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } c = 0xffffffff; for(const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const ch = (ty, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
    const h = Buffer.alloc(13); h.writeUInt32BE(W, 0); h.writeUInt32BE(W, 4); h[8] = 8; h[9] = 0;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', h), ch('IDAT', zlib.deflateSync(Buffer.concat(rows))), ch('IEND', Buffer.alloc(0))]); })();
  const exps = [], drops = [], dels = []; let OLD = false, EXPN = 0;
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
    if(p==='/renderdeck/h3export'){ if(rt.request().method()==='POST'){ exps.push(Object.assign(JSON.parse(rt.request().postData()), {_host:u.origin})); EXPN = 0; return J({id:'ex1', state:'working'}); } EXPN++; return J(EXPN <= 3 ? {id:'ex1', state:'working', done:EXPN, total:10} : {id:'ex1', state:'done', done:10, total:10, file:{filename:'reel_ex1.mp4', subfolder:'H3Film/reel', type:'output'}}); }
    if(p==='/renderdeck/h3drop'){ drops.push(Object.assign(JSON.parse(rt.request().postData()), {_host:u.origin})); return OLD ? rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}) : J({dropped:1}); }
    if(p==='/renderdeck/delete'){ dels.push(JSON.parse(rt.request().postData())); return J({moved:1}); }
    if(p==='/view') return rt.fulfill({status:200, contentType:'video/webm', headers:{'Access-Control-Allow-Origin':'*'}, body:fs.readFileSync(CLIP)});
    if(p==='/upload/image'){ await new Promise(z => setTimeout(z, 250)); return J({name:'up_' + Date.now() + Math.random().toString(36).slice(2, 6) + '.png', subfolder:'h3deck', type:'input'}); }
    if(p==='/prompt'){ await new Promise(z => setTimeout(z, 200)); const pid = 'p' + (sent.length + 1); sent.push({pid, host:u.origin, g:JSON.parse(rt.request().postData()).prompt}); return J({prompt_id:pid}); }
    if(p.startsWith('/history')) return J({});
    return rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}); };
  await page.route(R + '/**', fake); await page.route(M + '/**', fake);
  const PNG = fs.readFileSync(path.join(root, 'reel-5b1e7c94d2a0', 'icon-violet-180.png')).toString('base64');
  const DECK = {pcs:[{name:'Render', url:R, on:true, speed:1}], f:{model:'', aspect:'16:9', mp:0.41, turbo:true}, takes:[],
    lib:[{id:'Lmia', kind:'char', name:'Mia', stand:'woman', desc:'red hair', pics:['mPic'], keep:'exact', what:''}], media:{mPic:{id:'mPic', kind:'img', name:'mia.png', type:'image/png', w:180, h:180, thumb:'data:image/png;base64,' + PNG}}, up:{['mPic|' + R]:'h3deck/h3deck_mPic.png'}};
  await page.addInitScript(([deck, r]) => { if(!sessionStorage.getItem('init')){ localStorage.clear(); localStorage.setItem('h3deck', JSON.stringify(deck)); sessionStorage.setItem('init', '1'); } window.H3_PCS = [{name:'Render', url:r, on:true, speed:1}]; }, [DECK, R]);
  await page.goto('http://127.0.0.1:8069/reel-5b1e7c94d2a0/'); await page.waitForFunction(() => window.REEL && REEL.E() && REEL.E().ready(), null, {timeout:30000}); await page.waitForTimeout(800);
  const eng = page.frames().find(f => /engine=1/.test(f.url()));
  const finish = async () => { await eng.evaluate(() => { H3.S.takes.forEach(t => { if(t.state!=='working') return; t.state = 'done'; t.pieces.forEach(p => { p.state = 'done'; p.file = {filename:t.name + '_p.webm', subfolder:'Output_Render/' + t.dir, type:'output'}; }); t.final = {filename:t.name + '.webm', subfolder:'Output_Render/' + t.dir, type:'output'}; }); H3.saveNow(); });
    await page.evaluate(() => REEL.refresh()); await page.waitForTimeout(1500); };
  await page.evaluate(() => { REEL.R().cast = ['Lmia']; });
  // 🔒 two sends at once (two sheets, or ▶ Run it all sending while she taps Render): each gets only its own options, with its own words
  const two = await page.evaluate(async () => { const E = REEL.E(), b1 = document.createElement('button'), b2 = document.createElement('button');
    const [a, b] = await Promise.all([REEL.send(b1, () => E.make({words:'Mia walks to the window', who:['Lmia'], secs:3, n:2})), REEL.send(b2, () => E.make({words:'Mia sits on the bed', who:['Lmia'], secs:3, n:2}))]);
    const w = id => (window.frames[0].H3.S.takes.find(t => t.id===id) || {}).prompt || ''; return {a, b, wa:(a || []).map(w), wb:(b || []).map(w)}; });
  ok(two.a && two.b && two.a.length===2 && two.b.length===2 && !two.a.some(id => two.b.includes(id)) && two.wa.every(x => /window/.test(x)) && two.wb.every(x => /bed/.test(x)),
    'two sends at once: each gets its own 2 options with its own words (' + JSON.stringify({a:two.a, b:two.b, wa:two.wa.map(x => x.slice(-30)), wb:two.wb.map(x => x.slice(-30))}) + ')');
  await page.evaluate(ids => { const c = REEL.addClip(0, {kind:'new', words:'Mia walks to the window', who:['Lmia']}); REEL.addTakes(c, ids, {}, c.words); }, two.a);
  await page.evaluate(ids => { const c = REEL.addClip(1, {kind:'new', words:'Mia sits on the bed', who:['Lmia']}); REEL.addTakes(c, ids, {}, c.words); }, two.b);
  await finish();
  // the clip after's start is its trim only when it fits its video (a trim carried over from a longer option isn't sent)
  const lead = await page.evaluate(async () => { const E = REEL.E(), cs = REEL.clips(); cs[1].in = 99; let got = null; const l0 = E.lead; E.lead = async o => { got = o; return {err:'test'}; };
    try{ await REEL.redoPlan(0).run({words:'x', who:[], secs:2, n:1}); }finally{ E.lead = l0; } return got && got.at; });
  ok(lead===0, '⏪ a lead-in into the clip after starts at its real start, not a stale trim past its end (' + lead + ')');
  // ⬇ ▶ Run it all's export step: another reel opened while the export was joining, then this one again: it still finishes
  const A = await page.evaluate(() => REEL.R().id);
  await page.evaluate(() => { REEL.S().pipe = {sm:false, up:false, seam:false, exp:true, k4:false}; REEL.pipeStart(); });
  await page.waitForFunction(() => REEL.R().exp && REEL.R().exp.state==='working', null, {timeout:15000}).catch(() => {});
  await page.waitForTimeout(1700);
  const tl = []; await page.exposeFunction('__toast', t => tl.push(t)).catch(() => {});
  await page.evaluate(() => { const o = window.ReelToast; window.ReelToast = (t, ms) => { window.__toast(t); o(t, ms); }; });
  await page.evaluate(() => { const S = REEL.S(); S.reels.push({id:'rB', name:'Other reel', clips:[], cur:0, t:Date.now()}); document.querySelector('#reelBtn').click(); });
  await page.waitForTimeout(200); await page.click('[data-open="rB"]'); await page.waitForTimeout(300);
  const said = await page.evaluate(() => [...document.querySelectorAll('.toast')].map(d => d.textContent).join(' | '));
  ok(!/⏸/.test(said), 'opening another reel mid-run no longer pauses it (' + said.slice(0, 160) + ')');
  // (Jordan 2026-12-01: runs keep going on every reel) the run finishes while the other reel is the open one
  await page.waitForFunction(a => { const r = REEL.S().reels.find(x => x.id===a); return REEL.R().id==='rB' && r.pipe && r.pipe.state!=='run'; }, A, {timeout:25000}).catch(() => {});
  const st = await page.evaluate(a => { const r = REEL.S().reels.find(x => x.id===a); return {open:REEL.R().id, pipe:r.pipe && r.pipe.state, exp:r.exp && r.exp.state}; }, A);
  ok(st.open==='rB' && st.pipe==='done' && st.exp==='done', '⬇ ▶ Run it all and its export finish while another reel is open (' + JSON.stringify(st) + ')');
  await page.evaluate(a => { REEL.S().open = a; REEL.refresh(); }, A);
  // ⬇ the export's progress also picks up after a reload (the 🎬 sheet polls it again)
  await page.evaluate(() => { const r = REEL.R(); r.exp = {id:'ex1', pc:'http://render.test', state:'working', done:0, total:0}; delete r.pipe; });
  await page.evaluate(() => REEL.flushUndo()); EXPN = 0;
  await page.evaluate(() => { document.querySelector('#finBtn').click(); });
  await page.waitForSelector('#fnSave', {timeout:15000}).catch(() => {});
  ok(await page.evaluate(() => !!document.querySelector('#fnSave') && REEL.R().exp.state==='done'), '🎬 opening the sheet on an export still joining follows it to the end');
  await page.evaluate(() => document.querySelector('#sheet [data-close]').click());
  // ⧉ a copy: none of the original's run, keep-going lines or finish; its ⇿ land picks follow its own clips
  await page.evaluate(() => { const r = REEL.R(), cs = r.clips; r.rdLand = {[cs[1].id]:false}; r.chain = {after:cs[1].id, lines:['later'], who:[], look:{}, secs:3, n:1}; r.k4 = {state:'done', file:{filename:'x_4K.mp4'}}; r.seam = {state:'done', jobs:[]}; r.pipe = {steps:['exp'], i:1, state:'done'}; });
  await page.evaluate(a => { document.querySelector('#reelBtn').click(); }, A); await page.waitForTimeout(200);
  await page.click('[data-dup="' + A + '"]'); await page.waitForTimeout(300);
  const cp = await page.evaluate(a => { const r = REEL.R(), o = REEL.S().reels.find(x => x.id===a); return {copy:r.id!==a, keys:['pipe', 'seam', 'ufx', 'loopR', 'pairs', 'chain', 'k4', 'exp'].filter(k => r[k]), land:r.rdLand, c1:r.clips[1].id, orig:!!(o.pipe && o.k4), olands:Object.keys(o.rdLand)}; }, A);
  ok(cp.copy && !cp.keys.length && cp.land && cp.land[cp.c1]===false && Object.keys(cp.land).length===1 && cp.orig, '⧉ the copy starts clean (no run, seams, keep-going or finish) and keeps the ⇿ free-ending pick on its own clip 2 (' + JSON.stringify(cp) + ')');
  ok(await page.evaluate(() => !!REEL.redoPlan(1)), 'the copy works');
  await br.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
