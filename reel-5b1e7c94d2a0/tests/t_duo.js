// 🔀 Duo checkpoints (Jordan 2026-12-04: "Could I get a triprism into h3 ref please? We could probably simplify it by just specifying the
// starting and ending model and the percent on each slider. Duo checkpoints could be a check box toggle"): ⚙ Start with / Duo checkpoints /
// Finish with / split; any pair of H3 Reference, PRISM PIKA and TriPRISM, each on its own schedule, meeting at the same noise level. Fake PC.
// Run: CLIP=<a ~5 s video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_duo.js   (from the repo root)
const { chromium } = require('playwright');
const path = require('path'), http = require('http'), fs = require('fs');
const R = 'http://render.test', CLIP = process.env.CLIP;
if(!CLIP || !fs.existsSync(CLIP)){ console.log('set CLIP to a short video'); process.exit(2); }
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if(!c) fails++; };
const SCHEMA = {
  UNETLoader:{input:{required:{unet_name:[['minimax_h3_ref2va_pruned_int8_convrot.safetensors', 'singularityV2X10eros_prismPIKA.safetensors', 'Sulphur3_10ErosMax_SingularityV2_TriPRISM_TurboFusion_realism_int8_convrot.safetensors', 'Ultima NSFW Lv120 Hybrid pruned Turbo int8-convrot_.safetensors', 'singularityV2X10eros_prism.safetensors', 'dasiwaMinimaxH3_dasiwaHybridV4Turbo.safetensors', 'minimax\\someNewMerge_v3.safetensors', 'minimax_h3_fl2va_pruned_int8_convrot.safetensors', 'qwen_image_edit_2511_fp8mixed.safetensors', 'minimax_h3_image_pruned_w4a8.safetensors']], weight_dtype:[['default']]}}},
  LoraLoaderModelOnly:{input:{required:{lora_name:[['MMH3-Realism-V2-HyperFlow-ref2va.safetensors', 'DetailSlider-V1.safetensors', 'glow.safetensors', 'afkj.safetensors']], strength_model:['FLOAT', {default:1}]}}},
  BasicScheduler:{input:{required:{scheduler:[['simple', 'beta', 'beta57']]}}},
  MiniMaxH3MotionContext:{input:{required:{}, optional:{context_frames:['IMAGE'], context_latent:['LATENT'], audio_vae:['VAE'], context_audio:['AUDIO']}}},
  CLIPLoader:{input:{required:{clip_name:[['minimax_h3_text_encoder.safetensors']], type:[['minimax']], device:[['default']]}}},
  VAELoader:{input:{required:{vae_name:[['minimax_h3_video_vae_fp16.safetensors', 'minimax_h3_audio_vae.safetensors']]}}},
  ImageBatch:{input:{required:{image1:['IMAGE'], image2:['IMAGE']}}},
};
const OTHER = ['ColorMatch','ConditioningSetTimestepRange','ConditioningCombine','MiniMaxH3ReferenceToVideo','NAGGuiderMiniMaxH3','CLIPTextEncode','MiniMaxH3MotionContextTrim','MiniMaxH3MotionContextSaveLatent','MiniMaxH3MotionContextLoadLatent','MiniMaxH3AddGuide','MMH3FitReferences','RenderDeckH3Join',
  'LoadImage','LoadVideo','BasicGuider','KSamplerSelect','RandomNoise','SamplerCustomAdvanced','VAEDecodeTiled','VAEDecodeAudio','CreateVideo','SaveVideo','ConcatenateVideo','GetVideoComponents','ImageScale',
  'SplitSigmas','DisableNoise','PreviewImage','Video Slice','ImageFromBatch','TrimAudioDuration','VAEEncode','LTXVSeparateAVLatent','LTXVConcatAVLatent','ManualSigmas'];
