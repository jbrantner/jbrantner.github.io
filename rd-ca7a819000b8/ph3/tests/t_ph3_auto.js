// ✨ P-H3 Auto PC (Jordan 2026-12-05: "Main is free it should be switching"): pictures go to the PC with the shortest ComfyUI line,
// and a picture still waiting in one PC's line moves to a PC whose line is empty.
// Run: NODE_PATH=$(npm root -g) node ph3/tests/t_ph3_auto.js
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEklEQVR4nGP4z8DAwMDAxMDAAAAoBAMBtNNuJgAAAABJRU5ErkJggg==', 'base64');
let fail = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if(!c) fail++; };
(async () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'), pe = fs.readFileSync(path.join(__dirname, '..', 'h3i-prompts.js'), 'utf8');
  const browser = await chromium.launch(); const page = await browser.newPage({viewport:{width:390, height:844}});
  page.on('pageerror', e => { console.log('PAGEERROR', e.message); fail++; });
  const info = () => ({PH3ImageConditioning:{input:{}}, TextGenerateV2:{input:{}}, MiniMaxH3SigmaShift:{input:{}}, ManualSigmas:{input:{}}, StringConcatenate:{input:{}}, JsonExtractString:{input:{}},
    UNETLoader:{input:{required:{unet_name:[['minimax_h3_fl2va_pruned_int8_convrot.safetensors']]}}},
    LoraLoaderModelOnly:{input:{required:{lora_name:[['p-h3-image_lora_bf16.safetensors', 'AFKJ Final.safetensors']]}}},
    CLIPLoader:{input:{required:{clip_name:[['p-h3-image_text_encoder_int8_convrot.safetensors', 'p-h3-image_prompt_upsampler_w4a8.safetensors']]}}},
    VAELoader:{input:{required:{vae_name:[['p-h3-image_vae_int8_convrot.safetensors']]}}}});
  // each PC: a ComfyUI line; 'other' = someone else's job (Reel…) running there; our jobs finish only when hold is off
  const PC = {desktop:{run:[], pend:[], hold:false}, main:{run:[], pend:[], hold:false}}, hist = {}, sent = [], dels = [];
  let n = 0;
  const pcOf = host => /desktop/.test(host) ? 'desktop' : 'main';
  const handler = async r => { const u = new URL(r.request().url()), q = PC[pcOf(u.host)];
    if(u.pathname==='/object_info') return r.fulfill({contentType:'application/json', body:JSON.stringify(info())});
    if(u.pathname==='/prompt'){ const b = JSON.parse(r.request().postData()), g = b.prompt, pid = 'pid' + (++n); sent.push({pc:pcOf(u.host), pid, g});
      const sv = Object.keys(g).find(k => g[k].class_type==='SaveImage'); hist[pid] = {sv, pc:pcOf(u.host)};
      if(q.run.length) q.pend.push(pid); else q.run.push(pid);
      return r.fulfill({contentType:'application/json', body:JSON.stringify({prompt_id:pid})}); }
    if(u.pathname.startsWith('/history/')){ const id = u.pathname.split('/').pop(), h = hist[id];
      if(!h || h.del || PC[h.pc].run[0]!==id || PC[h.pc].hold) return r.fulfill({contentType:'application/json', body:'{}'});
      PC[h.pc].run.shift(); if(PC[h.pc].pend.length) PC[h.pc].run.push(PC[h.pc].pend.shift());
      return r.fulfill({contentType:'application/json', body:JSON.stringify({[id]:{status:{status_str:'success', completed:true}, outputs:{[h.sv]:{images:[{filename:id + '.png', subfolder:'RenderDeck/ph3', type:'output'}]}}}})}); }
    if(u.pathname==='/queue' && r.request().method()==='POST'){ const b = JSON.parse(r.request().postData()); for(const id of b.delete || []){ dels.push(pcOf(u.host) + ':' + id); q.pend = q.pend.filter(x => x!==id); if(hist[id]) hist[id].del = true; }
      return r.fulfill({contentType:'application/json', body:'{}'}); }
    if(u.pathname==='/queue') return r.fulfill({contentType:'application/json', body:JSON.stringify({queue_running:q.run.map(x => [0, x]), queue_pending:q.pend.map(x => [0, x])})});
    if(u.pathname==='/view') return r.fulfill({contentType:'image/png', body:PNG});
    r.fulfill({status:404, body:''}); };
  await page.route('https://app.test/**', r => /h3i-prompts\.js$/.test(r.request().url()) ? r.fulfill({contentType:'text/javascript', body:pe}) : /qwi-prompts\.js$/.test(r.request().url()) ? r.fulfill({contentType:'text/javascript', body:require('fs').readFileSync(require('path').join(__dirname, '..', 'qwi-prompts.js'), 'utf8')}) : r.fulfill({contentType:'text/html', body:html}));
  await page.route(/fonts\.googleapis|rdh3-fresh|icon-tape/, r => r.fulfill({status:200, body:''}));
  await page.route('https://jordo-desktop.tailadee9a.ts.net/**', handler); await page.route('https://jordo-main.tailadee9a.ts.net/**', handler);
  await page.addInitScript(() => { window.PH3_POLL = 50; window.PH3_MOVE = 300; });
  await page.goto('https://app.test/rd-ca7a819000b8/ph3/');
  await page.click('[data-mode=make]'); await page.waitForTimeout(300);
  await page.fill('#prompt', 'a woman smiling'); await page.click('#auto'); await page.waitForTimeout(100);
  const libN = () => page.$$eval('.lib button', b => b.length).catch(() => 0);
  // 1) Render busy with someone else's job, Main empty: Auto sends 1 picture to Main
  PC.desktop.run = ['other1']; PC.desktop.hold = true;
  await page.click('[data-count="1"]'); await page.click('#make');
  for(let i = 0; i < 60 && !sent.length; i++) await page.waitForTimeout(100);
  ok(sent.length===1 && sent[0].pc==='main', 'Render busy, Main free: Auto sends the picture to Main (' + sent.map(x => x.pc) + ')');
  await page.waitForFunction(() => !document.querySelector('#make[disabled]') && /Done/.test(document.querySelector('#msg').textContent), null, {timeout:8000}).catch(() => {});
  ok(/Done/.test(await page.textContent('#msg')), 'it lands');
  // 2) both empty: 1 picture to Render (Render first on a tie); 4 pictures split 2 + 2
  PC.desktop.run = []; PC.desktop.hold = false; sent.length = 0;
  await page.click('#make'); await page.waitForFunction(() => /Done/.test(document.querySelector('#msg').textContent), null, {timeout:8000}).catch(() => {}); await page.waitForTimeout(200);
  ok(sent.length===1 && sent[0].pc==='desktop', 'both free: Render first (' + sent.map(x => x.pc) + ')');
  sent.length = 0; PC.desktop.hold = PC.main.hold = true; await page.click('[data-count="4"]'); await page.click('#make');
  for(let i = 0; i < 60 && sent.length < 4; i++) await page.waitForTimeout(100);
  ok(sent.filter(x => x.pc==='desktop').length===2 && sent.filter(x => x.pc==='main').length===2, '4 pictures split 2 + 2 (' + sent.map(x => x.pc) + ')');
  PC.desktop.hold = PC.main.hold = false;
  await page.waitForFunction(() => /Done/.test(document.querySelector('#msg').textContent), null, {timeout:10000}).catch(() => {});
  ok(/Done/.test(await page.textContent('#msg')), 'all 4 land');
  // 3) the screenshot case: picture waiting behind something on Render while Main is busy; Main frees up → the picture moves to Main
  sent.length = 0; dels.length = 0; PC.desktop.run = ['other2']; PC.desktop.hold = true; PC.main.run = ['other3']; PC.main.hold = true;
  await page.click('[data-count="1"]'); await page.click('#make');
  for(let i = 0; i < 60 && !sent.length; i++) await page.waitForTimeout(100);
  ok(sent.length===1 && sent[0].pc==='desktop', 'both busy (1 each): Render first');
  await page.waitForFunction(() => /waiting its turn/.test(document.querySelector('#msg').textContent), null, {timeout:5000}).catch(() => {});
  ok(/Render: 1 left, waiting its turn/.test(await page.textContent('#msg')), 'shows "Render: 1 left, waiting its turn"');
  await page.waitForTimeout(1200); ok(sent.length===1, 'no move while Main is busy too');
  PC.main.run = []; PC.main.hold = false; // Main free
  for(let i = 0; i < 60 && sent.length < 2; i++) await page.waitForTimeout(100);
  ok(dels.length===1 && /^desktop:/.test(dels[0]) && sent.length===2 && sent[1].pc==='main', 'Main frees up: taken out of Render\'s line, sent to Main (' + dels + ' / ' + sent.map(x => x.pc) + ')');
  ok(JSON.stringify(sent[0].g)===JSON.stringify(sent[1].g), 'same picture (same graph, seed, LoRA) on Main');
  await page.waitForFunction(() => /Done/.test(document.querySelector('#msg').textContent), null, {timeout:8000}).catch(() => {});
  ok(/Done/.test(await page.textContent('#msg')), 'the moved picture lands, no "doesn\'t know this job" error');
  const res = await page.textContent('#app'); ok(/on Main/.test(res), 'result says Main');
  // 4) a picked PC chip pins it: Render chip, Render busy, Main free → stays on Render
  sent.length = 0; dels.length = 0; PC.desktop.run = ['other4']; PC.desktop.hold = true;
  await page.click('[data-pc="https://jordo-desktop.tailadee9a.ts.net"]'); await page.click('#make');
  for(let i = 0; i < 60 && !sent.length; i++) await page.waitForTimeout(100); await page.waitForTimeout(1500);
  ok(sent.length===1 && sent[0].pc==='desktop' && !dels.length, 'Render chip: stays on Render even with Main free');
  PC.desktop.run = []; PC.desktop.hold = false; await page.waitForTimeout(800);
  await browser.close(); console.log(fail ? fail + ' FAILED' : 'all passed'); process.exit(fail ? 1 : 0);
})();
