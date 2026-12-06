// 🎨 Hold the look (Jordan 2026-12-06: "with tri it almost bakes its look the longer you continue on a clip"): every ➕ carry-on gets one
// steady RenderDeckClipColorMatch grade part of the way back to the first clip of its linked run; ⚙ Off / Light / Medium / Strong. Fake PC.
// Run: CLIP=<a ~5 s video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_hold.js   (from the repo root)
const { chromium } = require('playwright');
const path = require('path'), http = require('http'), fs = require('fs');
const R = 'http://render.test', CLIP = process.env.CLIP;
if(!CLIP || !fs.existsSync(CLIP)){ console.log('set CLIP to a short video'); process.exit(2); }
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if(!c) fails++; };
const SCHEMA = {
  UNETLoader:{input:{required:{unet_name:[['minimax_h3_ref2va_pruned_int8_convrot.safetensors', 'singularityV2X10eros_prismPIKA.safetensors', 'Sulphur3_10ErosMax_SingularityV2_TriPRISM_TurboFusion_realism_int8_convrot.safetensors']], weight_dtype:[['default']]}}},
  LoraLoaderModelOnly:{input:{required:{lora_name:[['glow.safetensors']], strength_model:['FLOAT', {default:1}]}}},
  BasicScheduler:{input:{required:{scheduler:[['simple', 'beta', 'beta57']]}}},
  MiniMaxH3MotionContext:{input:{required:{}, optional:{context_frames:['IMAGE'], context_latent:['LATENT'], audio_vae:['VAE'], context_audio:['AUDIO']}}},
  CLIPLoader:{input:{required:{clip_name:[['minimax_h3_text_encoder.safetensors']], type:[['minimax']], device:[['default']]}}},
  VAELoader:{input:{required:{vae_name:[['minimax_h3_video_vae_fp16.safetensors', 'minimax_h3_audio_vae.safetensors']]}}},
  ImageBatch:{input:{required:{image1:['IMAGE'], image2:['IMAGE']}}},
};
const OTHER = ['ColorMatch','RenderDeckClipColorMatch','ConditioningSetTimestepRange','ConditioningCombine','MiniMaxH3ReferenceToVideo','NAGGuiderMiniMaxH3','CLIPTextEncode','MiniMaxH3MotionContextTrim','MiniMaxH3MotionContextSaveLatent','MiniMaxH3MotionContextLoadLatent','MiniMaxH3AddGuide','MMH3FitReferences','RenderDeckH3Join',
  'LoadImage','LoadVideo','BasicGuider','KSamplerSelect','RandomNoise','SamplerCustomAdvanced','VAEDecodeTiled','VAEDecodeAudio','CreateVideo','SaveVideo','ConcatenateVideo','GetVideoComponents','ImageScale',
  'SplitSigmas','DisableNoise','PreviewImage','Video Slice','ImageFromBatch','TrimAudioDuration','VAEEncode','LTXVSeparateAVLatent','LTXVConcatAVLatent','ManualSigmas'];