(async () => {
  const root = path.join(__dirname, '..', '..'); const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream'}); r.end(b); }); }).listen(8083);
  const br = await chromium.launch(), ctx = await br.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2}), page = await ctx.newPage();
  page.on('pageerror', e => { console.log('PAGE ERROR', e.message); fails++; });
  const sent = [];
  const fake = async rt => { const u = new URL(rt.request().url()), p = u.pathname, J = o => rt.fulfill({status:200, contentType:'application/json', headers:{'Access-Control-Allow-Origin':'*'}, body:JSON.stringify(o)});
    if(p==='/system_stats') return J({devices:[]});
    if(p==='/object_info' || p.startsWith('/object_info/')){ const c = decodeURIComponent(p.slice(13)); if(!c){ const all = Object.assign({}, SCHEMA); OTHER.forEach(o => all[o] = {input:{required:{}}}); return J(all); } return J(SCHEMA[c] ? {[c]:SCHEMA[c]} : OTHER.includes(c) ? {[c]:{input:{required:{}}}} : {}); }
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
  await page.goto('http://127.0.0.1:8083/reel-5b1e7c94d2a0/'); await page.waitForFunction(() => window.REEL && REEL.E() && REEL.E().ready(), null, {timeout:30000}); await page.waitForTimeout(800);
  const eng = page.frames().find(f => /engine=1/.test(f.url()));
  const M = await page.evaluate(() => REEL.E().models().map(x => ({key:x.key, label:x.label, a:x.an, b:x.bn})));
  const lab = M.map(x => x.label);
  ok(['H3 Reference → PIKA finish', 'H3 Reference → TriPRISM finish', 'MiniMax only (H3 Reference)', 'PRISM PIKA', 'TriPRISM (6 steps)', 'TriPRISM → H3 Reference finish', 'PRISM PIKA → H3 Reference finish', 'PRISM PIKA → TriPRISM finish', 'TriPRISM → PRISM PIKA finish'].every(l => lab.includes(l)), 'every start → end pair is offered ' + JSON.stringify(lab));

  // ⚙ Settings: Start with, Duo checkpoints, Finish with, the split
  const ui = async () => page.evaluate(() => ({a:(document.querySelector('#stMa') || {}).value, duo:!!(document.querySelector('#stDuo') || {}).checked, mixHidden:!!(document.querySelector('#stMix') || {}).hidden, b:(document.querySelector('#stMb') || {}).value, bs:[...document.querySelectorAll('#stMb option')].map(o => o.textContent), v:(document.querySelector('#stMixV') || {}).textContent, n:(document.querySelector('#stMixN') || {}).textContent, look:REEL.E().look().model}));
  const set = async (sel, v) => { await page.evaluate(([sel, v]) => { const e = document.querySelector(sel); if(e.type==='checkbox') e.checked = v; else e.value = v; e.dispatchEvent(new Event('change', {bubbles:true})); }, [sel, v]); await page.waitForTimeout(150); };
  await page.evaluate(() => setSheet()); await page.waitForTimeout(200);
  const key = l => M.find(x => x.label===l).key, fam = re => M.find(x => re.test(x.label) && !x.b).key;
  let u = await ui();
  ok(u.a && u.duo && !u.mixHidden && /PIKA/.test(u.n), 'opens on H3 Reference with Duo checkpoints on (PIKA finish) ' + JSON.stringify(u));
  await set('#stMa', M.find(x => x.label==='TriPRISM (6 steps)').key.replace(/#.*/, '')); u = await ui();
  ok(u.duo && u.look===key('TriPRISM → PRISM PIKA finish') && u.bs[0]==='H3 Reference' && u.bs[1]==='PRISM PIKA' && !u.bs.includes('TriPRISM'), 'start TriPRISM keeps the duo on, finish list leaves TriPRISM out ' + JSON.stringify(u));
  await set('#stMb', u.bs.length && M.find(x => x.label==='TriPRISM → H3 Reference finish').key.split('#d=')[1]); u = await ui();
  ok(u.look===key('TriPRISM → H3 Reference finish') && u.n==='🎚 TriPRISM ↔ MiniMax' && u.v==='TriPRISM 50% · MiniMax 50%', 'TriPRISM into H3 Reference picked, 50/50 ' + JSON.stringify(u));
  await page.evaluate(() => { const i = document.querySelector('#stMixIn'); i.value = 0.25; i.dispatchEvent(new Event('input', {bubbles:true})); }); u = await ui();
  ok(u.v==='TriPRISM 25% · MiniMax 75%' && Math.abs(await page.evaluate(() => REEL.E().look().finAt) - 0.25) < 1e-9, 'the slider sets the split ' + JSON.stringify(u));
  await set('#stDuo', false); u = await ui();
  ok(!u.duo && u.mixHidden && u.look===key('TriPRISM (6 steps)'), 'Duo checkpoints off = TriPRISM alone ' + JSON.stringify(u));
  await set('#stDuo', true); u = await ui();
  ok(u.duo && u.look===key('TriPRISM → H3 Reference finish'), 'back on: the last finish model comes back ' + JSON.stringify(u));
  await page.evaluate(() => closeSheet());

  // the render: TriPRISM first on its own steps, vanilla H3 Reference finishes on its own 20, same handover point
  const graphOf = async () => { sent.length = 0; const r = await page.evaluate(async () => { const r = await REEL.E().make({words:'she waves', who:[], secs:3, n:1}); return r.ids ? r.ids[0] : JSON.stringify(r); }); await page.waitForTimeout(1500);
    const t = await eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id) || {}; return {model:t.model, fin:t.fin, steps:t.steps}; }, r);
    const G = sent.filter(x => x.g).map(x => x.g)[0] || {}, ref = v => v && G[v[0]];
    const sas = Object.values(G).filter(n => n.class_type==='SamplerCustomAdvanced').map(s => { let v = s.inputs.sigmas, ch = [], n; while((n = ref(v)) && n.class_type==='SplitSigmas'){ ch.push(v[1] + '@' + n.inputs.step); v = n.inputs.sigmas; }
      let m = ref(s.inputs.guider); m = m && ref(m.inputs.model); const los = []; while(m && m.class_type!=='UNETLoader'){ if(m.class_type==='LoraLoaderModelOnly') los.push(m.inputs.lora_name); m = ref(m.inputs.model); }
      return {so:(s._meta || {}).so, noise:ref(s.inputs.noise).class_type, ch:ch.reverse().join(' '), steps:n && n.inputs.steps, sched:n && n.inputs.scheduler, unet:m && m.inputs.unet_name, los, smp:ref(s.inputs.sampler).inputs.sampler_name, stg:(s._meta || {}).stg}; });
    return {t, sas, G}; };
  let x = await graphOf();
  const A = x.sas[0] || {}, B = x.sas[1] || {};
  ok(/triprism/i.test(x.t.model) && x.t.fin && /ref2va/.test(x.t.fin.m) && x.t.fin.at===0.25 && !x.t.fin.t, 'the take: TriPRISM, finished by H3 Reference at 25% ' + JSON.stringify(x.t));
  ok(x.sas.length===2 && /TriPRISM/.test(A.unet) && A.noise==='RandomNoise' && /ref2va/.test(B.unet) && B.noise==='DisableNoise', 'two samplers: TriPRISM from noise, then H3 Reference carries on ' + JSON.stringify(x.sas));
  // 25% on vanilla's 16-step grid = 4 of 16; TriPRISM's 6 steps → s1 = a multiple of 4 near 6 (8), handing over at 2 of 8: the same noise level
  ok(B.steps===16 && B.ch==='1@4' && A.ch==='0@' + A.steps * 4 / 16 && A.steps===8, 'TriPRISM runs the head of its own schedule, vanilla its own last 12 of 16, same point ' + JSON.stringify([A, B]));
  ok(A.smp==='res_multistep' && B.smp==='res_multistep' && A.sched==='simple' && B.sched==='simple', 'res_multistep on simple for both, as the PIKA finish');
  ok(!A.los.some(n => /Realism|Detail/i.test(n)) && !B.los.some(n => /Realism|Detail/i.test(n)) && !(await page.evaluate(() => REEL.E().look().boost)), '✨ Realism LoRAs off by default: no boost LoRAs on either model ' + JSON.stringify([A.los, B.los]));
  // ✨ Realism LoRAs (Jordan 2026-12-05): the ⚙ checkbox puts the old five-LoRA mix on any model, TriPRISM too, both stages; only the ones the PC has
  await page.evaluate(() => setSheet()); await page.waitForTimeout(200); await set('#stReal', true); await page.evaluate(() => closeSheet());
  { const y = await graphOf(), A2 = y.sas[0], B2 = y.sas[1], los = l => JSON.stringify(l.filter(n => /Realism|Detail/i.test(n)).sort()), want = JSON.stringify(['DetailSlider-V1.safetensors', 'MMH3-Realism-V2-HyperFlow-ref2va.safetensors']);
    const str = Object.values(y.G).filter(n => n.class_type==='LoraLoaderModelOnly').map(n => n.inputs.lora_name + '@' + n.inputs.strength_model);
    ok(los(A2.los)===want && los(B2.los)===want && str.includes('MMH3-Realism-V2-HyperFlow-ref2va.safetensors@0.5') && str.includes('DetailSlider-V1.safetensors@0.75'), '✨ Realism LoRAs on: TriPRISM and MiniMax both get the ones the PC has, at the old strengths ' + JSON.stringify([A2.los, B2.los, str]));
    const tk = await eng.evaluate(() => H3.S.takes.filter(x => x.boost==='real').length); ok(tk===1, 'the take remembers it ' + tk); }
  await page.evaluate(() => setSheet()); await page.waitForTimeout(200); ok(await page.evaluate(() => document.querySelector('#stReal').checked), 'the checkbox shows on after reopening ⚙');
  await set('#stReal', false); await page.evaluate(() => closeSheet());
  { const y = await graphOf(); ok(!y.sas.some(s => s.los.some(n => /Realism|Detail/i.test(n))), 'off again: no realism LoRAs ' + JSON.stringify(y.sas.map(s => s.los))); }
  ok(A.stg==='TriPRISM' && B.stg==='MiniMax', 'stages named for the progress line ' + JSON.stringify([A.stg, B.stg]));

  // PIKA → TriPRISM: both on 8-step grids
  await page.evaluate(k => { REEL.E().setLook({model:k, finAt:0.5}); }, key('PRISM PIKA → TriPRISM finish'));
  x = await graphOf();
  ok(/prismPIKA/.test(x.sas[0].unet) && /TriPRISM/.test(x.sas[1].unet) && x.sas[1].steps===8 && x.sas[1].ch==='1@4' && x.sas[0].steps===8 && x.sas[0].ch==='0@4', 'PIKA → TriPRISM: PIKA 4 of 8, TriPRISM its own last 4 of 8 ' + JSON.stringify(x.sas));

  // the old picks still make the same graphs
  await page.evaluate(k => REEL.E().setLook({model:k, finAt:0.5}), key('H3 Reference → PIKA finish'));
  x = await graphOf();
  ok(/ref2va/.test(x.t.model) && x.t.fin && !x.t.fin.m && /ref2va/.test(x.sas[0].unet) && x.sas[0].steps===20 && x.sas[0].ch==='0@10' && /prismPIKA/.test(x.sas[1].unet) && x.sas[1].ch==='1@4', 'H3 Reference → PIKA unchanged ' + JSON.stringify([x.t, x.sas]));
  await page.evaluate(k => REEL.E().setLook({model:k}), key('TriPRISM (6 steps)'));
  x = await graphOf();
  ok(!x.t.fin && x.sas.length===1 && x.sas[0].smp==='lcm' && x.sas[0].steps===6, 'TriPRISM alone unchanged (lcm, 6 steps) ' + JSON.stringify([x.t, x.sas]));

  // ↻ again on a duo clip with the ⚙ pick back on a duo: the pick wins
  await page.evaluate(k => REEL.E().setLook({model:k, finAt:0.5}), key('TriPRISM → H3 Reference finish'));
  const id0 = (await page.evaluate(async () => (await REEL.E().make({words:'she waves', who:[], secs:3, n:1})).ids[0]));
  await page.evaluate(k => REEL.E().setLook({model:k}), key('H3 Reference → TriPRISM finish'));
  const ag = await page.evaluate(async id => (await REEL.E().again({take:id, words:'she waves', n:1})).ids[0], id0);
  const ta = await eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id) || {}; return {model:t.model, fin:t.fin}; }, ag);
  ok(/ref2va/.test(ta.model) && ta.fin && ta.fin.t && !ta.fin.m, '↻ again of a TriPRISM → MiniMax clip follows ⚙ (H3 Reference → TriPRISM) ' + JSON.stringify(ta));
  await page.evaluate(k => REEL.E().setLook({model:k}), key('TriPRISM → H3 Reference finish'));
  const ag2 = await page.evaluate(async id => (await REEL.E().again({take:id, words:'she waves', n:1})).ids[0], ag);
  const tb = await eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id) || {}; return {model:t.model, fin:t.fin}; }, ag2);
  ok(/triprism/i.test(tb.model) && tb.fin && /ref2va/.test(tb.fin.m), '…and back to TriPRISM → MiniMax ' + JSON.stringify(tb));

  // (Jordan 2026-12-04) every MiniMax H3 checkpoint on the PCs is a pick, alone or in any duo; Ultima is back
  const M2 = await page.evaluate(() => REEL.E().models().map(x => ({key:x.key, label:x.label, a:x.an, b:x.bn})));
  const l2 = M2.map(x => x.label), alone = M2.filter(x => !x.b).map(x => x.label);
  ok(['Ultima Hybrid Lv120', 'Singularity PRISM', 'DaSiWa Hybrid V4', 'Somenewmerge V3'].every(l => alone.includes(l)), 'Ultima, plain PRISM, DaSiWa and a file in a minimax folder are offered alone ' + JSON.stringify(alone));
  ok(!l2.some(l => /First\/last|qwen/i.test(l)), 'first/last-frame and non-H3 files are not offered');
  ok(l2.includes('Ultima Hybrid Lv120 → H3 Reference finish') && l2.includes('TriPRISM → Ultima Hybrid Lv120 finish') && l2.includes('Somenewmerge V3 → PRISM PIKA finish'), 'they pair both ways in 🔀 duos');
  await page.evaluate(k => REEL.E().setLook({model:k}), M2.find(x => x.label==='Ultima Hybrid Lv120').key);
  x = await graphOf();
  ok(/ultima/i.test(x.t.model) && !x.t.fin && x.sas.length===1 && /Ultima/.test(x.sas[0].unet) && x.sas[0].steps===6, 'Ultima alone renders on its own 6 steps ' + JSON.stringify([x.t, x.sas]));
  await page.evaluate(k => REEL.E().setLook({model:k}), M2.find(x => x.label==='Somenewmerge V3').key);
  x = await graphOf();
  ok(!x.t.fin && x.sas.length===1 && /someNewMerge/.test(x.sas[0].unet) && x.sas[0].steps===20, 'a new file alone renders on it (20 steps, no PIKA finish) ' + JSON.stringify([x.t, x.sas]));
  await page.evaluate(k => REEL.E().setLook({model:k}), M2.find(x => x.label==='DaSiWa Hybrid V4').key);
  x = await graphOf();
  ok(!x.t.fin && x.sas.length===1 && /dasiwaHybridV4Turbo/.test(x.sas[0].unet), 'a turbo-only file alone runs as Turbo ' + JSON.stringify([x.t, x.sas]));
  await page.evaluate(k => REEL.E().setLook({model:k, finAt:0.5}), M2.find(x => x.label==='Somenewmerge V3 → Ultima Hybrid Lv120 finish').key);
  x = await graphOf();
  ok(x.sas.length===2 && /someNewMerge/.test(x.sas[0].unet) && /Ultima/.test(x.sas[1].unet) && x.sas[1].noise==='DisableNoise', 'new file → Ultima duo renders on both ' + JSON.stringify(x.sas));

  // 🎨 (Jordan 2026-12-04: "if I select whole run for both but checkpoints are half and half will it only run on its appropriate checkpoint?")
  // a style LoRA set to TriPRISM only goes on TriPRISM's steps, one set to MiniMax only on MiniMax's, both on "Whole run"
  await page.evaluate(k => REEL.E().setLook({model:k, finAt:0.625}), key('TriPRISM → H3 Reference finish'));
  await eng.evaluate(() => H3Engine.setStyle([{name:'glow.safetensors', str:1, side:'first'}, {name:'afkj.safetensors', str:1, side:'fin'}], []));
  x = await graphOf(); await eng.evaluate(() => H3Engine.setStyle(null));
  ok(x.sas.length===2 && x.sas[0].los.includes('glow.safetensors') && !x.sas[0].los.includes('afkj.safetensors') && x.sas[1].los.includes('afkj.safetensors') && !x.sas[1].los.includes('glow.safetensors'), 'Whole run + TriPRISM only / MiniMax only: each LoRA only on its own model ' + JSON.stringify(x.sas.map(s => s.los)));
  // and the ⏱ note says so (it used to say "it runs on both")
  const notes = await page.evaluate(() => { const L = {sl:[{name:'glow.safetensors', str:1, side:'first'}, {name:'afkj.safetensors', str:1, side:'fin'}, {name:'glow.safetensors', str:1, side:'both'}, {name:'glow.safetensors', str:1, side:'first', tw:[0.7, 1]}]}; const d = document.createElement('div'); d.className = 'lsl'; d.innerHTML = slHtml(L, true, 'MiniMax', '', 'TriPRISM'); return [...d.querySelectorAll('.twN')].map(n => n.textContent); });
  ok(/On for all of TriPRISM's steps \(0% to 63%\), off for MiniMax/.test(notes[0]) && /On for all of MiniMax's steps \(63% to 100%\), off for TriPRISM/.test(notes[1]) && /It runs on both/.test(notes[2]) && /never comes on/.test(notes[3]), '⏱ notes follow the LoRA\'s model pick ' + JSON.stringify(notes));

  // 🔢 (Jordan 2026-12-04: "Make sure it actually combines the runs steps"): both models run, and the line counts their steps as one run
  { await page.evaluate(k => REEL.E().setLook({model:k, finAt:0.625}), key('TriPRISM → H3 Reference finish'));
    const y = await graphOf(), A = y.sas[0], B = y.sas[1];
    const lines = await eng.evaluate(G => { const p = {stg:H3.stagesOf(G), sso:H3.stageSteps(G)}, sa = Object.keys(G).filter(k => G[k].class_type==='SamplerCustomAdvanced');
      return [H3.stepLine(p, {pn:sa[0], v:2, max:5}, true), H3.stepLine(p, {pn:sa[1], v:2, max:6}, true), H3.stepLine(p, {pn:sa[1], v:6, max:6})]; }, y.G);
    ok(y.sas.length===2 && /triprism/i.test(A.unet) && /ref2va/.test(B.unet) && B.ch==='1@10' && A.steps===8 && JSON.stringify(A.so)==='[0,11]' && JSON.stringify(B.so)==='[5,11]', 'both stages in one job, steps counted across both ' + JSON.stringify([A, B]));
    const T = 11;
    ok(lines[0]==='TriPRISM 2/' + T && lines[1]==='MiniMax ' + 7 + '/' + T && lines[2]==='MiniMax · step ' + T + ' of ' + T, 'progress line: one count over both models ' + JSON.stringify(lines)); }
  // 🖼 (2026-12-05, Jordan's "This last render keeps failing"): MiniMax H3 Image is a still-picture model; as 🔀 Finish with it crashed every
  // clip (SamplerCustomAdvanced "tuple index out of range"). It is never offered, a ⚙ pick saved on it falls back, and an old take's ↻ Try again drops it
  { const M3 = await page.evaluate(() => REEL.E().models().map(x => x.key + ' ' + x.label));
    ok(!M3.some(l => /h3_image|H3 Image/i.test(l)), 'MiniMax H3 Image is not offered alone or as a finish ' + JSON.stringify(M3.filter(l => /image/i.test(l))));
    const pk = M.find(x => x.label==='PRISM PIKA').key;
    await eng.evaluate(k => { H3.S.reelModel = k + '#d=minimax_h3_image_pruned_w4a8'; }, pk);
    const y = await graphOf();
    ok(y.sas.length===1 && /prismPIKA/.test(y.sas[0].unet) && !Object.values(y.G).some(n => n.class_type==='UNETLoader' && /image/i.test(n.inputs.unet_name)) && (!y.t.fin || !y.t.fin.m), 'a ⚙ pick saved on PIKA → H3 Image renders on PIKA alone ' + JSON.stringify([y.t, y.sas]));
    ok(await page.evaluate(k => REEL.E().look().model===k, pk), '…and ⚙ shows PRISM PIKA');
    const okOld = await eng.evaluate(() => H3.finOk ? H3.finOk({model:'singularityv2x10eros_prismpika', fin:{at:0.5, m:'minimax_h3_image_pruned_w4a8'}}) : 'n/a');
    ok(okOld===false || okOld==='n/a', 'an old take finishing on H3 Image runs without that finish ' + okOld); }
  await br.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
