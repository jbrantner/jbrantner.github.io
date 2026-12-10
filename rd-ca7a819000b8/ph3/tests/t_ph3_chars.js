// 👤 Load a character on the ✨ P-H3 page (Jordan 2026-12-10: "load a character and then select on and off which pictures actually get used").
// Run: NODE_PATH=$(npm root -g) node ph3/tests/t_ph3_chars.js
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEklEQVR4nGP4z8DAwMDAxMDAAAAoBAMBtNNuJgAAAABJRU5ErkJggg==', 'base64');
let fail = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if(!c) fail++; };
(async () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'), pe = fs.readFileSync(path.join(__dirname, '..', 'h3i-prompts.js'), 'utf8'), qpe = fs.readFileSync(path.join(__dirname, '..', 'qwi-prompts.js'), 'utf8');
  const browser = await chromium.launch(); const page = await browser.newPage({viewport:{width:390, height:844}});
  page.on('pageerror', e => { console.log('PAGEERROR', e.message); fail++; });
  let prompts = [], uploads = [], hist = {};
  const info = () => ({PH3ImageConditioning:{input:{}}, TextGenerateV2:{input:{}}, MiniMaxH3SigmaShift:{input:{}}, ManualSigmas:{input:{}}, ImageScaleToTotalPixels:{input:{}}, StringConcatenate:{input:{}},
      TextEncodeQwenImage21:{input:{}}, QwenImage21Cache:{input:{}}, CFGGuider:{input:{}}, EmptyLatentImage:{input:{}}, BatchImagesNode:{input:{}}, PrimitiveStringMultiline:{input:{}},
      UNETLoader:{input:{required:{unet_name:[['minimax_h3_fl2va_pruned_int8_convrot.safetensors', 'qwen_image_2.1_turbo_int8_convrot.safetensors']]}}},
      LoraLoaderModelOnly:{input:{required:{lora_name:[['p-h3-image_lora_bf16.safetensors']]}}},
      CLIPLoader:{input:{required:{clip_name:[['p-h3-image_text_encoder_int8_convrot.safetensors', 'p-h3-image_prompt_upsampler_w4a8.safetensors', 'qwen3vl_8b_int8_convrot.safetensors', 'qwen3.5_9b_qwen_image_2.1_pe_t2i.int8_convrot.safetensors', 'qwen3.5_9b_qwen_image_2.1_pe_i2i.int8_convrot.safetensors']]}}},
      VAELoader:{input:{required:{vae_name:[['p-h3-image_vae_int8_convrot.safetensors', 'qwen_image_2.1_vae_bf16.safetensors']]}}}});
  // Character Creator's sheet saved to the PCs (12 pictures), and a Reel character on the phone (2 pictures); 'mz12' is only on Main's input, not Render's
  const pcChars = {lib:[{id:'Lcc1', kind:'char', name:'Aria', pics:Array.from({length:12}, (_, i) => 'mz' + (i + 1))}, {id:'Lgone', kind:'char', name:'Deleted one', pics:['mg1']}, {id:'Lpl', kind:'place', name:'Beach', pics:['mp1']}],
    media:{mz1:{name:'mz1.png'}}, up:{}, gone:['Lgone']};
  await page.route('https://app.test/**', r => /h3i-prompts\.js$/.test(r.request().url()) ? r.fulfill({contentType:'text/javascript', body:pe}) : /qwi-prompts\.js$/.test(r.request().url()) ? r.fulfill({contentType:'text/javascript', body:qpe}) : r.fulfill({contentType:'text/html', body:html}));
  await page.route(/fonts\.googleapis|rdh3-fresh|icon-tape/, r => r.fulfill({status:200, body:''}));
  const handler = async r => { const u = new URL(r.request().url());
    if(u.pathname==='/object_info') return r.fulfill({contentType:'application/json', body:JSON.stringify(info())});
    if(u.pathname==='/userdata/h3reel_chars.json') return /desktop/.test(u.host) ? r.fulfill({contentType:'application/json', body:JSON.stringify(pcChars)}) : r.fulfill({status:404, body:''});
    if(u.pathname==='/upload/image'){ const body = r.request().postData() || ''; const sub = (body.match(/name="subfolder"\r\n\r\n([^\r]*)/) || [])[1] || '', nm = (body.match(/filename="([^"]+)"/) || [])[1];
      uploads.push({host:u.host, sub, nm}); return r.fulfill({contentType:'application/json', body:JSON.stringify({name:nm, subfolder:sub})}); }
    if(u.pathname==='/prompt'){ const b = JSON.parse(r.request().postData()); prompts.push(b.prompt); const pid = 'pid' + prompts.length;
      const g = b.prompt, sv = Object.keys(g).find(k => g[k].class_type==='SaveImage');
      hist[pid] = {status:{status_str:'success', completed:true}, outputs:{[sv]:{images:[{filename:'x_' + prompts.length + '.png', subfolder:'RenderDeck/ph3', type:'output'}]}}};
      return r.fulfill({contentType:'application/json', body:JSON.stringify({prompt_id:pid})}); }
    if(u.pathname.startsWith('/history/')){ const id = u.pathname.split('/').pop(); return r.fulfill({contentType:'application/json', body:JSON.stringify({[id]:hist[id]})}); }
    if(u.pathname==='/queue') return r.fulfill({contentType:'application/json', body:'{"queue_running":[],"queue_pending":[]}'});
    if(u.pathname==='/view'){ if(u.searchParams.get('type')==='input' && (/main/.test(u.host)!==(u.searchParams.get('filename')==='h3deck_mz12.png'))) return r.fulfill({status:404, body:''});
      return r.fulfill({contentType:'image/png', body:PNG}); }
    r.fulfill({status:404, body:''}); };
  await page.route('https://jordo-desktop.tailadee9a.ts.net/**', handler); await page.route('https://jordo-main.tailadee9a.ts.net/**', handler);
  await page.addInitScript(() => { window.PH3_POLL = 50; if(!localStorage.getItem('h3reel_engine')) localStorage.setItem('h3reel_engine', JSON.stringify({lib:[{id:'Lr1', name:'Goth woman', pics:['mr1', 'mr2']}], media:{}, up:{}})); });
  await page.goto('https://app.test/rd-ca7a819000b8/ph3/');
  await page.click('[data-pc="https://jordo-desktop.tailadee9a.ts.net"]');
  // Picture 1 of her own, then load Aria (12 pictures): P-H3 takes 9, so 8 more go on and 4 start off
  await page.setInputFiles('#file', {name:'me.png', mimeType:'image/png', buffer:PNG}); await page.waitForFunction(() => document.querySelectorAll('.pic img').length===1);
  await page.click('#chbtn'); await page.waitForSelector('[data-char]');
  const names = await page.$$eval('[data-char]', l => l.map(b => b.textContent));
  ok(names.length===2 && /^Aria/.test(names[0]) && /12 pictures/.test(names[0]) && /^Goth woman/.test(names[1]), 'lists the PC\'s and the phone\'s characters, not deleted ones or places (' + names.join(' | ') + ')');
  await page.click('[data-char="Lcc1"]'); await page.waitForFunction(() => document.querySelectorAll('.pic[data-tog]').length===13, null, {timeout:8000});
  const offs = await page.$$eval('.pic.off', l => l.length), t = await page.textContent('#app');
  ok(offs===4 && /9 of 9 on/.test(t), '8 of Aria\'s pictures on, 4 off (9 of 9)');
  ok(/Loaded Aria: Pictures 2–9/.test(await page.textContent('#msg')) && /4 started off/.test(await page.textContent('#msg')), 'says which picture numbers she got');
  ok((await page.$$eval('.pic i', l => l.map(e => e.textContent))).filter(x => x==='Aria').length===12, 'tiles carry the character\'s name');
  // turning on a 10th says no; switching one off then on works
  await page.click('.pic.off'); ok((await page.$$eval('.pic.off', l => l.length))===4 && /takes 9 pictures/.test(await page.textContent('#msg')), 'a 10th picture is refused');
  await page.click('.pic[data-tog="2"]'); ok((await page.$eval('.pic[data-tog="2"]', e => e.classList.contains('off'))), 'tap switches a picture off');
  await page.click('.pic[data-tog="12"]'); ok(!(await page.$eval('.pic[data-tog="12"]', e => e.classList.contains('off'))) && /9 of 9 on/.test(await page.textContent('#app')), 'and another on');
  ok(await page.$eval('.pic[data-tog="12"] b', e => e.textContent)==='9', 'numbers count only pictures that are on');
  // make it: 9 pictures; Aria's go as Reel's own input/h3deck files, the one missing there is sent into h3deck
  await page.fill('#prompt', 'Put the woman from Picture 2 into Picture 1'); await page.click('#make');
  await page.waitForFunction(() => document.querySelectorAll('.lib button').length >= 1, null, {timeout:8000});
  let g = prompts[0], by = c => Object.values(g).filter(n => n.class_type===c);
  const files = by('LoadImage').map(n => n.inputs.image);
  ok(files.length===9 && files[0]==='me.png' || files.length===9 && /^ph3_/.test(files[0]), 'P-H3 gets 9 pictures, Picture 1 hers (' + files[0] + ')');
  ok(!files.includes('h3deck/h3deck_mz2.png') && files.includes('h3deck/h3deck_mz1.png') && files.includes('h3deck/h3deck_mz12.png') && files.includes('h3deck/h3deck_mz3.png'), 'off pictures left out; character pictures used from input/h3deck');
  ok(uploads.filter(u => u.sub==='h3deck').map(u => u.nm).join()==='h3deck_mz12.png', 'only the picture missing on the PC was sent (into h3deck)');
  const cond = by('PH3ImageConditioning')[0].inputs; ok(cond['images.image_9'] && !cond['images.image_10'], 'images 1–9 in the conditioning');
  // 📷 Qwen 2.1 new picture: takes 10
  await page.click('[data-model=qwi]'); await page.click('[data-mode=make]'); await page.waitForTimeout(100);
  await page.click('.pic[data-tog="2"]'); ok(/10 of 10 on/.test(await page.textContent('#app')), 'Qwen 2.1 lets a 10th on');
  await page.click('#chbtn'); await page.waitForSelector('[data-char="Lr1"]'); await page.click('[data-char="Lr1"]'); await page.waitForFunction(() => document.querySelectorAll('.pic[data-tog]').length===15, null, {timeout:8000});
  ok((await page.$$eval('.pic.off', l => l.length))===5, 'Goth woman loaded switched off (no room)');
  ok(await page.$eval('[data-tog="13"]', e => e.getAttribute('aria-label')).then(x => /Goth woman/.test(x)), 'her tiles say Goth woman');
  const n0 = prompts.length; await page.fill('#prompt', 'the woman in Picture 2 on a beach'); await page.click('#make');
  for(let i = 0; i < 80 && prompts.length===n0; i++) await page.waitForTimeout(100); await page.waitForTimeout(300);
  g = prompts[n0]; const enc = by('TextEncodeQwenImage21')[0].inputs; ok(enc['images.image_10'] && !enc['images.image_11'], 'Qwen gets 10 pictures');
  // ✏ Edit this on that new picture: the result goes in as Picture 1, none of Aria's pictures are dropped (one switched off for room)
  const before = await page.$$eval('.pic[data-tog]', l => l.length); await page.click('#useit'); await page.waitForTimeout(200);
  ok((await page.$$eval('.pic[data-tog]', l => l.length))===before + 1 && (await page.$$eval('.pic i', l => l.filter(e => e.textContent==='Aria').length))===12, 'Edit this keeps every character picture');
  ok(/10 of 10 on/.test(await page.textContent('#app')) && /1 reference was switched off/.test(await page.textContent('#msg')), 'cap kept: one reference switched off');
  // back to P-H3 edit with 10 on: refused, not sent
  await page.click('[data-model=ph3]'); await page.click('[data-mode=edit]'); await page.fill('#prompt', 'make it night'); const n1 = prompts.length; await page.click('#make'); await page.waitForTimeout(500);
  ok(prompts.length===n1 && /takes 9 pictures; 10 are on/.test(await page.textContent('#msg')), 'too many on for P-H3: asks to switch some off');
  // the list survives a reload; numbering kept
  await page.reload(); await page.waitForTimeout(400);
  ok((await page.$$eval('.pic[data-tog]', l => l.length))===16 && (await page.$$eval('.pic.off', l => l.length))===6, 'pictures and on/off kept after a reload');
  await page.screenshot({path:'/tmp/x/chars.png', fullPage:true});
  await browser.close(); console.log(fail ? fail + ' FAILED' : 'all passed'); process.exit(fail ? 1 : 0);
})();
