// 🧍 Character Creator 📷 Qwen 2.1 (Jordan 2026-12-09): realistic turnaround sheets with Qwen-Image 2.1 Turbo, sentence prompt, one optional reference photo.
// Run: NODE_PATH=$(npm root -g) node cc-4a2d87b53451/tests/t_cc_qwen.js
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const R = 'https://jordo-desktop.tailadee9a.ts.net', M = 'https://jordo-main.tailadee9a.ts.net';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEklEQVR4nGP4z8DAwMDAxMDAAAAoBAMBtNNuJgAAAABJRU5ErkJggg==', 'base64');
let fail = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if(!c) fail++; };
(async () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const browser = await chromium.launch(); const page = await browser.newPage({viewport:{width:390, height:844}});
  page.on('pageerror', e => { console.log('PAGEERROR', e.message); fail++; });
  const prompts = [], hist = {}, uploads = [];
  const Q = {UNETLoader:{input:{required:{unet_name:[['minimax_h3_fl2va_pruned_int8_convrot.safetensors', 'qwen_image_2.1_turbo_int8_convrot.safetensors']]}}},
    CLIPLoader:{input:{required:{clip_name:[['qwen3vl_8b_int8_convrot.safetensors']]}}}, VAELoader:{input:{required:{vae_name:[['qwen_image_2.1_vae_bf16.safetensors', 'texture_fix_vae_for_qwen_image_2.1_bf16.safetensors']]}}},
    TextEncodeQwenImage21:{input:{}}, QwenImage21Cache:{input:{}}, CFGGuider:{input:{}}, ManualSigmas:{input:{}}, SamplerCustomAdvanced:{input:{}}, ImageScaleToTotalPixels:{input:{}}};
  const handler = async r => { const u = new URL(r.request().url()), main = u.origin === M;
    if(u.pathname === '/models/checkpoints') return r.fulfill({contentType:'application/json', body:JSON.stringify(['BismuthIlMix_v8.safetensors', 'oneObsession_v24.safetensors'])});
    if(u.pathname === '/models/loras') return r.fulfill({contentType:'application/json', body:JSON.stringify(['disney-pixar-style-illustrious-epoch-10.safetensors'])});
    if(u.pathname.startsWith('/object_info/')){ const c = u.pathname.split('/').pop(); const d = main ? null : Q[c]; return r.fulfill({contentType:'application/json', body:JSON.stringify(d ? {[c]:d} : {})}); }
    if(u.pathname === '/upload/image'){ uploads.push(u.origin); return r.fulfill({contentType:'application/json', body:JSON.stringify({name:'cc_ref_x.jpg', subfolder:''})}); }
    if(u.pathname === '/prompt'){ const b = JSON.parse(r.request().postData()); prompts.push({pc:u.origin, g:b.prompt}); const pid = 'pid' + prompts.length, g = b.prompt, sv = Object.keys(g).find(k => g[k].class_type === 'SaveImage');
      hist[pid] = {status:{status_str:'success'}, outputs:{[sv]:{images:[{filename:'sheet_qwen_000' + prompts.length + '_.png', subfolder:'RenderDeck/charcreator', type:'output'}]}}}; return r.fulfill({contentType:'application/json', body:JSON.stringify({prompt_id:pid})}); }
    if(u.pathname.startsWith('/history/')){ const id = u.pathname.split('/').pop(); return r.fulfill({contentType:'application/json', body:JSON.stringify(hist[id] ? {[id]:hist[id]} : {})}); }
    if(u.pathname === '/queue') return r.fulfill({contentType:'application/json', body:'{"queue_running":[],"queue_pending":[]}'});
    if(u.pathname === '/view') return r.fulfill({contentType:'image/png', body:PNG, headers:{'Access-Control-Allow-Origin':'*'}});
    if(u.pathname.startsWith('/userdata/')) return r.request().method() === 'POST' ? r.fulfill({contentType:'application/json', body:'{}'}) : r.fulfill({status:404, body:''});
    r.fulfill({status:404, body:''}); };
  await page.route(R + '/**', handler); await page.route(M + '/**', handler);
  await page.route('https://app.test/**', r => r.fulfill({contentType:'text/html', body:html}));
  await page.route(/fonts\.g|icon-|manifest/, r => r.fulfill({status:200, body:''}));
  await page.addInitScript(() => { window.CC_POLL = 60; window.CC_NO_WS = true; });
  await page.goto('https://app.test/cc-4a2d87b53451/');
  await page.waitForFunction(() => [...document.querySelectorAll('#ckpt option')].some(o => /Qwen/.test(o.textContent)));
  const opts = await page.$$eval('#ckpt option', l => l.map(o => o.textContent)); ok(opts[0] === '📷 Qwen 2.1 (realistic)' && opts.includes('BismuthIlMix_v8'), 'Qwen 2.1 listed first under Realistic: ' + opts);
  ok(await page.$eval('#ckpt', s => s.value) === 'BismuthIlMix_v8.safetensors', 'still starts on Bismuth');
  ok(await page.$eval('#refBox', b => b.hidden) && !await page.$eval('#loraBox', b => b.hidden), 'Illustrious: LoRAs shown, no reference photo box');
  await page.selectOption('#ckpt', '__qwen__');
  ok(!await page.$eval('#refBox', b => b.hidden) && await page.$eval('#loraBox', b => b.hidden), 'Qwen: reference photo box shown, LoRAs hidden');
  ok(/Qwen 2\.1: realistic photo sheet, 16:9 \(1920×1088\)/.test(await page.textContent('#fixed')), 'Qwen recipe line');
  // words only
  await page.fill('#desc', 'young woman, short blue hair, green eyes, freckles, oversized maroon hoodie, grey leggings, white sneakers');
  await page.click('#count [data-c="1"]'); await page.click('#go');
  await page.waitForFunction(() => document.querySelectorAll('#lib .card img').length === 1, null, {timeout:8000}).then(() => ok(true, 'sheet lands in the Library'), () => ok(false, 'sheet lands in the Library'));
  ok(prompts.length === 1 && prompts[0].pc === R, 'only Render has Qwen: the job goes to Render');
  let g = prompts[0].g, by = c => Object.values(g).filter(n => n.class_type === c);
  const enc = by('TextEncodeQwenImage21')[0].inputs;
  ok(/shows the same woman five times\. On the left two thirds, three full-body views/.test(enc.prompt) && /On the right third, two large close-up portraits stacked one above the other/.test(enc.prompt) && /All five views/.test(enc.prompt) && /\+ front and profile face close-ups/.test(await page.textContent('#fixed')), '🙂 Face close-ups on by default: two face views on the right');
  await page.click('#faces [data-f="0"]'); await page.click('#go'); for(let i = 0; i < 80 && prompts.length < 2; i++) await page.waitForTimeout(100);
  { const e0 = Object.values(prompts[1].g).find(n => n.class_type === 'TextEncodeQwenImage21').inputs; ok(!/close-up/.test(e0.prompt) && /the same woman three times side by side/.test(e0.prompt), 'switched off: bodies only'); }
  prompts.splice(1, 1); await page.click('#faces [data-f="1"]');
  ok(/^A realistic character turnaround reference sheet/.test(enc.prompt) && /side in profile\. Young woman, short blue hair, green eyes, freckles, oversized maroon hoodie, grey leggings, white sneakers\. All five views/.test(enc.prompt) && /from the front.*from the side.*from behind/.test(enc.prompt) && /white studio background/.test(enc.prompt), 'sentence prompt with her words: ' + enc.prompt.slice(0, 140));
  ok(!enc['images.image_1'] && !enc.vae && enc.negative_prompt === '' && g[enc.clip[0]].inputs.clip_name === 'qwen3vl_8b_int8_convrot.safetensors' && g[enc.clip[0]].inputs.type === 'qwen_image', 'no picture: encoder only, empty negative');
  const el = by('EmptyLatentImage')[0].inputs; ok(el.width === 1920 && el.height === 1088, '1920x1088');
  const s = by('SamplerCustomAdvanced')[0].inputs, gd = g[s.guider[0]].inputs;
  ok(g[gd.model[0]].class_type === 'QwenImage21Cache' && g[g[gd.model[0]].inputs.model[0]].inputs.unet_name === 'qwen_image_2.1_turbo_int8_convrot.safetensors' && gd.cfg === 1 && g[s.sampler[0]].inputs.sampler_name === 'euler' && /^1\.0, 0\.978453/.test(g[s.sigmas[0]].inputs.sigmas), 'Turbo int8, cache, CFG 1, euler, 8-step sigmas');
  ok(g[by('VAEDecode')[0].inputs.vae[0]].inputs.vae_name === 'texture_fix_vae_for_qwen_image_2.1_bf16.safetensors', 'texture-fix VAE decodes');
  ok(!by('CheckpointLoaderSimple').length && !by('LoraLoader').length && !by('FaceDetailer').length, 'no Illustrious checkpoint, LoRAs or Fix faces');
  ok(/charcreator\/sheet_qwen$/.test(by('SaveImage')[0].inputs.filename_prefix), 'saves RenderDeck/charcreator/sheet_qwen');
  ok(Object.values(g).every(n => Object.values(n.inputs).every(v => !Array.isArray(v) || (g[v[0]] && typeof v[1] === 'number'))), 'links are whole');
  // reference photo, no words
  await page.fill('#desc', ''); await page.setInputFiles('#refFile', {name:'me.png', mimeType:'image/png', buffer:PNG});
  await page.waitForSelector('#refPic img'); ok(/copying your reference photo/.test(await page.textContent('#fixed')), 'photo picked: recipe says it copies it');
  await page.click('#go'); for(let i = 0; i < 80 && prompts.length < 2; i++) await page.waitForTimeout(100);
  ok(prompts.length === 2 && uploads.length === 1 && uploads[0] === R, 'photo alone is enough; uploaded to Render once');
  g = prompts[1].g; const e2 = by('TextEncodeQwenImage21')[0].inputs;
  ok(e2['images.image_1'] && e2.vae && g[e2['images.image_1'][0]].class_type === 'ImageScaleToTotalPixels' && g[e2['images.image_1'][0]].inputs.megapixels === 1 && by('LoadImage')[0].inputs.image === 'cc_ref_x.jpg', 'photo in as image_1 at 1 MP, with the VAE');
  ok(/same person five times\..*The person is the one in the reference picture, with exactly the same face, hair, body and outfit as in that picture\. All five/.test(e2.prompt), 'prompt copies the person from the photo');
  // photo + words; again reuses the upload
  await page.fill('#desc', 'wearing a black leather jacket'); await page.click('#go'); for(let i = 0; i < 80 && prompts.length < 3; i++) await page.waitForTimeout(100);
  ok(uploads.length === 1 && /as in that picture\. Wearing a black leather jacket\. All five/.test(by('TextEncodeQwenImage21')[0] && Object.values(prompts[2].g).find(n => n.class_type === 'TextEncodeQwenImage21').inputs.prompt), 'words add to the photo; photo not sent again');
  await page.click('#refDel'); ok(!(await page.$('#refPic img')), 'photo taken out');
  await page.screenshot({path:'/tmp/x/cc_qwen.png', fullPage:true});
  await page.selectOption('#ckpt', 'BismuthIlMix_v8.safetensors'); ok(await page.$eval('#refBox', b => b.hidden), 'back to Illustrious hides the photo box');
  await browser.close(); console.log(fail ? fail + ' FAILED' : 'all passed'); process.exit(fail ? 1 : 0);
})();
