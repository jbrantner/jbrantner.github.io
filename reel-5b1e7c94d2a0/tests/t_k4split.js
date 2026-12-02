// 🏭 📺 Finish split at a cut over both PCs (Jordan 2026-11-30, Split the work stage 2): the finishing PC does the first stretch, the other
// PC the second, then the finishing PC joins them with the film's sound. Fake PCs answer the helper's /renderdeck/h3finish + h3finjoin.
// Run: CLIP=<a ~5 s video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_k4split.js   (from the repo root)
const { chromium } = require('playwright');
const path = require('path'), http = require('http'), fs = require('fs');
const R = 'http://render.test', M = 'http://main.test', CLIP = process.env.CLIP;
if(!CLIP || !fs.existsSync(CLIP)){ console.log('set CLIP to a short video'); process.exit(2); }
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if(!c) fails++; };
const SCHEMA = {
  UNETLoader:{input:{required:{unet_name:[['minimax_h3_ref2va_pruned_int8_convrot.safetensors', 'minimax_h3_fl2va_pruned_int8_convrot.safetensors', 'singularityV2X10eros_prismPIKA.safetensors']], weight_dtype:[['default']]}}},
  LoraLoaderModelOnly:{input:{required:{lora_name:[['minimax_h3_ref2v_turbo_4step.safetensors', 'open_regenerate_h3_ref2va.safetensors']], strength_model:['FLOAT', {default:1}]}}},
  MiniMaxH3MotionContext:{input:{required:{}, optional:{context_frames:['IMAGE'], context_latent:['LATENT'], audio_vae:['VAE'], context_audio:['AUDIO']}}},
  CLIPLoader:{input:{required:{clip_name:[['minimax_h3_text_encoder.safetensors']], type:[['minimax']], device:[['default']]}}},
  VAELoader:{input:{required:{vae_name:[['minimax_h3_video_vae_fp16.safetensors', 'minimax_h3_audio_vae.safetensors']]}}},
  ImageBatch:{input:{required:{image1:['IMAGE'], image2:['IMAGE']}}},
  MinimaxH3LatentUpscaler3D:{input:{required:{model_name:[['minimax_h3_latent_upscaler_3d_bf16.safetensors']]}}},
};
const OTHER = ['ColorMatch','ConditioningSetTimestepRange','ConditioningCombine','MiniMaxH3ReferenceToVideo','NAGGuiderMiniMaxH3','CLIPTextEncode','MiniMaxH3MotionContextTrim','MiniMaxH3MotionContextSaveLatent','MiniMaxH3MotionContextLoadLatent','MiniMaxH3AddGuide','MMH3FitReferences','RenderDeckH3Join',
  'LoadImage','LoadVideo','BasicGuider','BasicScheduler','KSamplerSelect','RandomNoise','SamplerCustomAdvanced','VAEDecodeTiled','VAEDecodeAudio','CreateVideo','SaveVideo','ConcatenateVideo','GetVideoComponents','ImageScale',
  'SplitSigmas','DisableNoise','Video Slice','ImageFromBatch','TrimAudioDuration','VAEEncode','LTXVSeparateAVLatent','LTXVConcatAVLatent','ManualSigmas','RepeatImageBatch','ReverseImageBatch','ImageUpscaleWithModel','UpscaleModelLoader','RenderDeckClipColorMatch','BatchImagesNode','MiniMaxH3ImageToVideo'];
