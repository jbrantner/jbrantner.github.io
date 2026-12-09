// ⚡ MiniMax Turbo (Jordan 2026-12-07: "just do what you need to in order to get minimax vanilla turbo working"): ⚙ Start with offers
// H3 Reference + the official ref2v turbo LoRA (Clean: the 8-step v1.0 768p one when a PC has it; Fast: the 4-step one); only when a PC has a LoRA. Fake PC.
// (copied harness from t_duo.js) 🔀 Duo checkpoints (Jordan 2026-12-04: "Could I get a triprism into h3 ref please? We could probably simplify it by just specifying the
// starting and ending model and the percent on each slider. Duo checkpoints could be a check box toggle"): ⚙ Start with / Duo checkpoints /
// Finish with / split; any pair of H3 Reference, PRISM PIKA and TriPRISM, each on its own schedule, meeting at the same noise level. Fake PC.
// NEW8=1: a PC with the 768p 8-step ref2v LoRA too (Clean uses it at 1.0; Fast keeps the 4-step one).
// Run: CLIP=<a ~5 s video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_turbo.js   (from the repo root)
const { chromium } = require('playwright');
const path = require('path'), http = require('http'), fs = require('fs');
const R = 'http://render.test', CLIP = process.env.CLIP;
if(!CLIP || !fs.existsSync(CLIP)){ console.log('set CLIP to a short video'); process.exit(2); }
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if(!c) fails++; };
const SCHEMA = {
  UNETLoader:{input:{required:{unet_name:[['minimax_h3_ref2va_pruned_int8_convrot.safetensors', 'singularityV2X10eros_prismPIKA.safetensors', 'Sulphur3_10ErosMax_SingularityV2_TriPRISM_TurboFusion_realism_int8_convrot.safetensors', 'Ultima NSFW Lv120 Hybrid pruned Turbo int8-convrot_.safetensors', 'singularityV2X10eros_prism.safetensors', 'dasiwaMinimaxH3_dasiwaHybridV4Turbo.safetensors', 'minimax\\someNewMerge_v3.safetensors', 'minimax_h3_fl2va_pruned_int8_convrot.safetensors', 'qwen_image_edit_2511_fp8mixed.safetensors', 'minimax_h3_image_pruned_w4a8.safetensors']], weight_dtype:[['default']]}}},
  LoraLoaderModelOnly:{input:{required:{lora_name:[(process.env.NOTURBO ? [] : ['minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors'].concat(process.env.NEW8 ? ['minimax_h3_ref2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors'] : [])).concat(['minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors', 'MMH3-Realism-V2-HyperFlow-ref2va.safetensors', 'DetailSlider-V1.safetensors', 'glow.safetensors', 'afkj.safetensors'])], strength_model:['FLOAT', {default:1}]}}},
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
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream'}); r.end(b); }); }).listen(8084);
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
  await page.goto('http://127.0.0.1:8084/reel-5b1e7c94d2a0/'); await page.waitForFunction(() => window.REEL && REEL.E() && REEL.E().ready(), null, {timeout:30000}); await page.waitForTimeout(800);
  const eng = page.frames().find(f => /engine=1/.test(f.url()));
  const M = await page.evaluate(() => REEL.E().models().map(x => ({key:x.key, label:x.label, a:x.a, b:x.b, an:x.an, al:x.al})));
  const T = M.find(x => /MiniMax Turbo/.test(x.label));
  if(process.env.NOTURBO){ ok(!T, 'no turbo LoRA on any PC: Turbo not offered ' + JSON.stringify(M.map(x => x.label))); await br.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0); }
  ok(T && /#z$/.test(T.key) && !T.b && T.an==='MiniMax Turbo', '⚡ MiniMax Turbo is offered, one model, no finish ' + JSON.stringify(T));
  ok(!M.some(x => x.b && /#z$/.test(x.a)), 'Turbo is not offered as a duo start (finisher only, below)');
  const graphOf = async () => { sent.length = 0; const r = await page.evaluate(async () => { const r = await REEL.E().make({words:'she waves', who:[], secs:3, n:1}); return r.ids ? r.ids[0] : JSON.stringify(r); }); await page.waitForTimeout(1500);
    const t = await eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id) || {}; return {id:t.id, model:t.model, fin:t.fin, steps:t.steps, turbo:t.turbo, tz:t.tz}; }, r);
    const G = sent.filter(x => x.g).map(x => x.g)[0] || {}, ref = v => v && G[v[0]];
    const sas = Object.values(G).filter(n => n.class_type==='SamplerCustomAdvanced').map(s => { let v = s.inputs.sigmas, n; while((n = ref(v)) && n.class_type==='SplitSigmas') v = n.inputs.sigmas;
      let m = ref(s.inputs.guider); m = m && ref(m.inputs.model); const los = []; let tstr = null; while(m && m.class_type!=='UNETLoader'){ if(m.class_type==='LoraLoaderModelOnly'){ los.push(m.inputs.lora_name); if(/turbo/.test(m.inputs.lora_name)) tstr = m.inputs.strength_model; } m = ref(m.inputs.model); }
      return {noise:ref(s.inputs.noise).class_type, steps:n && n.inputs.steps, unet:m && m.inputs.unet_name, los, smp:ref(s.inputs.sampler).inputs.sampler_name, tstr}; });
    return {t, sas, G}; };
  const set = async (sel, v) => { await page.evaluate(([sel, v]) => { const e = document.querySelector(sel); if(e.type==='checkbox') e.checked = v; else e.value = v; e.dispatchEvent(new Event('change', {bubbles:true})); }, [sel, v]); await page.waitForTimeout(150); };
  const ui = async () => page.evaluate(() => ({a:(document.querySelector('#stMa') || {}).value, opts:[...document.querySelectorAll('#stMa option')].map(o => o.textContent), duo:!!(document.querySelector('#stDuo') || {}).checked, duoOff:!!(document.querySelector('#stDuo') || {}).disabled, note:!!document.querySelector('#stTurboN'), look:REEL.E().look().model}));
  await page.evaluate(() => setSheet()); await page.waitForTimeout(200);
  let u = await ui();
  ok(u.opts.some(o => /MiniMax Turbo/.test(o)) && !u.note, '⚙ Start with lists MiniMax Turbo ' + JSON.stringify(u.opts));
  await set('#stMa', T.a); u = await ui();
  ok(u.look===T.key && !u.duo && u.duoOff && u.note, 'picking it: Turbo alone, Duo checkpoints greyed out, a note says what it is ' + JSON.stringify(u));
  await page.evaluate(() => closeSheet());
  let x = await graphOf(); const A = x.sas[0] || {};
  ok(x.t.turbo===true && !x.t.fin && /ref2va/.test(x.t.model), 'the take: H3 Reference, Turbo, no finish ' + JSON.stringify(x.t));
  ok(x.sas.length===1 && /minimax_h3_ref2va_pruned/.test(A.unet) && (process.env.NEW8 ? A.los[A.los.length - 1]==='minimax_h3_ref2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors' && A.tstr===1 : A.los[A.los.length - 1]==='minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors' && A.tstr===0.7) && A.steps===8 && A.noise==='RandomNoise' && x.t.tz==='clean', 'one sampler: vanilla file + ref2v turbo LoRA, ⚡ Clean by default = ' + (process.env.NEW8 ? 'the 8-step LoRA at 1.0' : '0.7') + ' at 8 steps ' + JSON.stringify([A, x.t.tz]));
  ok(!A.los.some(n => /fl2v/.test(n)), 'not the first/last-frame turbo LoRA');
  // ⚡ Turbo look: Fast = the old full strength at 4 steps (Jordan 2026-12-07: keep Turbo, fix it)
  await page.evaluate(() => setSheet()); await page.waitForTimeout(200);
  { const segs = await page.evaluate(() => [...document.querySelectorAll('#stTz button')].map(b => [b.dataset.tz, b.classList.contains('on')]));
    ok(JSON.stringify(segs)==='[["clean",true],["fast",false]]', '⚙ shows ⚡ Turbo look with Clean on ' + JSON.stringify(segs));
    await page.click('#stTz button[data-tz="fast"]'); await page.waitForTimeout(200); }
  ok(await page.evaluate(() => REEL.E().look().tz)==='fast', 'tapping Fast sets it');
  await page.evaluate(() => closeSheet());
  { const y = await graphOf(), B = y.sas[0] || {}; ok(B.steps===4 && B.tstr===1 && y.t.tz==='fast' && /4step/.test(B.los[B.los.length - 1] || ''), 'Fast: turbo LoRA 1.0 at 4 steps ' + JSON.stringify([B, y.t.tz]));
    const ag2 = await page.evaluate(async id => (await REEL.E().again({take:id, words:'she waves', n:1})).ids[0], x.t.id); await page.waitForTimeout(1500);
    const tb = await eng.evaluate(id => (H3.S.takes.find(x => x.id===id) || {}).tz, ag2);
    ok(tb==='fast', '↻ again follows ⚙ (Fast now), like the model pick ' + JSON.stringify(tb)); }
  await page.evaluate(() => REEL.E().setLook({tz:'clean'}));
  // ↻ again keeps Turbo
  const ag = await page.evaluate(async id => (await REEL.E().again({take:id, words:'she waves', n:1})).ids[0], x.t.id);
  const ta = await eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id) || {}; return {model:t.model, fin:t.fin, turbo:t.turbo}; }, ag);
  ok(ta.turbo===true && !ta.fin, '↻ again of a Turbo clip stays Turbo ' + JSON.stringify(ta));
  // back to plain MiniMax only: 20 steps, no turbo LoRA
  const V = M.find(x => x.label==='MiniMax only (H3 Reference)');
  await page.evaluate(() => setSheet()); await page.waitForTimeout(200); await set('#stMa', V.a); await set('#stDuo', false); await page.evaluate(() => closeSheet());
  ok(await page.evaluate(() => REEL.E().look().model)===V.key, 'switched back to MiniMax only');
  x = await graphOf();
  ok(x.t.turbo===false && x.sas.length===1 && x.sas[0].steps===20 && !x.sas[0].los.some(n => /turbo/.test(n)), 'MiniMax only: 20 steps, no turbo LoRA ' + JSON.stringify([x.t, x.sas]));
  // and the duo default is unchanged
  await page.evaluate(k => REEL.E().setLook({model:k, finAt:0.5}), M.find(x => x.label==='H3 Reference → PIKA finish').key);
  x = await graphOf();
  ok(x.t.turbo===false && x.sas.length===2 && x.sas[0].steps===20 && !x.sas[0].los.some(n => /turbo/.test(n)), 'H3 Reference → PIKA unchanged, no turbo LoRA ' + JSON.stringify(x.sas));
  // ⚡ as a 🔀 Duo finisher (Jordan 2026-12-07: "turbo as a finisher for duo as well")
  { const M2 = await page.evaluate(() => REEL.E().models().map(x => ({key:x.key, label:x.label, a:x.a, b:x.b, bn:x.bn})));
    const PT = M2.find(x => x.label==='PRISM PIKA → MiniMax Turbo finish'), TT = M2.find(x => x.label==='TriPRISM → MiniMax Turbo finish');
    ok(PT && TT && PT.bn==='MiniMax Turbo' && !M2.some(x => /^H3 Reference → MiniMax Turbo/.test(x.label)), 'Turbo offered as a finisher after PIKA / TriPRISM, not after vanilla ' + JSON.stringify(M2.filter(x => /Turbo/.test(x.label)).map(x => x.label)));
    await page.evaluate(() => setSheet()); await page.waitForTimeout(200);
    await set('#stMa', TT.a); await set('#stDuo', true);
    const bs = await page.evaluate(() => [...document.querySelectorAll('#stMb option')].map(o => [o.value, o.textContent]));
    ok(bs.some(([v, l]) => v===TT.b && /MiniMax Turbo/.test(l)), '⚙ Finish with lists MiniMax Turbo ' + JSON.stringify(bs));
    await set('#stMb', TT.b);
    const lk = await page.evaluate(() => REEL.E().look().model), mx = await page.evaluate(() => (document.querySelector('#stMixV') || {}).textContent);
    ok(lk===TT.key && /MiniMax Turbo/.test(mx || ''), 'picked: TriPRISM → MiniMax Turbo, split shows it ' + JSON.stringify([lk, mx]));
    await page.evaluate(() => closeSheet());
    await page.evaluate(k => REEL.E().setLook({model:k, finAt:0.5}), PT.key);
    const x = await graphOf(); const A = x.sas[0] || {}, B = x.sas[1] || {};
    ok(x.t.fin && /#z$/.test(x.t.fin.m) && x.t.turbo===false && /prismpika/i.test(x.t.model), 'the take: PIKA first, MiniMax Turbo finish, first model not turbo ' + JSON.stringify(x.t));
    ok(x.sas.length===2 && /prismPIKA/.test(A.unet) && !A.los.some(n => /turbo/.test(n)) && /ref2va_pruned/.test(B.unet) && B.los.includes(process.env.NEW8 ? 'minimax_h3_ref2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors' : 'minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors') && B.steps===8 && B.noise==='DisableNoise', 'PIKA from noise, then vanilla + turbo LoRA finishes on the 8-step grid ' + JSON.stringify(x.sas));
    { const stg = Object.values(x.G).filter(n => n.class_type==='SamplerCustomAdvanced').map(n => (n._meta || {}).stg); ok(stg[1]==='MiniMax Turbo', 'the progress line names the finisher MiniMax Turbo ' + JSON.stringify(stg)); }
    const ag = await page.evaluate(async id => (await REEL.E().again({take:id, words:'she waves', n:1})).ids[0], x.t.id);
    const ta = await eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id) || {}; return {fin:t.fin, turbo:t.turbo}; }, ag);
    ok(ta.fin && /#z$/.test(ta.fin.m) && !ta.turbo, '↻ again keeps the Turbo finish ' + JSON.stringify(ta)); }
  await br.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
