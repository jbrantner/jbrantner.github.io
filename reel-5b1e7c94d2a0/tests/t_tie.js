// HandTie V2 Core (Civitai 3061357 v3518365) + SenseNova Realita x TriPRISM (Civitai 3019421 v3516833), Jordan 2026-12-17: "on render with
// the appropriate settings applied when it's selected". HandTie = 8 steps lcm / beta57, turbo baked in, no LoRAs; SenseNova = TriPRISM's 6 lcm / beta57. Fake PC.
// Run: CLIP=<a ~5 s video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_tie.js   (from the repo root)
const { chromium } = require('playwright');
const path = require('path'), http = require('http'), fs = require('fs');
const R = 'http://render.test', CLIP = process.env.CLIP;
if(!CLIP || !fs.existsSync(CLIP)){ console.log('set CLIP to a short video'); process.exit(2); }
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if(!c) fails++; };
const SCHEMA = {
  UNETLoader:{input:{required:{unet_name:[['minimax_h3_ref2va_pruned_int8_convrot.safetensors', 'singularityV2X10eros_prismPIKA.safetensors', 'Sulphur3_10ErosMax_SingularityV2_TriPRISM_TurboFusion_realism_int8_convrot.safetensors', 'handtie_v2_core_turbo_int8_minmaxxed.safetensors', 'SenseNova_Realita_V1_x_TriPRISM_TurboFusion_realism_pruned_int8_convrot.safetensors', 'Ultima NSFW Lv120 Hybrid pruned Turbo int8-convrot_.safetensors', 'singularityV2X10eros_prism.safetensors', 'dasiwaMinimaxH3_dasiwaHybridV4Turbo.safetensors', 'minimax\\someNewMerge_v3.safetensors', 'minimax_h3_fl2va_pruned_int8_convrot.safetensors', 'qwen_image_edit_2511_fp8mixed.safetensors', 'minimax_h3_image_pruned_w4a8.safetensors']], weight_dtype:[['default']]}}},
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
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream'}); r.end(b); }); }).listen(8091);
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
  await page.goto('http://127.0.0.1:8091/reel-5b1e7c94d2a0/'); await page.waitForFunction(() => window.REEL && REEL.E() && REEL.E().ready(), null, {timeout:30000}); await page.waitForTimeout(800);
  const eng = page.frames().find(f => /engine=1/.test(f.url()));
  const M = await page.evaluate(() => REEL.E().models().map(x => ({key:x.key, label:x.label, a:x.an, b:x.bn})));
  const lab = M.map(x => x.label);
  ok(lab.includes('HandTie V2 Core (8 steps)') && lab.includes('SenseNova Realita × TriPRISM (6 steps)') && lab.includes('TriPRISM (6 steps)'), 'both new models offered, TriPRISM still itself ' + JSON.stringify(lab));
  ok(lab.includes('HandTie V2 Core → H3 Reference finish') || lab.some(l => /^HandTie V2 Core → /.test(l)), 'HandTie can start a duo');
  const graphOf = async () => { sent.length = 0; const r = await page.evaluate(async () => { const r = await REEL.E().make({words:'she waves', who:[], secs:3, n:1}); return r.ids ? r.ids[0] : JSON.stringify(r); }); await page.waitForTimeout(1500);
    const t = await eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id) || {}; return {model:t.model, fin:t.fin, steps:t.steps, turbo:t.turbo, boost:t.boost}; }, r);
    const G = sent.filter(x => x.g).map(x => x.g)[0] || {}, ref = v => v && G[v[0]];
    const sas = Object.values(G).filter(n => n.class_type==='SamplerCustomAdvanced').map(s => { let v = s.inputs.sigmas, n; while((n = ref(v)) && n.class_type==='SplitSigmas') v = n.inputs.sigmas;
      let m = ref(s.inputs.guider); m = m && ref(m.inputs.model); const los = []; while(m && m.class_type!=='UNETLoader'){ if(m.class_type==='LoraLoaderModelOnly') los.push(m.inputs.lora_name); m = ref(m.inputs.model); }
      return {steps:n && n.inputs.steps, sched:n && n.inputs.scheduler, unet:m && m.inputs.unet_name, los, smp:ref(s.inputs.sampler).inputs.sampler_name}; });
    return {t, sas}; };
  for(const [l, re, st] of [['HandTie V2 Core (8 steps)', /handtie/, 8], ['SenseNova Realita × TriPRISM (6 steps)', /SenseNova/, 6], ['TriPRISM (6 steps)', /Sulphur3/, 6]]){
    await page.evaluate(k => REEL.E().setLook({model:k}), M.find(x => x.label===l).key); await page.waitForTimeout(200);
    const x = await graphOf(), A = x.sas[0] || {};
    ok(x.sas.length===1 && re.test(A.unet) && A.steps===st && A.smp==='lcm' && A.sched==='beta57' && !A.los.length && !x.t.fin, l + ': ' + st + ' steps lcm / beta57, no LoRAs, no finish ' + JSON.stringify(x));
  }
  await br.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
