// ✨ P-H3 Image 🧩 LoRAs (Jordan 2026-12-05): your MiniMax H3 LoRAs chained after Pruna's P-H3 LoRA, with strength and trigger words.
// Run: NODE_PATH=$(npm root -g) node ph3/tests/t_ph3_lora.js
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEklEQVR4nGP4z8DAwMDAxMDAAAAoBAMBtNNuJgAAAABJRU5ErkJggg==', 'base64');
let fail = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if(!c) fail++; };
(async () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'), pe = fs.readFileSync(path.join(__dirname, '..', 'h3i-prompts.js'), 'utf8');
  const browser = await chromium.launch(); const page = await browser.newPage({viewport:{width:390, height:844}});
  page.on('pageerror', e => { console.log('PAGEERROR', e.message); fail++; });
  let cat = true, prompts = [], hosts = [], hist = {};
  const LR = ['p-h3-image_lora_bf16.safetensors', 'afkj-style-minimax-h3-base-epoch-10.safetensors', 'AFKJ Final.safetensors', 'minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors',
    'MysticXXX_MMH3-V5.safetensors', 'disney-pixar-style-illustrious-epoch-10.safetensors', 'put_loras_here'];
  const info = host => Object.assign({PH3ImageConditioning:{input:{}}, MiniMaxH3ImageConditioning:{input:{}}, JsonExtractString:{input:{}}, ConditioningZeroOut:{input:{}}, KSampler:{input:{}}, TextGenerateV2:{input:{}}, MiniMaxH3SigmaShift:{input:{}}, ManualSigmas:{input:{}}, ImageScaleToTotalPixels:{input:{}},
    UNETLoader:{input:{required:{unet_name:[['minimax_h3_fl2va_pruned_int8_convrot.safetensors', 'minimax_h3_image_pruned_w4a8.safetensors']]}}},
    // Main lacks AFKJ Final
    LoraLoaderModelOnly:{input:{required:{lora_name:[/main/.test(host) ? LR.filter(n => !/AFKJ Final/.test(n)) : LR]}}},
    CLIPLoader:{input:{required:{clip_name:[['p-h3-image_text_encoder_int8_convrot.safetensors', 'p-h3-image_prompt_upsampler_w4a8.safetensors', 'qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors', 'qwen3.5_9b_w4a8_gptq.safetensors']]}}},
    VAELoader:{input:{required:{vae_name:[['p-h3-image_vae_int8_convrot.safetensors', 'minimax_h3_image_vae_fp16.safetensors']]}}}}, cat ? {StringConcatenate:{input:{}}} : {});
  await page.route('https://app.test/**', r => /h3i-prompts\.js$/.test(r.request().url()) ? r.fulfill({contentType:'text/javascript', body:pe}) : /qwi-prompts\.js$/.test(r.request().url()) ? r.fulfill({contentType:'text/javascript', body:require('fs').readFileSync(require('path').join(__dirname, '..', 'qwi-prompts.js'), 'utf8')}) : r.fulfill({contentType:'text/html', body:html}));
  await page.route(/fonts\.googleapis|rdh3-fresh|icon-tape/, r => r.fulfill({status:200, body:''}));
  const handler = async r => { const u = new URL(r.request().url());
    if(u.pathname==='/object_info') return r.fulfill({contentType:'application/json', body:JSON.stringify(info(u.host))});
    if(u.pathname==='/prompt'){ const b = JSON.parse(r.request().postData()); prompts.push(b.prompt); hosts.push(u.host); const pid = 'pid' + prompts.length;
      const g = b.prompt, sv = Object.keys(g).find(k => g[k].class_type==='SaveImage'), pv = Object.keys(g).find(k => g[k].class_type==='PreviewAny');
      const outputs = {[sv]:{images:[{filename:'ph3_' + prompts.length + '.png', subfolder:'RenderDeck/ph3', type:'output'}]}}; if(pv) outputs[pv] = {text:['A brief.']};
      hist[pid] = {status:{status_str:'success', completed:true}, outputs}; return r.fulfill({contentType:'application/json', body:JSON.stringify({prompt_id:pid})}); }
    if(u.pathname.startsWith('/history/')){ const id = u.pathname.split('/').pop(); return r.fulfill({contentType:'application/json', body:JSON.stringify({[id]:hist[id]})}); }
    if(u.pathname==='/queue') return r.fulfill({contentType:'application/json', body:'{"queue_running":[],"queue_pending":[]}'});
    if(u.pathname==='/view') return r.fulfill({contentType:'image/png', body:PNG});
    r.fulfill({status:404, body:''}); };
  await page.route('https://jordo-desktop.tailadee9a.ts.net/**', handler); await page.route('https://jordo-main.tailadee9a.ts.net/**', handler);
  await page.addInitScript(() => { window.PH3_POLL = 50; });
  await page.goto('https://app.test/rd-ca7a819000b8/ph3/');
  await page.click('[data-mode=make]'); await page.waitForTimeout(300);
  ok(!(await page.$('.lora')) && /none/.test(await page.textContent('#app')), 'no LoRAs to start with');
  await page.click('#addlora'); await page.waitForSelector('[data-lsel="0"]');
  const groups = await page.$$eval('[data-lsel="0"] optgroup', gs => gs.map(g => g.label + ':' + [...g.querySelectorAll('option')].map(o => o.textContent).join('|')));
  ok(/^MiniMax H3:/.test(groups[0]) && /afkj-style-minimax-h3-base-epoch-10/.test(groups[0]) && /AFKJ Final/.test(groups[0]) && /MysticXXX_MMH3-V5/.test(groups[0]), 'MiniMax H3 LoRAs listed (AFKJ ones included)');
  ok(!/p-h3-image_lora|turbo|put_loras_here/.test(groups.join()), 'Pruna\'s own LoRA, turbo LoRAs and the placeholder are not offered');
  ok(/^Other/.test(groups[1] || '') && /disney-pixar-style-illustrious/.test(groups[1]), 'other LoRAs under Other (may not work)');
  await page.selectOption('[data-lsel="0"]', 'afkj-style-minimax-h3-base-epoch-10.safetensors');
  await page.$eval('[data-lstr="0"]', e => { e.value = '0.8'; e.dispatchEvent(new Event('input')); }); ok(/0\.80/.test(await page.textContent('.lora label')), 'strength shows 0.80');
  await page.click('#addlora'); await page.selectOption('[data-lsel="1"]', 'AFKJ Final.safetensors');
  ok(await page.$eval('[data-lwords="1"]', e => e.value)==='disney pixar style', 'AFKJ Final fills its trigger words');
  await page.fill('#prompt', 'a knight in a forest'); await page.click('[data-count="2"]'); await page.click('#make');
  await page.waitForFunction(() => document.querySelectorAll('.lib button').length >= 2, null, {timeout:8000});
  ok(prompts.length===2 && hosts.every(h => /desktop/.test(h)), 'Main lacks AFKJ Final, so both go to Render (' + hosts.join(',') + ')');
  const g = prompts[0], by = c => Object.values(g).filter(n => n.class_type===c), L = by('LoraLoaderModelOnly');
  ok(L.length===3 && L[0].inputs.lora_name==='p-h3-image_lora_bf16.safetensors' && L[0].inputs.strength_model===1, 'Pruna\'s P-H3 LoRA first at 1.0');
  ok(L[1].inputs.lora_name==='afkj-style-minimax-h3-base-epoch-10.safetensors' && L[1].inputs.strength_model===0.8 && g[L[1].inputs.model[0]]===L[0], 'AFKJ LoRA 0.8 chained after it');
  ok(L[2].inputs.lora_name==='AFKJ Final.safetensors' && L[2].inputs.strength_model===1 && g[L[2].inputs.model[0]]===L[1], 'AFKJ Final 1.0 next');
  ok(g[by('MiniMaxH3SigmaShift')[0].inputs.model[0]]===L[2], 'the shift takes the last LoRA');
  const sc = by('StringConcatenate')[0], ci = by('PH3ImageConditioning')[0].inputs;
  ok(sc && sc.inputs.string_a==='disney pixar style.' && g[sc.inputs.string_b[0]].class_type==='TextGenerateV2' && g[ci.prompt[0]]===sc, 'trigger words put before the written prompt');
  ok(/Request: a knight in a forest$/.test(by('TextGenerateV2')[0].inputs.prompt), 'request itself unchanged');
  ok(Object.values(g).every(n => Object.values(n.inputs).every(v => !Array.isArray(v) || (g[v[0]] && typeof v[1]==='number'))), 'links are whole');
  ok(/🧩 afkj-style-minimax-h3-base-epoch-10 0\.8, AFKJ Final 1/.test(await page.textContent('#app')), 'result lists the LoRAs');
  // auto prompt off: words go straight in front
  await page.click('[data-count="1"]'); await page.click('#auto'); const n0 = prompts.length; await page.click('#make');
  for(let i = 0; i < 80 && prompts.length===n0; i++) await page.waitForTimeout(100); await page.waitForTimeout(400);
  ok(Object.values(prompts[n0]).find(n => n.class_type==='PH3ImageConditioning').inputs.prompt==='disney pixar style, a knight in a forest', 'auto prompt off: words lead the prompt');
  // take one off; pin Main with AFKJ Final on: clear message, nothing sent
  await page.click('[data-ldel="0"]'); ok(await page.$$eval('.lora', l => l.length)===1, 'LoRA taken off');
  await page.click('[data-pc="https://jordo-main.tailadee9a.ts.net"]'); const n1 = prompts.length; await page.click('#make'); await page.waitForTimeout(800);
  ok(prompts.length===n1 && /^Main hasn't got AFKJ Final\./.test(await page.textContent('#msg')), 'Main pinned without AFKJ Final: says so (' + await page.textContent('#msg') + ')');
  // H3 Image: no LoRA block, a note instead, and no user LoRAs in its job
  await page.click('[data-pc=""]'); await page.click('[data-model=h3i]'); await page.waitForTimeout(200);
  ok(!(await page.$('.lora')) && /LoRAs work with ✨ P-H3 only/.test(await page.textContent('#app')), 'H3 Image: no LoRA picker, says why');
  await page.screenshot({path:'/tmp/x/h3i_lora.png', fullPage:true});
  await page.click('[data-model=ph3]'); await page.screenshot({path:'/tmp/x/ph3_lora.png', fullPage:true});
  await browser.close(); console.log(fail ? fail + ' FAILED' : 'all passed'); process.exit(fail ? 1 : 0);
})();
