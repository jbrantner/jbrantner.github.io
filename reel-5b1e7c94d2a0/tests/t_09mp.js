// 📐 Reel 0.9 MP size (Jordan 2026-12-06: "Let's try an option for 0.9 mp on any checkpoint"): ⚙ Size for new clips = Standard or 0.9 MP,
// on whichever model or duo is picked (the old 🧪 test swapped in PIKA). Fake PC.
// Run: CLIP=<a ~5 s video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_09mp.js   (from the repo root)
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
  const key = l => M.find(x => x.label===l).key;
  const make = async (o = {}) => { sent.length = 0; const r = await page.evaluate(async o => { const r = await REEL.E().make(Object.assign({words:'she waves', who:[], secs:3, n:1}, o)); return r.ids ? r.ids[0] : JSON.stringify(r); }, o); await page.waitForTimeout(1500);
    const t = await eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id) || {}; return {model:t.model, fin:t.fin, w:t.w, h:t.h}; }, r);
    const G = sent.filter(x => x.g).map(x => x.g)[0] || {};
    const wh = [...new Set(Object.values(G).filter(n => n.inputs && typeof n.inputs.width==='number' && typeof n.inputs.height==='number' && /MiniMax|EmptyH|Latent/i.test(n.class_type)).map(n => n.inputs.width + 'x' + n.inputs.height))];
    const unets = Object.values(G).filter(n => n.class_type==='UNETLoader').map(n => n.inputs.unet_name);
    return {t, wh, unets}; };

  // default: the standard size, as before
  await page.evaluate(k => REEL.E().setLook({model:k, aspect:'16:9'}), key('TriPRISM (6 steps)'));
  let x = await make();
  ok(x.t.w===864 && x.t.h===480 && /triprism/i.test(x.t.model), 'off: standard 864×480 on TriPRISM ' + JSON.stringify(x));
  ok((await page.evaluate(() => REEL.E().look().mp))===0.41, 'look() says standard');

  // ⚙ Size for new clips: 0.9 MP, the picked model stays
  await page.evaluate(() => setSheet()); await page.waitForTimeout(200);
  const z = await page.evaluate(() => [...document.querySelectorAll('#stZ button')].map(b => b.textContent + (b.classList.contains('on') ? ' *' : '')));
  ok(z.length===2 && /Standard · 864×480 \*/.test(z[0]) && /0\.9 MP · 1280×704$/.test(z[1]), '⚙ shows the two sizes for Wide ' + JSON.stringify(z));
  await page.evaluate(() => document.querySelector('#stZ button[data-z="0.9"]').click()); await page.waitForTimeout(200);
  ok(await page.evaluate(() => document.querySelector('#stZ button[data-z="0.9"]').classList.contains('on')), '0.9 MP shows picked');
  await page.evaluate(() => document.querySelector('#stA button[data-a="1:1"]').click()); await page.waitForTimeout(200);
  ok(/960×960/.test(await page.evaluate(() => document.querySelector('#stZ button[data-z="0.9"]').textContent)), 'Square shows 960×960');
  await page.evaluate(() => document.querySelector('#stA button[data-a="16:9"]').click()); await page.waitForTimeout(200);
  await page.evaluate(() => closeSheet());

  x = await make();
  ok(x.t.w===1280 && x.t.h===704 && /triprism/i.test(x.t.model) && !x.t.fin, '0.9 MP on TriPRISM alone: 1280×704, still TriPRISM ' + JSON.stringify(x));
  ok(x.unets.every(u => /TriPRISM/.test(u)), 'no PIKA swapped in ' + JSON.stringify(x.unets));
  ok(x.wh.length===0 || x.wh.every(s => s==='1280x704'), 'graph sizes ' + JSON.stringify(x.wh));
  ok((await eng.evaluate(() => H3.S.f.t09))===false, 'the size flag is per send');

  await page.evaluate(k => REEL.E().setLook({model:k, finAt:0.5}), key('TriPRISM → H3 Reference finish'));
  x = await make();
  ok(x.t.w===1280 && x.t.h===704 && /triprism/i.test(x.t.model) && x.t.fin && /ref2va/.test(x.t.fin.m), '0.9 MP on a duo: both models, 1280×704 ' + JSON.stringify(x));

  await page.evaluate(k => REEL.E().setLook({model:k, aspect:'9:16'}), key('H3 Reference → PIKA finish'));
  x = await make();
  ok(x.t.w===704 && x.t.h===1280 && /ref2va/.test(x.t.model), 'Tall on H3 Reference → PIKA: 704×1280 ' + JSON.stringify(x));
  await page.evaluate(k => REEL.E().setLook({model:k, aspect:'1:1'}), key('PRISM PIKA'));
  x = await make();
  ok(x.t.w===960 && x.t.h===960, 'Square on PIKA: 960×960 ' + JSON.stringify(x));

  // survives a reload of the setting
  ok((await page.evaluate(() => REEL.E().look().mp))===0.9 && (await eng.evaluate(() => H3.S.reelMp))===0.9, 'remembered');

  // ⬆ upscale never shrinks a 0.9 MP clip, and older sizes upscale as before
  const ud = await eng.evaluate(() => [[864, 480], [640, 640], [480, 864], [960, 960], [1280, 704]].map(([w, h]) => { const d = H3.upDims({w, h, up:{scale:1.5}}); return d.w + 'x' + d.h; }));
  ok(JSON.stringify(ud)===JSON.stringify(['1280x704', '768x768', '704x1280', '960x960', '1344x736']), 'upscale sizes ' + JSON.stringify(ud));

  // 📐 a ✨ pass on a 0.9 MP clip starts with one picture (Main ran out of memory on a 960² upscale with pictures); standard clips as before
  const caps = await eng.evaluate(() => [[960, 960, 1.5], [1280, 704, 1.5], [960, 960, 1], [864, 480, 1.5], [864, 480, 1], [640, 640, 1.2]].map(([w, h, k]) => H3.upRefCap({w, h, up:{scale:k}})));
  ok(JSON.stringify(caps)===JSON.stringify([1, 1, 1, 2, 99, 2]), 'pictures on a ✨ pass ' + JSON.stringify(caps));
  // back to standard
  await page.evaluate(() => REEL.E().setLook({mp:0, aspect:'16:9'}));
  x = await make();
  ok(x.t.w===864 && x.t.h===480, 'Standard again: 864×480 ' + JSON.stringify(x));
  await br.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
