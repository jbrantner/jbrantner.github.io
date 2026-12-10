// ✨ P-H3 Image 🎨 style + ✨ quality words (Jordan 2026-12-05: Reel's style/quality prompts on P-H3).
// Run: NODE_PATH=$(npm root -g) node ph3/tests/t_ph3_style.js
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
  const labels = await page.$$eval('[data-art]', b => b.map(x => x.textContent).join('|'));
  ok(labels==='Off|✏ 2D anime|✏ 2D Disney Pixar|🧊 3D animated|🖍 Cartoon|🎥 Realistic', 'Reel\'s styles offered (' + labels + ')');
  ok(!(await page.$('[data-qw]')), 'quality words off to start with, no chips');
  await page.click('[data-art="2dpixar"]'); await page.click('#qon');
  ok(await page.$$eval('[data-qw][aria-pressed=true]', b => b.map(x => x.dataset.qw).join(','))==='faces,clothes,image', 'default quality words: faces, clothes, sharp image');
  ok(!/smooth|real-time|Handheld|flicker/i.test(await page.textContent('.qw')), 'no motion-only words');
  await page.click('[data-qw="golden"]'); await page.click('[data-qw="studio"]');
  ok(await page.$eval('[data-qw="golden"]', b => b.getAttribute('aria-pressed'))==='false' && await page.$eval('[data-qw="studio"]', b => b.getAttribute('aria-pressed'))==='true', 'light is pick-one');
  await page.click('[data-qw="clothes"]');
  await page.fill('#prompt', 'a knight in a forest'); await page.click('#make');
  await page.waitForFunction(() => document.querySelectorAll('.lib button').length >= 1, null, {timeout:8000});
  const g = prompts[0], by = c => Object.values(g).filter(n => n.class_type===c), ci = by('PH3ImageConditioning')[0].inputs, tg = by('TextGenerateV2')[0].inputs;
  ok(/^Aspect ratio: 3:4\nRequest: The picture is a soft painterly 2D illustration in Disney Pixar style.*backgrounds\. a knight in a forest$/.test(tg.prompt), 'the writer is told the style');
  const last = g[ci.prompt[0]], first = by('StringConcatenate').find(n => Array.isArray(n.inputs.string_b));
  ok(first && /^The picture is a soft painterly 2D illustration in Disney Pixar style/.test(first.inputs.string_a) && g[first.inputs.string_b[0]].class_type==='TextGenerateV2', 'style put in front of the written prompt');
  ok(last.class_type==='StringConcatenate' && g[last.inputs.string_a[0]]===first && last.inputs.string_b==='Faces, hands and bodies are consistent and correctly formed. Clean three-point studio lighting: a soft key light, a gentle fill and a subtle back light that separates the subject from the background. The image is sharp and highly detailed, with clean lighting.', 'quality words after it, in chip order (' + last.inputs.string_b + ')');
  ok(Object.values(g).find(n => n.class_type==='PreviewAny').inputs.source[0]===ci.prompt[0], 'shows the whole prompt sent');
  ok(Object.values(g).every(n => Object.values(n.inputs).every(v => !Array.isArray(v) || (g[v[0]] && typeof v[1]==='number'))), 'links are whole');
  ok(/✏ 2D Disney Pixar · ✨ quality words/.test(await page.textContent('#app')), 'result names the style');
  // auto prompt off, with a LoRA's trigger words: one plain string
  await page.click('#addlora'); await page.selectOption('[data-lsel="0"]', 'AFKJ Final.safetensors'); await page.click('[data-art="3d"]'); await page.click('#auto');
  let n0 = prompts.length; await page.click('#make'); for(let i = 0; i < 80 && prompts.length===n0; i++) await page.waitForTimeout(100); await page.waitForTimeout(300);
  const p2 = Object.values(prompts[n0]).find(n => n.class_type==='PH3ImageConditioning').inputs.prompt;
  ok(/^disney pixar style\. The picture is a still from a modern 3D animated feature film:.*materials\. a knight in a forest Faces, hands.*clean lighting\.$/.test(p2), 'auto off: words, style, request, quality in one line (' + p2.slice(0, 90) + '…)');
  // ↻ Again brings the style back
  await page.click('[data-art=""]'); await page.click('#again'); await page.waitForTimeout(300);
  ok(await page.$eval('[data-art="3d"]', b => b.getAttribute('aria-pressed'))==='true', '↻ Again restores the style');
  // 🆕 H3 Image: style + quality around its caption too
  await page.click('[data-model=h3i]'); await page.click('#auto'); await page.waitForTimeout(300); n0 = prompts.length; await page.click('#make');
  for(let i = 0; i < 80 && prompts.length===n0; i++) await page.waitForTimeout(100); await page.waitForTimeout(300);
  const gi = prompts[n0], mc = Object.values(gi).find(n => n.class_type==='MiniMaxH3ImageConditioning').inputs, top = gi[mc.prompt[0]];
  ok(top && top.class_type==='StringConcatenate' && /^Faces, hands/.test(top.inputs.string_b) && /The picture is a still from a modern 3D/.test(gi[top.inputs.string_a[0]].inputs.string_a), 'H3 Image: style before, quality after its caption');
  await page.screenshot({path:'/tmp/x/style.png', fullPage:true});
  await browser.close(); console.log(fail ? fail + ' FAILED' : 'all passed'); process.exit(fail ? 1 : 0);
})();