(async () => {
  const root = path.join(__dirname, '..', '..'); const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream'}); r.end(b); }); }).listen(8065);
  const br = await chromium.launch(), ctx = await br.newContext({viewport:{width:390, height:844}, deviceScaleFactor:1}); await ctx.addInitScript(() => { try{ localStorage.setItem('reel_split', '1'); }catch(e){} }); const page = await ctx.newPage();
  page.on('pageerror', e => { console.log('PAGE ERROR', e.message); fails++; });
  // a ComfyUI line per PC: pending in order, one running; /history only for finished ones
  const Q = {[R]:{run:[], pend:[]}, [M]:{run:[], pend:[]}}, HIST = {}, sent = []; let N = 0; const HIDE = new Set(); // (files not reached through Dropbox yet)
  const FJ = {}, FINS = [], JOINS = [], CANC = [], NOSPLIT = new Set(); let FN = 0;
  const fake = async rt => { const u = new URL(rt.request().url()), p = u.pathname, H = u.origin, J = o => rt.fulfill({status:200, contentType:'application/json', headers:{'Access-Control-Allow-Origin':'*'}, body:JSON.stringify(o)});
    if(p==='/system_stats') return J({devices:[]});
    if(p==='/object_info' || p.startsWith('/object_info/')){ const c = decodeURIComponent(p.slice(13)); if(!c){ const all = Object.assign({}, SCHEMA); OTHER.forEach(o => all[o] = {input:{required:{}}}); return J(all); } return J(SCHEMA[c] ? {[c]:SCHEMA[c]} : OTHER.includes(c) ? {[c]:{input:{required:{}}}} : {}); }
    if(p==='/agent/status') return J({agent:1, comfy:'up', wanted:true});
    if(p==='/queue' && rt.request().method()==='POST'){ const b = JSON.parse(rt.request().postData() || '{}'); if(b.delete) Q[H].pend = Q[H].pend.filter(x => !b.delete.includes(x[1])); return J({}); }
    if(p==='/queue') return J({queue_running:Q[H].run.slice(), queue_pending:Q[H].pend.slice()});
    if(p==='/free') return J({});
    if(p==='/renderdeck/h3finjoin' && rt.request().method()==='GET'){ if(u.searchParams.get('probe')) return NOSPLIT.has(H) ? rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:'404: Not Found'}) : J({ok:true, split:1}); const j = FJ[u.searchParams.get('id')]; return j ? J(j) : rt.fulfill({status:404, contentType:'application/json', headers:{'Access-Control-Allow-Origin':'*'}, body:'{"error":"No such join"}'}); }
    if(p==='/renderdeck/h3finjoin'){ const b = JSON.parse(rt.request().postData()), id = 'j' + (++FN); FJ[id] = {id, state:'working', done:0, total:0}; JOINS.push(Object.assign(b, {_host:H, id})); return J(FJ[id]); }
    if(p==='/renderdeck/h3finish/cancel'){ const b = JSON.parse(rt.request().postData()); CANC.push(H + '|' + b.id); return J({ok:true}); }
    if(p==='/renderdeck/h3finish' && rt.request().method()==='POST'){ const b = JSON.parse(rt.request().postData()), id = 'f' + (++FN); FJ[id] = {id, state:'working', done:0, total:0}; FINS.push(Object.assign(b, {_host:H, id})); return J(FJ[id]); }
    if(p==='/renderdeck/h3finish'){ const j = FJ[u.searchParams.get('id')]; return j ? J(j) : rt.fulfill({status:404, contentType:'application/json', headers:{'Access-Control-Allow-Origin':'*'}, body:'{"error":"No such 4K finish"}'}); }
    if(p==='/renderdeck/images') return J({shared:true, pc:'Output_Render', images:[]});
    if(p.startsWith('/userdata/')) return rt.request().method()==='GET' ? rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}) : J({});
    if(p.startsWith('/renderdeck/h3run')) return J({});
    if(p==='/view'){ if(HIDE.has(H + '|' + u.searchParams.get('filename'))) return rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}); return rt.fulfill({status:200, contentType:'video/webm', headers:{'Access-Control-Allow-Origin':'*'}, body:fs.readFileSync(CLIP)}); }
    if(p==='/upload/image') return J({name:'up_' + Date.now() + '.png', subfolder:'h3deck', type:'input'});
    if(p==='/prompt'){ const b = JSON.parse(rt.request().postData()), pid = 'p' + (++N); sent.push({pid, host:H, g:b.prompt}); const e = [N, pid]; if(b.front) Q[H].pend.unshift(e); else Q[H].pend.push(e); return J({prompt_id:pid}); }
    if(p.startsWith('/history/')){ const id = p.slice(9); return J(HIST[id] ? {[id]:HIST[id]} : {}); }
    if(p.startsWith('/history')) return J({});
    return rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}); };
  await page.route(R + '/**', fake); await page.route(M + '/**', fake);
  // a PC starts its next waiting job / finishes the one it's on (its video saved under the take's own folder)
  const start = H => { if(!Q[H].run.length && Q[H].pend.length) Q[H].run.push(Q[H].pend.shift()); return (Q[H].run[0] || [])[1]; };
  const finishJob = (H, name) => { const x = Q[H].run.shift(); if(!x) return null; const g = (sent.find(s => s.pid===x[1]) || {}).g || {}, sv = Object.entries(g).find(([k, n]) => n.class_type==='SaveVideo');
    HIST[x[1]] = {status:{completed:true, status_str:'success'}, outputs:{[sv ? sv[0] : '1']:{images:[{filename:(name || x[1]) + '.mp4', subfolder:'H3Deck/x', type:'output'}]}}}; return x[1]; };
  const line = H => Q[H].run.map(x => '*' + x[1]).concat(Q[H].pend.map(x => x[1])).join(' ');
  const PNG = fs.readFileSync(path.join(root, 'reel-5b1e7c94d2a0', 'icon-violet-180.png')).toString('base64');
  const PCS = [{name:'Render', url:R, on:true, speed:1}, {name:'Main', url:M, on:true, speed:1.26}];
  const DECK = {pcs:PCS, f:{model:'', aspect:'16:9', mp:0.41, turbo:true}, takes:[],
    lib:[{id:'Lmia', kind:'char', name:'Mia', stand:'woman', desc:'red hair', pics:['mPic'], keep:'exact', what:''}], media:{mPic:{id:'mPic', kind:'img', name:'mia.png', type:'image/png', w:180, h:180, thumb:'data:image/png;base64,' + PNG}}, up:{['mPic|' + R]:'h3deck/h3deck_mPic.png', ['mPic|' + M]:'h3deck/h3deck_mPic.png'}};
  await page.addInitScript(([deck, pcs]) => { if(!sessionStorage.getItem('init')){ localStorage.clear(); localStorage.setItem('reel_split', '1'); localStorage.setItem('h3deck', JSON.stringify(deck)); sessionStorage.setItem('init', '1'); } window.H3_PCS = pcs; }, [DECK, PCS]);
  await page.goto('http://127.0.0.1:8065/reel-5b1e7c94d2a0/');
  await page.waitForFunction(() => window.REEL && REEL.E() && REEL.E().ready(), null, {timeout:30000});
  await page.waitForTimeout(800);
  const eng = page.frames().find(f => /engine=1/.test(f.url()));
  await page.evaluate(() => REEL.E().setRoles({lanes:false})); await page.evaluate(() => { const S = REEL.S(); S.k4keep = 1; S.k4size = '2x'; }); // (🎞 Same size never splits: this tests the bigger finish) // (🤝 Teamwork keeps the 📺 finish on one PC; this tests the older split with Teamwork off)
  await eng.evaluate(() => { REBAL_AT = 1e15; }); // (⇄ an idle PC taking a waiting job is H3 Deck's own, tested in t_move / t_moveup; kept out of the way here)

  const exp = (cuts, secs) => page.evaluate(([cuts, secs]) => { const r = REEL.R(); r.exp = {id:'e1', pc:'http://render.test', state:'done', file:{filename:'Lab_00001_.mp4', subfolder:'Output_Render/H3Film', type:'output'}, w:768, h:768, cuts, secs}; delete r.k4; }, [cuts, secs]);
  const k4 = () => page.evaluate(() => JSON.parse(JSON.stringify(REEL.R().k4 || null)));
  // 1. two cuts: split at the one nearest the middle (4 s of 12), Render the first stretch, Main the second
  await exp([4, 9.5], 12); await page.evaluate(() => REEL.k4Go ? REEL.k4Go() : null); await page.waitForTimeout(500);
  let K = await k4();
  ok(FINS.length===2 && FINS[0]._host===R && FINS[0].part===0 && FINS[0].a===0 && FINS[0].b===4 && FINS[1]._host===M && FINS[1].part===1 && FINS[1].a===4 && FINS[1].b==null && FINS.every(f => f.filename==='Lab_00001_.mp4' && f.smooth===true),
    'two cuts: the finish is split at the cut nearest the middle, first stretch on Render, second on Main (' + JSON.stringify(FINS) + ')');
  ok(K && K.split && K.state==='working' && /Render \+ Main/.test(K.pcName), 'the finish shows as working on Render + Main (' + JSON.stringify(K && {split:K.split, st:K.state, pc:K.pcName}) + ')');
  // parts progress, then done: the join goes to Render with both parts' files
  Object.assign(FJ[FINS[0].id], {done:30, total:96}); Object.assign(FJ[FINS[1].id], {done:10, total:192});
  await page.evaluate(() => REEL.k4Poll()); K = await k4();
  ok(K.done===40 && K.total===288 && !JOINS.length, 'progress adds up both halves (' + K.done + '/' + K.total + ')');
  Object.assign(FJ[FINS[0].id], {state:'done', done:96, total:96, size:'1536x1536', fps:48, smoothed:true, file:{filename:'Lab_00001__4K_p0.mp4', subfolder:'Output_Render/H3Film', type:'output'}});
  await page.evaluate(() => REEL.k4Poll()); ok(!JOINS.length && (await k4()).state==='working', 'no join while the second half is still going');
  Object.assign(FJ[FINS[1].id], {state:'done', done:192, total:192, size:'1536x1536', fps:48, smoothed:true, file:{filename:'Lab_00001__4K_p1.mp4', subfolder:'Output_Render/H3Film', type:'output'}});
  await page.evaluate(() => REEL.k4Poll()); K = await k4();
  ok(JOINS.length===1 && JOINS[0]._host===R && JOINS[0].filename==='Lab_00001_.mp4' && JOINS[0].parts.map(p => p.filename).join()==='Lab_00001__4K_p0.mp4,Lab_00001__4K_p1.mp4' && K.state==='working' && /joining/.test(K.note),
    'both halves done: Render joins them with the film (' + JSON.stringify(JOINS) + ')');
  Object.assign(FJ[JOINS[0].id], {state:'done', frames:288, file:{filename:'Lab_00001__4K.mp4', subfolder:'Output_Render/H3Film', type:'output'}});
  await page.evaluate(() => REEL.k4Poll()); K = await k4();
  ok(K.state==='done' && K.file && K.file.filename==='Lab_00001__4K.mp4' && K.size==='1536x1536' && K.fps===48 && K.smoothed===true, 'the joined film is the finished video (' + JSON.stringify({st:K.state, file:K.file, size:K.size, fps:K.fps}) + ')');
  // 2. a half fails: the other is stopped and the finish says which
  FINS.length = 0; JOINS.length = 0; await exp([6], 12); await page.evaluate(() => REEL.k4Go()); await page.waitForTimeout(300);
  FJ[FINS[1].id].state = 'failed'; FJ[FINS[1].id].error = 'CUDA out of memory'; await page.evaluate(() => REEL.k4Poll()); K = await k4();
  ok(K.state==='failed' && /Main/.test(K.err) && /CUDA/.test(K.err) && CANC.includes(R + '|' + FINS[0].id) && !JOINS.length, 'a half that fails stops the other half and names the PC (' + K.err + ')');
  // 3. ✕ Stop stops both halves
  FINS.length = 0; CANC.length = 0; await exp([6], 12); await page.evaluate(() => REEL.k4Go()); await page.waitForTimeout(300); await page.evaluate(() => REEL.k4Stop());
  ok(CANC.includes(R + '|' + FINS[0].id) && CANC.includes(M + '|' + FINS[1].id) && (await k4()).state==='failed', '✕ Stop stops both halves');
  // 4. no split: a cut under 3 s from an end, no cut, Main's helper too old, Split the work off → one finish on one PC
  for(const [what, setup, cuts] of [['a cut 2 s from the end', null, [10]], ['no cut', null, []], ["Main's helper has no split", () => NOSPLIT.add(M), [6]], ['Split the work off', () => page.evaluate(() => REEL.E().setRoles({on:false})), [6]]]){
    FINS.length = 0; if(setup) await setup(); await exp(cuts, 12); await page.evaluate(() => REEL.k4Go()); await page.waitForTimeout(300); K = await k4();
    ok(FINS.length===1 && FINS[0].part==null && FINS[0].a==null && K && !K.split, what + ': one whole finish on one PC (' + JSON.stringify(FINS.map(f => ({h:f._host, part:f.part}))) + ')'); }
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await br.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