const nodes = (g, t) => Object.values(g).filter(n => n.class_type===t);
(async () => {
  const root = path.join(__dirname, '..', '..'); const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream'}); r.end(b); }); }).listen(8087);
  const br = await chromium.launch(), ctx = await br.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2}), page = await ctx.newPage();
  page.on('pageerror', e => { console.log('PAGE ERROR', e.message); fails++; });
  const sent = []; let noHelper = false;
  const fake = async rt => { const u = new URL(rt.request().url()), p = u.pathname, J = o => rt.fulfill({status:200, contentType:'application/json', headers:{'Access-Control-Allow-Origin':'*'}, body:JSON.stringify(o)});
    if(p==='/system_stats') return J({devices:[]});
    if(p==='/object_info' || p.startsWith('/object_info/')){ const c = decodeURIComponent(p.slice(13)), oth = OTHER.filter(o => !(noHelper && o==='RenderDeckClipColorMatch'));
      if(!c){ const all = Object.assign({}, SCHEMA); oth.forEach(o => all[o] = {input:{required:{}}}); return J(all); } return J(SCHEMA[c] ? {[c]:SCHEMA[c]} : oth.includes(c) ? {[c]:{input:{required:{}}}} : {}); }
    if(p==='/agent/status') return J({agent:1, comfy:'up', wanted:true});
    if(p==='/queue') return J({queue_running:[], queue_pending:[]});
    if(p==='/renderdeck/images') return J({shared:true, pc:'Output_Render', images:[]});
    if(p.startsWith('/userdata/')) return rt.request().method()==='GET' ? rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}) : J({});
    if(p.startsWith('/renderdeck/')) return J({});
    if(p==='/view') return rt.fulfill({status:200, contentType:'video/webm', headers:{'Access-Control-Allow-Origin':'*'}, body:fs.readFileSync(CLIP)});
    if(p==='/upload/image') return J({name:'up_' + Date.now() + '.png', subfolder:'h3deck', type:'input'});
    if(p==='/prompt'){ const pid = 'p' + (sent.length + 1); sent.push({pid, g:JSON.parse(rt.request().postData()).prompt}); return J({prompt_id:pid}); }
    if(p.startsWith('/history')) return J({});
    return rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}); };
  await page.route(R + '/**', fake);
  const DECK = {pcs:[{name:'Render', url:R, on:true, speed:1}], f:{model:'', aspect:'16:9', mp:0.41, turbo:true}, takes:[], lib:[], media:{}, up:{}};
  await page.addInitScript(deck => { if(!sessionStorage.getItem('init')){ localStorage.clear(); localStorage.setItem('h3deck', JSON.stringify(deck)); sessionStorage.setItem('init', '1'); } }, DECK);
  await page.goto('http://127.0.0.1:8087/reel-5b1e7c94d2a0/'); await page.waitForFunction(() => window.REEL && REEL.E() && REEL.E().ready(), null, {timeout:30000}); await page.waitForTimeout(800);
  const eng = page.frames().find(f => /engine=1/.test(f.url()));
  const finish = async () => { await eng.evaluate(() => { H3.S.takes.forEach(t => { if(t.state!=='working') return; t.state = 'done'; t.pieces.forEach(p => { p.state = 'done'; p.file = {filename:t.name + '_p.webm', subfolder:'Output_Render/' + t.dir, type:'output'}; }); t.final = {filename:t.name + '.webm', subfolder:'Output_Render/' + t.dir, type:'output'}; }); H3.saveNow(); });
    await page.evaluate(() => REEL.refresh()); await page.waitForTimeout(1500); };
  // clip 1 (✍ New clip), then ➕ Next twice through the sheet
  await page.click('[data-act="make"]'); await page.waitForTimeout(200); await page.fill('#mkW', 'A woman waves at the camera'); await page.click('#nSeg [data-n="1"]'); await page.click('#mkGo'); await page.waitForTimeout(2500); await finish();
  const c1 = await page.evaluate(() => REEL.clips()[0].pick);
  ok(await page.evaluate(() => REEL.holdFor ? true : typeof holdFor==='function'), 'holdFor is there');
  const next = async w => { const n0 = sent.length; await page.click('#nextBtn'); await page.waitForTimeout(200); await page.fill('#nxW', w); await page.click('#nSeg [data-n="1"]'); await page.click('#nxGo'); await page.waitForTimeout(2500); return sent.slice(n0).filter(x => x.g); };
  const check = (G, str, label) => { const cm = nodes(G, 'RenderDeckClipColorMatch'); const n = cm[0], ref = n && G[n.inputs.image_ref[0]], sl = ref && G[ref.inputs.video[0]], lv = sl && G[sl.inputs.video[0]], img = n && G[n.inputs.image[0]];
    return {n:cm.length, str:n && n.inputs.strength, light:n && n.inputs.light, all:n && n.inputs.stat_count===0, ref:ref && ref.class_type, slice:sl && sl.class_type, dur:sl && sl.inputs.duration, file:lv && lv.inputs.file, from:img && img.class_type}; };
  let g = await next('She sits down'); await finish();
  let h = check(g[0].g);
  ok(g.length===1 && h.n===1 && h.str===0.85 && h.light===true && h.all && h.ref==='GetVideoComponents' && h.slice==='Video Slice' && h.dur > 0 && h.dur <= 1.5 && h.from==='MiniMaxH3MotionContextTrim', '➕ Next (clip 2) gets one Strong 0.85 grade (the default) over the whole new clip toward clip 1 (' + JSON.stringify(h) + ')');
  const file1 = h.file;
  // the seam ramp still comes after it, landing the first frames on the clip before's last frame
  { const G = g[0].g, cm = nodes(G, 'ColorMatch'), hid = Object.keys(G).find(k => G[k].class_type==='RenderDeckClipColorMatch'), tgt = cm[0] && G[cm[0].inputs.image_target[0]];
    ok(cm.length===6 && tgt && tgt.inputs.image[0]===hid, 'the 1.5 s seam ramp to the clip before still runs, on the held frames (' + JSON.stringify([cm.length, tgt && tgt.inputs.image]) + ')'); }
  g = await next('She stands up again'); await finish();
  h = check(g[0].g);
  ok(g.length===1 && h.n===1 && h.file===file1, '➕ Next from clip 2 (clip 3) is held toward clip 1, not clip 2 (' + JSON.stringify([h.file, file1]) + ')');
  const t3 = await eng.evaluate(() => { const t = H3.S.takes[0]; return t.hold; });
  ok(t3 && t3.src===c1 && t3.str===0.85, 'the take remembers which clip it was held to (' + JSON.stringify(t3) + ')');
  // a ⛓️‍💥 unlinked clip starts a new run: the next one holds toward it
  await page.evaluate(() => { const cs = REEL.clips(); cs[2].link = false; REEL.save && REEL.save(); });
  g = await next('She walks to the window'); await finish();
  h = check(g[0].g); const c3f = await eng.evaluate(id => { const t = H3.deckTake ? H3.deckTake(id) : H3.S.takes.find(x => x.id===id); return t.final.filename; }, await page.evaluate(() => REEL.clips()[2].pick));
  ok(h.n===1 && h.file!==file1 && String(h.file).includes(c3f.replace(/\.webm$/, '')), 'after an unlinked clip, the run starts again from that clip (' + JSON.stringify([h.file, c3f]) + ')');
  // ⚙ Strong / Off
  await page.evaluate(() => setSheet()); await page.waitForTimeout(200);
  ok(await page.evaluate(() => [...document.querySelectorAll('#stHold button')].map(b => b.textContent + (b.classList.contains('on') ? '*' : '')).join()==='Off,Light,Medium,Strong*'), '⚙ shows 🎨 Hold the look with Strong on');
  await page.click('#stHold [data-h="0.6"]'); await page.click('[data-close]');
  g = await next('She looks out'); await finish(); h = check(g[0].g);
  ok(h.n===1 && h.str===0.6, 'Medium sends 0.6 (' + JSON.stringify(h) + ')');
  await page.evaluate(() => setSheet()); await page.waitForTimeout(200); await page.click('#stHold [data-h="0"]'); await page.click('[data-close]');
  g = await next('She turns around'); await finish(); h = check(g[0].g);
  ok(h.n===0 && nodes(g[0].g, 'ColorMatch').length===6, 'Off: no hold grade, the seam ramp only');
  // a PC without the helper node: skipped, nothing breaks
  await page.evaluate(() => setSheet()); await page.waitForTimeout(200); await page.click('#stHold [data-h="0.6"]'); await page.click('[data-close]');
  noHelper = true; await eng.evaluate(() => { H3.S.pcs.forEach(p => { const o = H3.pcOf ? H3.pcOf(p.url) : null; if(o && o.oi) delete o.oi.RenderDeckClipColorMatch; }); });
  g = await next('She sits again'); await finish(); h = check(g[0].g);
  ok(g.length===1 && h.n===0, 'a PC without the clip colour match node still renders, without the hold (' + JSON.stringify(h) + ')');
  // ✍ a first clip (no carry-on) never gets it
  { const n0 = sent.length; await page.evaluate(() => REEL.E().make({words:'A cat sleeps', n:1})); await page.waitForTimeout(2500); const gm = sent.slice(n0).filter(x => x.g);
    ok(gm.length===1 && nodes(gm[0].g, 'RenderDeckClipColorMatch').length===0, 'a new clip (no carry-on) is never held'); }
  // 🧭 steady carry-ons: a TriPRISM carry-on samples res_multistep / simple (default), lcm / beta57 when switched off; a first clip stays lcm / beta57
  { const tri = await page.evaluate(() => (REEL.E().models().find(x => x.label==='TriPRISM (6 steps)') || {}).key); await page.evaluate(k => REEL.E().setLook({model:k}), tri);
    let n0 = sent.length; const mk = await page.evaluate(() => REEL.E().make({words:'A woman stands in a kitchen', n:1})); await page.waitForTimeout(2500); await finish();
    const smpOf = G => ({smp:nodes(G, 'KSamplerSelect').map(n => n.inputs.sampler_name).join(), sch:nodes(G, 'BasicScheduler').map(n => n.inputs.scheduler).pop(), unet:nodes(G, 'UNETLoader').map(n => n.inputs.unet_name).join()});
    const g0 = sent.slice(n0).filter(x => x.g)[0]; const s0 = smpOf(g0.g); const id = (mk.ids || [])[0];
    ok(/TriPRISM/.test(s0.unet) && s0.smp==='lcm' && s0.sch==='beta57', 'a first TriPRISM clip keeps lcm / beta57 (' + JSON.stringify(s0) + ')');
    n0 = sent.length; await page.evaluate(id => REEL.E().carry({take:id, steady:true, words:'She turns', n:1}), id); await page.waitForTimeout(2500);
    const s1 = smpOf(sent.slice(n0).filter(x => x.g)[0].g);
    ok(/TriPRISM/.test(s1.unet) && s1.smp==='res_multistep' && s1.sch==='simple', '🧭 a steady TriPRISM carry-on samples res_multistep / simple (' + JSON.stringify(s1) + ')');
    n0 = sent.length; await page.evaluate(id => REEL.E().carry({take:id, steady:false, words:'She turns', n:1}), id); await page.waitForTimeout(2500);
    const s2 = smpOf(sent.slice(n0).filter(x => x.g)[0].g);
    ok(s2.smp==='lcm' && s2.sch==='beta57', 'switched off: lcm / beta57 again (' + JSON.stringify(s2) + ')');
    ok(await page.evaluate(() => { setSheet(); const on = document.querySelector('#stSteady').checked; closeSheet(); return on && steadyOn(); }), '⚙ 🧭 Steady carry-ons is on by default'); }
  // ➕ How carry-ons start: Light (5 frames, default) / Full (22) / Fresh (no context, last frame as <Ref Image 1>, held to the run's first clip)
  noHelper = false; await eng.evaluate(() => { H3.S.pcs.forEach(p => { const o = H3.pcOf ? H3.pcOf(p.url) : null; if(o && o.oi) o.oi.RenderDeckClipColorMatch = {input:{required:{}}}; }); }); // (the helper node is back on the PC)
  { await page.evaluate(() => { setSheet(); }); await page.waitForTimeout(150);
    ok(await page.evaluate(() => [...document.querySelectorAll('#stCtx button')].map(b => b.textContent + (b.classList.contains('on') ? '*' : '')).join()==='Light*,Full,Fresh'), '⚙ ➕ How carry-ons start shows Light on by default');
    await page.click('[data-close]');
    const mcOf = G => { const m = nodes(G, 'MiniMaxH3MotionContext')[0]; return m ? m.inputs.context_length : null; };
    let g = await next('She picks up a cup'); await finish();
    const t1 = await eng.evaluate(() => { const t = H3.S.takes[0]; return t.pieces.map(p => [p.gen, p.deliv, p.ctx]); });
    ok(g.length===1 && mcOf(g[0].g)==='5' && t1.length===1 && t1[0][2]===5 && t1[0][1]===t1[0][0] - 6, 'Light: the carry-on pins 5 frames of the clip before, the piece makes only 6 extra frames (' + JSON.stringify([mcOf(g[0].g), t1]) + ')');
    await page.evaluate(() => { setSheet(); }); await page.waitForTimeout(150); await page.click('#stCtx [data-c="full"]'); await page.click('[data-close]');
    g = await next('She drinks'); await finish();
    const t2 = await eng.evaluate(() => H3.S.takes[0].pieces.map(p => [p.gen, p.deliv, p.ctx]));
    ok(mcOf(g[0].g)==='22' && t2[0][2]===22 && t2[0][1]===t2[0][0] - 23, 'Full: 22 frames, the old way (' + JSON.stringify([mcOf(g[0].g), t2]) + ')');
    await page.evaluate(() => { setSheet(); }); await page.waitForTimeout(150); await page.click('#stCtx [data-c="fresh"]'); await page.click('[data-close]');
    g = await next('She puts the cup down'); await finish();
    const G = g[0].g, pr = nodes(G, 'CLIPTextEncode').map(n => n.inputs.text).concat(Object.values(G).map(n => n.inputs.prompt).filter(Boolean)).join(' | '), tf = await eng.evaluate(() => { const t = H3.S.takes[0]; return {cont:t.cont, hold:!!t.hold, hf:t.holdFresh, imgs:t.imgs.length}; });
    ok(g.length===1 && mcOf(G)===null && nodes(G, 'MiniMaxH3MotionContextTrim').length===0 && nodes(G, 'RenderDeckClipColorMatch').length===1 && /The shot carries on from <(Subject|Picture|Ref Image) 1>, the moment just before it/.test(pr) && !tf.cont && tf.hold && tf.hf && tf.imgs >= 1,
      'Fresh: no Motion Context, the clip before\'s last frame as a reference picture, still held to the run\'s first clip (' + JSON.stringify([tf, mcOf(G), nodes(G, 'MiniMaxH3MotionContextTrim').length, nodes(G, 'RenderDeckClipColorMatch').length, pr.slice(pr.indexOf('summary'), pr.indexOf('summary') + 400)]) + ')');
    const last = await page.evaluate(() => { const cs = REEL.clips(); return {k:cs[cs.length - 1].kind, linked:!REEL.isCut || true}; });
    ok(last.k==='next', 'a Fresh carry-on is still a linked ➕ Next clip, so 🧵 seams treat it as a join (' + JSON.stringify(last) + ')'); }
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await br.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
