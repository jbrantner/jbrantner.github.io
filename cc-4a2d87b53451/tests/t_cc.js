// 🧍 Character Creator: stand-in PCs check the sheet job (wrapped prompt, Bismuth default, fixed 16:9 size and steps,
// Finishing pass, Fix faces, Disney Pixar LoRA on by default), LoRA add/remove, Library, PC backup of the Library.
// Run: NODE_PATH=$(npm root -g) node cc-4a2d87b53451/tests/t_cc.js
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const R = 'https://jordo-desktop.tailadee9a.ts.net', M = 'https://jordo-main.tailadee9a.ts.net';
let fail = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if(!c) fail++; };
(async () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const browser = await chromium.launch(); const page = await browser.newPage({viewport:{width:390, height:844}});
  page.on('pageerror', e => { console.log('PAGEERROR', e.message); fail++; });
  const png = Buffer.from(await (async () => { const p = await browser.newPage(); const a = await p.evaluate(async () => { const c = document.createElement('canvas'); c.width = 1344; c.height = 768; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 1344, 768); x.fillStyle = '#c33'; x.fillRect(300, 100, 200, 500); const b = await new Promise(r => c.toBlob(r)); return [...new Uint8Array(await b.arrayBuffer())]; }); await p.close(); return a; })());
  const face = {FaceDetailer:{input:{required:{}}}, UltralyticsDetectorProvider:{input:{required:{model_name:[['bbox/face_yolov8m.pt', 'segm/person_yolov8m-seg.pt']]}}}, SAMLoader:{input:{required:{model_name:[['sam_vit_b_01ec64.pth']]}}}};
  const prompts = [], hist = {}, userdata = {}; let mainOn = true;
  const handler = async r => { const u = new URL(r.request().url()), main = u.origin === M;
    if(main && !mainOn) return r.abort();
    if(u.pathname === '/models/checkpoints') return r.fulfill({contentType:'application/json', body:JSON.stringify(['oneObsession_v24.safetensors', 'BismuthIlMix_v8.safetensors', 'sam3.1_multiplex_fp16.safetensors', 'moss_image_sft.safetensors'])});
    if(u.pathname === '/models/loras') return r.fulfill({contentType:'application/json', body:JSON.stringify(main ? ['disney-pixar-style-illustrious-epoch-10.safetensors', 'pika_h3_flex_ref2va.safetensors']
      : ['Styles/disney-pixar-style-illustrious-epoch-10.safetensors', 'eyes_detail_il.safetensors', 'pika_h3_flex_ref2va.safetensors', 'Realism_Slider_minimax.safetensors'])});
    if(u.pathname.startsWith('/object_info/')){ const c = u.pathname.split('/').pop(); const d = main ? null : face[c]; return r.fulfill({contentType:'application/json', body:JSON.stringify(d ? {[c]:d} : {})}); }
    if(u.pathname === '/prompt'){ const b = JSON.parse(r.request().postData()); prompts.push({pc:u.origin, g:b.prompt}); const pid = 'pid' + prompts.length, g = b.prompt, sv = Object.keys(g).find(k => g[k].class_type === 'SaveImage');
      hist[pid] = {status:{status_str:'success'}, outputs:{[sv]:{images:[{filename:'sheet_000' + prompts.length + '_.png', subfolder:'RenderDeck/charcreator', type:'output'}]}}}; return r.fulfill({contentType:'application/json', body:JSON.stringify({prompt_id:pid})}); }
    if(u.pathname.startsWith('/history/')){ const id = u.pathname.split('/').pop(); return r.fulfill({contentType:'application/json', body:JSON.stringify(hist[id] ? {[id]:hist[id]} : {})}); }
    if(u.pathname === '/queue') return r.fulfill({contentType:'application/json', body:'{"queue_running":[],"queue_pending":[]}'});
    if(u.pathname === '/view') return r.fulfill({contentType:'image/png', body:png, headers:{'Access-Control-Allow-Origin':'*'}});
    if(u.pathname.startsWith('/userdata/')){ const k = u.origin + u.pathname; if(r.request().method() === 'POST'){ userdata[k] = r.request().postData(); return r.fulfill({contentType:'application/json', body:'{}'}); }
      return userdata[k] ? r.fulfill({contentType:'application/json', body:userdata[k]}) : r.fulfill({status:404, body:''}); }
    r.fulfill({status:404, body:''}); };
  await page.route(R + '/**', handler); await page.route(M + '/**', handler);
  await page.route('https://app.test/**', r => r.fulfill({contentType:'text/html', body:html}));
  await page.route(/fonts\.g|icon-|manifest/, r => r.fulfill({status:200, body:''}));
  await page.addInitScript(() => { window.CC_POLL = 60; window.CC_NO_WS = true;
    if(!sessionStorage.getItem('seeded')){ sessionStorage.setItem('seeded', '1'); localStorage.setItem('render-deck-v1', JSON.stringify({servers:[{name:'Main', url:'https://jordo-main.tailadee9a.ts.net'}, {name:'Render', url:'https://jordo-desktop.tailadee9a.ts.net'}], loraWords:{'eyes_detail_il.safetensors':'detailed eyes'}})); } });
  await page.goto('https://app.test/cc-4a2d87b53451/');
  await page.waitForFunction(() => document.querySelectorAll('#pcs span.on, #pcs span.half').length === 2);
  ok(await page.$eval('#pcs', n => n.querySelector('span.on').textContent === 'Render' && n.querySelector('span.half').textContent === 'Main'), 'Render ready with Fix faces, Main on without its face model');
  const ck = await page.$$eval('#ckpt option', l => l.map(o => o.textContent)); ok(ck.join() === 'BismuthIlMix_v8,oneObsession_v24', 'model list: Illustrious only, Bismuth first: ' + ck);
  ok(await page.$eval('#ckpt', s => s.value) === 'BismuthIlMix_v8.safetensors', 'Bismuth picked by default');
  ok(await page.$$eval('#loras .lora', l => l.length === 1 && /disney-pixar-style-illustrious-epoch-10/.test(l[0].textContent) && l[0].querySelector('input[type=text]').value === 'Disney Pixar style' && !l[0].querySelector('.miss')), 'Disney Pixar LoRA on by default with its tag');
  // add a LoRA: video LoRAs are left out, its words come from Render Deck
  await page.click('#addLora'); const picks = await page.$$eval('#loraPick .pick', l => l.map(b => b.textContent)); ok(picks.join() === 'eyes_detail_il', 'LoRA list leaves out video LoRAs and ones already in: ' + picks);
  await page.click('#loraPick .pick'); ok(await page.$$eval('#loras .lora', l => l.length) === 2 && await page.$eval('#loras .lora:nth-child(2) input[type=text]', n => n.value) === 'detailed eyes', 'added LoRA takes its Render Deck activation words');
  // no description = a message, nothing sent
  await page.click('#go'); ok(!await page.$eval('#msg', n => n.hidden) && prompts.length === 0, 'no description: asks for one');
  await page.fill('#desc', 'young woman, long red hair in a braid, green eyes, brown leather jacket');
  ok(/1girl/.test(await page.textContent('#fixed')), 'Auto reads a woman as 1girl');
  ok(await page.$eval('#count [aria-pressed=true]', b => b.dataset.c) === '2', '2 at a time by default');
  await page.click('#count [data-c="1"]'); await page.click('#go');
  await page.waitForFunction(() => document.querySelectorAll('#lib .card img').length === 1, null, {timeout:8000}).then(() => ok(true, 'sheet lands in the Library'), () => ok(false, 'sheet lands in the Library'));
  ok(prompts.length === 1 && prompts[0].pc === R, 'eyes LoRA only on Render: the job goes to Render');
  const g = prompts[0].g, by = c => Object.values(g).filter(n => n.class_type === c);
  ok(by('CheckpointLoaderSimple')[0].inputs.ckpt_name === 'BismuthIlMix_v8.safetensors', 'Bismuth');
  ok(by('LoraLoader').map(n => n.inputs.lora_name).join() === 'Styles/disney-pixar-style-illustrious-epoch-10.safetensors,eyes_detail_il.safetensors', 'LoRAs by the PC\'s own names');
  const [pos, neg] = by('CLIPTextEncode').map(n => n.inputs.text);
  ok(pos.startsWith('masterpiece, best quality, amazing quality, newest, absurdres, highres, general, 1girl, solo, Disney Pixar style, detailed eyes, character sheet, reference sheet, multiple views, turnaround, from front, from side, from behind, full body, standing, straight-on, young woman, long red hair'), 'positive wraps her words: ' + pos);
  ok(pos.endsWith('simple background, white background, flat lighting, same character, consistent outfit'), 'positive ends on the sheet background tags');
  ok(!/multiple views/.test(neg) && /different outfits, dynamic pose, cropped, multiple girls$/.test(neg) && /^worst quality/.test(neg), 'negative: no "multiple views", multiple girls at the end: ' + neg);
  ok(by('EmptyLatentImage')[0].inputs.width === 1344 && by('EmptyLatentImage')[0].inputs.height === 768, '16:9 1344x768');
  const ks = by('KSamplerAdvanced'); ok(ks.length === 2 && ks[0].inputs.steps === 28 && ks[0].inputs.end_at_step === 22 && ks[1].inputs.add_noise === 'disable' && ks[1].inputs.start_at_step === 22 && ks[0].inputs.cfg === 5.5, 'Finishing pass: 28 steps, last 6 with no added noise');
  const fd = by('FaceDetailer')[0]; ok(fd && fd.inputs.denoise === 0.35 && by('UltralyticsDetectorProvider')[0].inputs.model_name === 'bbox/face_yolov8m.pt' && by('SAMLoader').length === 1, 'Fix faces with SAM outline');
  ok(by('SaveImage')[0].inputs.filename_prefix === 'RenderDeck/charcreator/sheet' && g[by('SaveImage')[0].inputs.images[0]].class_type === 'FaceDetailer', 'saves after Fix faces into RenderDeck/charcreator');
  ok(await page.$eval('#view img', n => /^blob:/.test(n.src)), 'viewport shows the finished sheet');
  await page.click('#view img'); ok(!await page.$eval('#full', n => n.hidden) && /^blob:/.test(await page.$eval('#fullImg', n => n.src)), 'tapping the viewport opens full screen');
  await page.click('#fullClose'); ok(await page.$eval('#full', n => n.hidden), 'full screen closes');
  if(process.env.SHOT) await page.screenshot({path:path.join(__dirname, 'shot.png'), fullPage:true});
  // take the eyes LoRA out: 2 sheets now spread over both PCs; Main has no face model so its job skips Fix faces
  await page.click('#loras .lora:nth-child(2) [data-l="del"]'); ok(await page.$$eval('#loras .lora', l => l.length) === 1, 'LoRA taken out');
  await page.fill('#desc', 'tall man, short black hair, grey suit');
  await page.selectOption('#ckpt', 'oneObsession_v24.safetensors');
  await page.click('#count [data-c="2"]'); await page.click('#go');
  await page.waitForFunction(() => document.querySelectorAll('#lib .card img').length === 3, null, {timeout:8000}).then(() => ok(true, '2 more sheets made (2× default)'), () => ok(false, '2 more sheets made'));
  ok(prompts.length === 3 && new Set(prompts.slice(1).map(p => p.pc)).size === 2, 'spread over both PCs');
  const pm = prompts.slice(1).find(p => p.pc === M).g, pr = prompts.slice(1).find(p => p.pc === R).g, b2 = (g, c) => Object.values(g).filter(n => n.class_type === c);
  ok(!b2(pm, 'FaceDetailer').length && b2(pr, 'FaceDetailer').length === 1, 'Main (no face model) skips Fix faces, Render keeps it');
  const p2 = b2(pr, 'CLIPTextEncode').map(n => n.inputs.text); ok(/general, 1boy, solo, Disney Pixar style, character sheet/.test(p2[0]) && /multiple boys$/.test(p2[1]), 'a man reads as 1boy, negative says multiple boys');
  ok(b2(pr, 'CheckpointLoaderSimple')[0].inputs.ckpt_name === 'oneObsession_v24.safetensors', 'picked model used');
  // the Library is backed up to the PCs
  await page.waitForTimeout(900); const ud = JSON.parse(userdata[R + '/userdata/charcreator_library.json'] || '{}');
  ok((ud.items || []).length === 3 && ud.items.every(x => x.file && x.desc), 'Library copied to the PCs');
  // Use this description + delete
  await page.click('#lib .card:nth-child(3)'); await page.click('[data-v="words"]'); ok(/red hair/.test(await page.inputValue('#desc')), 'Use this description puts her words back');
  await page.click('[data-v="del"]'); ok(await page.$$eval('#lib .card', l => l.length) === 2, 'deleted from the Library');
  // a fresh phone gets the Library back from the PCs; the model starts on Bismuth again
  await page.evaluate(() => { localStorage.removeItem('charcreator'); indexedDB.deleteDatabase('charcreator'); });
  await page.waitForTimeout(900); await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('#lib .card img').length === 2, null, {timeout:8000}).then(() => ok(true, 'Library comes back from the PCs (minus the deleted one)'), () => ok(false, 'Library comes back from the PCs'));
  ok(await page.$eval('#ckpt', s => s.value) === 'BismuthIlMix_v8.safetensors', 'model is Bismuth again after a reload');
  // PCs off: a clear message
  mainOn = false; await page.route(R + '/**', r => r.abort()); await page.evaluate(() => { localStorage.setItem('charcreator', JSON.stringify({desc:'girl'})); });
  await page.reload(); await page.waitForTimeout(400); await page.click('#go'); await page.waitForFunction(() => !document.querySelector('#msg').hidden);
  ok(/can't be reached/.test(await page.textContent('#msg')), 'PCs off: says so');
  await page.setViewportSize({width:390, height:844});
  await browser.close();
  console.log(fail ? fail + ' FAILED' : 'all passed'); process.exit(fail ? 1 : 0);
})();
