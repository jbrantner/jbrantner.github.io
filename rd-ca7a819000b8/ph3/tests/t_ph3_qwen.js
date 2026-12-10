// 📷 Qwen 2.1 on the ✨ P-H3 page (Jordan 2026-12-09: one realistic model for characters, with reference pictures).
// Run: NODE_PATH=$(npm root -g) node ph3/tests/t_ph3_qwen.js
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEklEQVR4nGP4z8DAwMDAxMDAAAAoBAMBtNNuJgAAAABJRU5ErkJggg==', 'base64');
let fail = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if(!c) fail++; };
(async () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'), pe = fs.readFileSync(path.join(__dirname, '..', 'h3i-prompts.js'), 'utf8'), qpe = fs.readFileSync(path.join(__dirname, '..', 'qwi-prompts.js'), 'utf8');
  const browser = await chromium.launch(); const page = await browser.newPage({viewport:{width:390, height:844}});
  page.on('pageerror', e => { console.log('PAGEERROR', e.message); fail++; });
  let prompts = [], hosts = [], hist = {}, mainHasQwen = false, tfix = true, downloads = [];
  const info = host => { const q = /desktop/.test(host) || mainHasQwen;
    return {PH3ImageConditioning:{input:{}}, TextGenerateV2:{input:{}}, MiniMaxH3SigmaShift:{input:{}}, ManualSigmas:{input:{}}, ImageScaleToTotalPixels:{input:{}}, StringConcatenate:{input:{}},
      TextEncodeQwenImage21:{input:{}}, QwenImage21Cache:{input:{}}, CFGGuider:{input:{}}, EmptyLatentImage:{input:{}}, BatchImagesNode:{input:{}}, PrimitiveStringMultiline:{input:{}},
      UNETLoader:{input:{required:{unet_name:[['minimax_h3_fl2va_pruned_int8_convrot.safetensors'].concat(q ? ['qwen_image_2.1_turbo_int8_convrot.safetensors'] : [])]}}},
      LoraLoaderModelOnly:{input:{required:{lora_name:[['p-h3-image_lora_bf16.safetensors', 'qwen_image_2.1_turbo_lora_avg_rank_178_bf16.safetensors']]}}},
      CLIPLoader:{input:{required:{clip_name:[['p-h3-image_text_encoder_int8_convrot.safetensors', 'p-h3-image_prompt_upsampler_w4a8.safetensors'].concat(q ? ['qwen3vl_8b_int8_convrot.safetensors', 'qwen3.5_9b_qwen_image_2.1_pe_t2i.int8_convrot.safetensors', 'qwen3.5_9b_qwen_image_2.1_pe_i2i.int8_convrot.safetensors'] : [])]}}},
      VAELoader:{input:{required:{vae_name:[['p-h3-image_vae_int8_convrot.safetensors'].concat(q ? ['qwen_image_2.1_vae_bf16.safetensors'] : [], q && tfix ? ['texture_fix_vae_for_qwen_image_2.1_bf16.safetensors'] : [])]}}}}; };
  await page.route('https://app.test/**', r => /h3i-prompts\.js$/.test(r.request().url()) ? r.fulfill({contentType:'text/javascript', body:pe}) : /qwi-prompts\.js$/.test(r.request().url()) ? r.fulfill({contentType:'text/javascript', body:qpe}) : r.fulfill({contentType:'text/html', body:html}));
  await page.route(/fonts\.googleapis|rdh3-fresh|icon-tape/, r => r.fulfill({status:200, body:''}));
  let up = 0;
  const handler = async r => { const u = new URL(r.request().url());
    if(u.pathname==='/object_info') return r.fulfill({contentType:'application/json', body:JSON.stringify(info(u.host))});
    if(u.pathname==='/upload/image'){ up++; return r.fulfill({contentType:'application/json', body:JSON.stringify({name:'ph3_up' + up + '.jpg', subfolder:''})}); }
    if(u.pathname==='/renderdeck/download'){ downloads.push(JSON.parse(r.request().postData())); return r.fulfill({contentType:'application/json', body:'{"ok":true}'}); }
    if(u.pathname==='/prompt'){ const b = JSON.parse(r.request().postData()); prompts.push(b.prompt); hosts.push(u.host); const pid = 'pid' + prompts.length;
      const g = b.prompt, sv = Object.keys(g).find(k => g[k].class_type==='SaveImage');
      hist[pid] = {status:{status_str:'success', completed:true}, outputs:{[sv]:{images:[{filename:'qwi_' + prompts.length + '.png', subfolder:'RenderDeck/ph3', type:'output'}]}}};
      return r.fulfill({contentType:'application/json', body:JSON.stringify({prompt_id:pid})}); }
    if(u.pathname.startsWith('/history/')){ const id = u.pathname.split('/').pop(); return r.fulfill({contentType:'application/json', body:JSON.stringify({[id]:hist[id]})}); }
    if(u.pathname==='/queue') return r.fulfill({contentType:'application/json', body:'{"queue_running":[],"queue_pending":[]}'});
    if(u.pathname==='/view') return r.fulfill({contentType:'image/png', body:PNG});
    r.fulfill({status:404, body:''}); };
  await page.route('https://jordo-desktop.tailadee9a.ts.net/**', handler); await page.route('https://jordo-main.tailadee9a.ts.net/**', handler);
  await page.addInitScript(() => { window.PH3_POLL = 50; });
  await page.goto('https://app.test/rd-ca7a819000b8/ph3/');
  await page.click('[data-model=qwi]'); await page.waitForTimeout(300);
  const t = await page.textContent('#app');
  ok(/Qwen-Image 2\.1 Turbo/.test(t) && /2 MP · default/.test(t), 'Qwen chip: note and 1/2/4 MP sizes');
  ok(await page.$eval('[data-mp="2"]', e => e.getAttribute('aria-pressed'))==='true', 'starts on 2 MP');
  ok(!!(await page.$('#auto')) && !!(await page.$('#qtex')) && /Qwen 2\.1's own prompt writer/.test(t), 'Auto prompt (Qwen\'s writer) + texture-fix VAE switch');
  ok(!(await page.$('.lora')) && /LoRAs work with ✨ P-H3 only/.test(t), 'no LoRA picker on Qwen');
  // new picture with two references
  await page.click('[data-mode=make]'); await page.waitForTimeout(100);
  ok(/Reference pictures \(optional/.test(await page.textContent('#app')), 'new picture offers reference pictures');
  for(let i = 0; i < 2; i++) await page.setInputFiles('#file', {name:'ref' + i + '.png', mimeType:'image/png', buffer:PNG});
  await page.waitForFunction(() => document.querySelectorAll('.pic img').length===2);
  await page.click('[data-ratio="2:3"]'); await page.click('[data-art=real]');
  await page.fill('#prompt', 'The woman in Picture 1 wearing the armour from picture 2, standing on a cliff at dawn');
  await page.click('#make'); await page.waitForFunction(() => document.querySelectorAll('.lib button').length >= 1, null, {timeout:8000});
  let g = prompts[0], by = c => Object.values(g).filter(n => n.class_type===c);
  ok(hosts[0].includes('desktop'), 'Main has no Qwen, so it goes to Render');
  const enc = by('TextEncodeQwenImage21')[0].inputs;
  ok(enc.clip && g[enc.clip[0]].inputs.clip_name==='qwen3vl_8b_int8_convrot.safetensors' && g[enc.clip[0]].inputs.type==='qwen_image', 'Qwen3-VL 8B encoder, type qwen_image');
  const tg = by('TextGenerateV2')[0].inputs;
  ok(tg && g[tg.clip[0]].inputs.clip_name==='qwen3.5_9b_qwen_image_2.1_pe_i2i.int8_convrot.safetensors' && g[tg.clip[0]].inputs.type==='qwen_image', 'pictures in: the i2i prompt writer');
  ok(/^The picture is a live-action photograph/.test(tg.prompt) && /The woman in <image1> wearing the armour from <image2>, standing on a cliff at dawn/.test(tg.prompt) && !/[Pp]icture \d/.test(tg.prompt), 'writer gets 🎥 style + her words with Picture N → <imageN>');
  ok(/Edit Prompt Enhancer/.test(g[tg.system_prompt[0]].inputs.value) && tg.thinking===false && tg.sampling_mode==='on' && tg['sampling_mode.top_k']===20 && tg['sampling_mode.presence_penalty']===0 && tg.max_length===4096, 'template system prompt + sampling, thinking off');
  const bt = g[tg['images.image1'][0]]; ok(bt.class_type==='BatchImagesNode' && bt.inputs['images.image0'] && bt.inputs['images.image1'], 'both pictures batched into the writer');
  const sc0 = g[enc.prompt[0]]; ok(sc0.class_type==='StringConcatenate' && /^The picture is a live-action/.test(sc0.inputs.string_a) && g[sc0.inputs.string_b[0]].class_type==='TextGenerateV2', 'style put in front of the written prompt');
  ok(!!by('PreviewAny').length, 'written prompt sent back');
  ok(enc['images.image_1'] && enc['images.image_2'] && !enc['images.image_3'] && enc.vae && enc.negative_prompt==='' && enc.resolution===0, 'two pictures + VAE, empty negative, resolution 0');
  const sc = by('ImageScaleToTotalPixels'); ok(sc.length===2 && sc.every(s => s.inputs.megapixels===1), 'references scaled to 1 MP');
  const el = by('EmptyLatentImage')[0]; ok(el && el.inputs.width===1184 && el.inputs.height===1760, 'new picture: empty 2 MP 2:3 latent (' + (el && el.inputs.width + 'x' + el.inputs.height) + ')');
  const s = by('SamplerCustomAdvanced')[0].inputs, gd = g[s.guider[0]].inputs;
  ok(g[s.latent_image[0]].class_type==='EmptyLatentImage', 'sampler uses the empty latent');
  ok(g[gd.model[0]].class_type==='QwenImage21Cache' && g[g[gd.model[0]].inputs.model[0]].inputs.unet_name==='qwen_image_2.1_turbo_int8_convrot.safetensors' && gd.cfg===1, 'Turbo int8 → cache → CFGGuider CFG 1');
  ok(g[gd.positive[0]].class_type==='TextEncodeQwenImage21' && gd.positive[1]===0 && gd.negative[1]===1, 'positive/negative from the encoder');
  ok(g[s.sampler[0]].inputs.sampler_name==='euler' && g[s.sigmas[0]].inputs.sigmas.startsWith('1.0, 0.978453'), 'euler + Turbo 8-step sigmas');
  const vd = by('VAEDecode')[0].inputs; ok(g[vd.vae[0]].inputs.vae_name==='texture_fix_vae_for_qwen_image_2.1_bf16.safetensors' && g[enc.vae[0]].inputs.vae_name==='qwen_image_2.1_vae_bf16.safetensors', 'decodes with the texture-fix VAE, encodes with the official one');
  ok(/RenderDeck\/ph3\/qwi$/.test(by('SaveImage')[0].inputs.filename_prefix), 'saves as RenderDeck/ph3/qwi');
  ok(!by('LoraLoaderModelOnly').length, 'no LoRAs');
  ok(Object.values(g).every(n => Object.values(n.inputs).every(v => !Array.isArray(v) || (g[v[0]] && typeof v[1]==='number'))), 'links are whole');
  ok(/📷 Qwen 2\.1 · New picture/.test(await page.textContent('#app')), 'result says Qwen 2.1');
  // edit, texture fix off
  await page.click('#qtex'); await page.click('#auto'); await page.click('[data-mode=edit]'); await page.click('[data-mp="1"]'); await page.fill('#prompt', 'make it night'); const n0 = prompts.length; await page.click('#make');
  for(let i = 0; i < 80 && prompts.length===n0; i++) await page.waitForTimeout(100); await page.waitForTimeout(300);
  g = prompts[n0]; const e2 = by('TextEncodeQwenImage21')[0].inputs, s2 = by('SamplerCustomAdvanced')[0].inputs;
  ok(s2.latent_image[0]===Object.keys(g).find(k => g[k].class_type==='TextEncodeQwenImage21') && s2.latent_image[1]===2 && !by('EmptyLatentImage').length, 'edit: latent from the encoder (Picture 1\'s size)');
  ok(by('ImageScaleToTotalPixels')[0].inputs.megapixels===1, 'Picture 1 scaled to the size picked (1 MP)');
  ok(g[by('VAEDecode')[0].inputs.vae[0]].inputs.vae_name==='qwen_image_2.1_vae_bf16.safetensors', 'texture-fix off: official VAE decodes');
  ok(/make it night/.test(e2.prompt) && !by('TextGenerateV2').length, 'auto off: her words go straight in, no writer');
  // plain new picture, auto on: t2i writer
  await page.click('#auto'); await page.click('[data-mode=make]'); for(let i = 0; i < 2; i++) await page.click('[data-del="0"]'); await page.fill('#prompt', 'a college student on her couch');
  const n2 = prompts.length; await page.click('#make'); for(let i = 0; i < 80 && prompts.length===n2; i++) await page.waitForTimeout(100); await page.waitForTimeout(300);
  g = prompts[n2]; const t3 = by('TextGenerateV2')[0].inputs;
  ok(t3 && g[t3.clip[0]].inputs.clip_name==='qwen3.5_9b_qwen_image_2.1_pe_t2i.int8_convrot.safetensors' && g[t3.clip[0]].inputs.type==='stable_diffusion' && t3['sampling_mode.presence_penalty']===1.5 && !t3['images.image1'], 'no pictures: the t2i writer, no images');
  ok(/Image Prompt Rewriting Expert/.test(g[t3.system_prompt[0]].inputs.value) && /a college student on her couch$/.test(t3.prompt), 't2i system prompt, her words');
  // missing files on a pinned PC: offers the three Qwen files
  await page.click('[data-pc="https://jordo-main.tailadee9a.ts.net"]'); const n1 = prompts.length; await page.click('#make'); await page.waitForTimeout(800);
  ok(prompts.length===n1 && /Main is missing Qwen-Image 2\.1 Turbo \(int8\), Qwen3-VL 8B text encoder \(int8\), Qwen-Image 2\.1 VAE, Qwen 2\.1 prompt writer \(new pictures\)/.test(await page.textContent('#msg')), 'Main pinned: lists the missing Qwen files (+ writer)');
  await page.click('#getb'); await page.waitForTimeout(800);
  ok(downloads.length >= 1 && /Comfy-Org\/Qwen-Image-2\.1\/resolve\/main\/diffusion_models\/qwen_image_2\.1_turbo_int8_convrot/.test(downloads[0].url) && downloads[0].kind==='diffusion_models', 'downloads from Comfy-Org/Qwen-Image-2.1');
  await page.screenshot({path:'/tmp/x/qwi.png', fullPage:true});
  // back to P-H3: auto prompt back, sizes back
  await page.click('[data-pc=""]'); await page.click('[data-model=ph3]'); await page.waitForTimeout(200);
  ok(!!(await page.$('#auto')) && await page.$eval('[data-mp="4"]', e => e.getAttribute('aria-pressed'))==='true', 'P-H3: Auto prompt back, 4 MP default');
  await browser.close(); console.log(fail ? fail + ' FAILED' : 'all passed'); process.exit(fail ? 1 : 0);
})();
