// 🎨 AFKJ Final (Jordan 2026-12-03): the LoRA shows in the style LoRA list and fills its trigger "disney pixar style".
// Run: NODE_PATH=$(npm root -g) node tests/t_afkjfinal.js
const { chromium } = require('playwright');
const path = require('path'), http = require('http'), fs = require('fs');
const R = 'http://render.test';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if(!c) fails++; };
const SCHEMA = {
  EasyCache:{input:{required:{model:['MODEL'], reuse_threshold:['FLOAT',{default:0.2}], start_percent:['FLOAT',{default:0.15}], end_percent:['FLOAT',{default:0.95}], verbose:['BOOLEAN',{default:false}]}}},
  ModelAttentionBackend:{input:{required:{model:['MODEL'], attention:[['pytorch attention','comfy kitchen attention'], {default:'pytorch attention'}]}}},
  UNETLoader:{input:{required:{unet_name:[['DaSiWa-MiniMaxH3-Hybrid-V2.safetensors', 'minimax_h3_fl2va_pruned_int8_convrot.safetensors']], weight_dtype:[['default']]}}},
  LoraLoaderModelOnly:{input:{required:{lora_name:[['AFK_Claude_minimaxh3.safetensors','AFKJ Final.safetensors','AFKJ_02.safetensors','MMH3-Realism-V2-HyperFlow-ref2va.safetensors','DetailSlider-V1.safetensors','MMH3-RealismSlider-V1.safetensors','h3-realism-people-t2v-i2v-r2v.safetensors','minimax_h3_cinematic_v2_tutu.safetensors']], strength_model:['FLOAT', {default:1}]}}},
  MiniMaxH3MotionContext:{input:{required:{}, optional:{context_frames:['IMAGE'], context_latent:['LATENT'], audio_vae:['VAE'], context_audio:['AUDIO']}}},
  CLIPLoader:{input:{required:{clip_name:[['minimax_h3_text_encoder.safetensors']], type:[['minimax']], device:[['default']]}}},
  VAELoader:{input:{required:{vae_name:[['minimax_h3_video_vae_fp16.safetensors', 'minimax_h3_audio_vae.safetensors']]}}},
};
const OTHER = ['MiniMaxH3ReferenceToVideo','MiniMaxH3ImageToVideo','MiniMaxH3MotionContextTrim','MiniMaxH3MotionContextSaveLatent','MiniMaxH3MotionContextLoadLatent','MiniMaxH3AddGuide','MMH3FitReferences','RenderDeckH3Join',
  'LoadImage','LoadVideo','LoadAudio','BasicGuider','BasicScheduler','KSamplerSelect','RandomNoise','SamplerCustomAdvanced','VAEDecodeTiled','VAEDecodeAudio','CreateVideo','SaveVideo','ConcatenateVideo','GetVideoComponents','ImageScale'];
const node = (g, t) => Object.values(g).find(n => n.class_type===t);
const POSTED = [];
(async () => {
  const root = path.join(__dirname, '..'); const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : 'application/octet-stream'}); r.end(b); }); }).listen(8061);
  const br = await chromium.launch(), page = await br.newPage({viewport:{width:390, height:844}});
  page.on('pageerror', e => { console.log('PAGE ERROR', e.message); fails++; });
  await page.route(R + '/**', async rt => { const u = new URL(rt.request().url()), p = u.pathname, J = o => rt.fulfill({status:200, contentType:'application/json', headers:{'Access-Control-Allow-Origin':'*'}, body:JSON.stringify(o)});
    if(p==='/system_stats') return J({devices:[]});
    if(p==='/object_info' || p.startsWith('/object_info/')){ const c = decodeURIComponent(p.slice(13)); if(!c){ const all = Object.assign({}, SCHEMA); OTHER.forEach(o => all[o] = {input:{required:{}}}); return J(all); } return J(SCHEMA[c] ? {[c]:SCHEMA[c]} : OTHER.includes(c) ? {[c]:{input:{required:{}}}} : {}); }
    if(p==='/queue') return J({queue_running:[], queue_pending:[]});
    if(p==='/prompt'){ POSTED.push(JSON.parse(rt.request().postData()).prompt); return J({prompt_id:'pid' + POSTED.length}); }
    if(p==='/renderdeck/images') return J({shared:true, pc:'Output_Render', images:[]});
    if(p.startsWith('/userdata/')) return rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''});
    return rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}); });
  await page.addInitScript(r => { localStorage.clear(); window.H3_PCS = [{name:'Render', url:r, on:true, speed:1}]; }, R);
  await page.goto('http://127.0.0.1:8061/index.html?engine=1');
  await page.waitForFunction(() => H3.families().length > 1, null, {timeout:20000});
  await page.waitForFunction(() => window.H3Engine && H3Engine.ready && H3Engine.ready(), null, {timeout:20000});
  const r = await page.evaluate(() => ({list:H3Engine.styleLoraList(), w0:H3.loraWords0('AFKJ Final.safetensors'), wSub:H3.loraWords0('sub\\AFKJ Final.safetensors'), wOld:H3.loraWords0('AFK_Claude_minimaxh3.safetensors')}));
  console.log(JSON.stringify(r));
  const F = r.list.find(x => x.name==='AFKJ Final.safetensors');
  ok(!!F, 'AFKJ Final shows in the style LoRA list'); ok(F && F.words==='disney pixar style', 'its words fill in as "disney pixar style"');
  ok(!r.list.some(x => x.name==='AFKJ_02.safetensors'), 'the other test LoRA stays out of the list');
  ok(r.wSub==='disney pixar style', 'works in a subfolder too'); ok(r.wOld==='', 'other LoRAs get no made-up words');
  await page.evaluate(() => { H3.S.loraWords = {'AFKJ Final.safetensors':'my own words'}; });
  ok((await page.evaluate(() => H3Engine.styleLoraList().find(x => x.name==='AFKJ Final.safetensors').words))==='my own words', 'words she typed herself win');
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); await br.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
