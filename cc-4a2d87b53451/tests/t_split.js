// ✂ Character Creator Split into parts: stand-in PCs send back BiRefNet + SAM 3 masks; the phone cuts figures, faces and loose
// parts, keep/discard, then ⬆ Save as a character writes Reel's h3reel_chars.json on every PC (merged, pictures in input/h3deck).
// Run: NODE_PATH=$(npm root -g) node cc-4a2d87b53451/tests/t_split.js
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const R = 'https://jordo-desktop.tailadee9a.ts.net', M = 'https://jordo-main.tailadee9a.ts.net';
let fail = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if(!c) fail++; };
(async () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const browser = await chromium.launch(); const page = await browser.newPage({viewport:{width:390, height:844}});
  page.on('pageerror', e => { console.log('PAGEERROR', e.message); fail++; });
  // the sheet: two figures, a prop on the side; masks to match (white = found)
  const A = [200, 100, 200, 600], B = [700, 100, 200, 600], C = [1100, 300, 100, 100], F = [260, 120, 80, 80];
  const draw = async (bg, rects, fill) => Buffer.from(await (async () => { const p = await browser.newPage(); const a = await p.evaluate(async ([bg, rects, fill]) => { const c = document.createElement('canvas'); c.width = 1344; c.height = 768; const x = c.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, 1344, 768); x.fillStyle = fill; rects.forEach(r => x.fillRect(...r)); const b = await new Promise(r => c.toBlob(r)); return [...new Uint8Array(await b.arrayBuffer())]; }, [bg, rects, fill]); await p.close(); return a; })());
  const PNG = {sheet:await draw('#fff', [A, B, C], '#c33'), fg:await draw('#000', [A, B, C], '#fff'), p1:await draw('#000', [A], '#fff'), p2:await draw('#000', [B], '#fff'), f1:await draw('#000', [F], '#fff')};
  const kit = {SAM3_Detect:{input:{required:{model:['MODEL'], image:['IMAGE'], conditioning:['CONDITIONING'], threshold:['FLOAT', {default:0.5}], refine_iterations:['INT', {default:2}], individual_masks:['BOOLEAN', {default:false}], max_objects:['INT', {default:10}]}}},
    LoadBackgroundRemovalModel:{input:{required:{bg_removal_name:[['birefnet.safetensors']]}}}, RemoveBackground:{input:{}}, MaskToImage:{input:{}}, PreviewImage:{input:{}}, LoadImage:{input:{}}, CLIPTextEncode:{input:{}}};
  const prompts = [], hist = {}, userdata = {}, uploads = [];
  userdata[R + '/userdata/h3reel_chars.json'] = JSON.stringify({v:1, lib:[{id:'Lold', kind:'char', name:'Goth woman', pics:['mold'], reel:true, mt:5}], gone:['Lgone'], media:{mold:{id:'mold', kind:'img'}}, up:{['mold|' + R]:'h3deck/h3deck_mold.png'}});
  const handler = async r => { const u = new URL(r.request().url());
    if(u.pathname === '/models/checkpoints') return r.fulfill({contentType:'application/json', body:JSON.stringify(['BismuthIlMix_v8.safetensors', 'sam3.1_multiplex_fp16.safetensors'])});
    if(u.pathname === '/models/loras') return r.fulfill({contentType:'application/json', body:'[]'});
    if(u.pathname.startsWith('/object_info/')){ const c = u.pathname.split('/').pop(), d = kit[c]; return r.fulfill({contentType:'application/json', body:JSON.stringify(d ? {[c]:d} : {})}); }
    if(u.pathname === '/upload/image'){ const b = r.request().postData() || ''; const sub = (b.match(/name="subfolder"\r\n\r\n([^\r]*)/) || [])[1] || '', nm = (b.match(/filename="([^"]+)"/) || [])[1]; uploads.push({pc:u.origin, sub, nm}); return r.fulfill({contentType:'application/json', body:JSON.stringify({name:nm, subfolder:sub, type:'input'})}); }
    if(u.pathname === '/prompt'){ const b = JSON.parse(r.request().postData()); prompts.push({pc:u.origin, g:b.prompt}); const pid = 'pid' + prompts.length, g = b.prompt, pv = Object.keys(g).filter(k => g[k].class_type === 'PreviewImage');
      hist[pid] = {status:{status_str:'success', completed:true}, outputs:{[pv[0]]:{images:[{filename:'fg.png', subfolder:'', type:'temp'}]}, [pv[1]]:{images:[{filename:'p1.png', type:'temp'}, {filename:'p2.png', type:'temp'}]}, [pv[2]]:{images:[{filename:'f1.png', type:'temp'}]}}};
      return r.fulfill({contentType:'application/json', body:JSON.stringify({prompt_id:pid})}); }
    if(u.pathname.startsWith('/history/')){ const id = u.pathname.split('/').pop(); return r.fulfill({contentType:'application/json', body:JSON.stringify(hist[id] ? {[id]:hist[id]} : {})}); }
    if(u.pathname === '/view'){ const f = u.searchParams.get('filename').replace('.png', ''); return r.fulfill({contentType:'image/png', body:PNG[f] || PNG.sheet, headers:{'Access-Control-Allow-Origin':'*'}}); }
    if(u.pathname.startsWith('/userdata/')){ const k = u.origin + u.pathname; if(r.request().method() === 'POST'){ userdata[k] = r.request().postData(); return r.fulfill({contentType:'application/json', body:'{}'}); }
      return userdata[k] ? r.fulfill({contentType:'application/json', body:userdata[k]}) : r.fulfill({status:404, body:''}); }
    r.fulfill({status:404, body:''}); };
  await page.route(R + '/**', handler); await page.route(M + '/**', handler);
  await page.route('https://app.test/**', r => r.fulfill({contentType:'text/html', body:html}));
  await page.route(/fonts\.g|icon-|manifest/, r => r.fulfill({status:200, body:''}));
  await page.addInitScript(() => { window.CC_POLL = 60; window.CC_NO_WS = true;
    if(!sessionStorage.getItem('seeded')){ sessionStorage.setItem('seeded', '1');
      localStorage.setItem('charcreator', JSON.stringify({sel:'c1', items:[{id:'c1', state:'done', pc:'https://jordo-desktop.tailadee9a.ts.net', file:'sheet.png', sub:'RenderDeck/charcreator', desc:'1girl, young woman, long red hair', subj:'auto', ckpt:'BismuthIlMix_v8.safetensors', loras:[], seed:1, t:Date.now()}]})); } });
  await page.goto('https://app.test/cc-4a2d87b53451/');
  await page.waitForSelector('[data-v="split"]'); await page.waitForFunction(() => document.querySelectorAll('#pcs span').length === 2 && [...document.querySelectorAll('#pcs span')].every(s => s.className));
  await page.click('[data-v="split"]');
  await page.waitForFunction(() => document.querySelectorAll('#split .part img[src^="blob:"]').length >= 1, null, {timeout:15000}).catch(() => {});
  const labels = await page.$$eval('#split .part b', l => l.map(b => b.textContent)); ok(labels.join() === 'Figure 1,Figure 2,Face 1,Part 1', 'figures, face, and the loose prop as parts: ' + labels);
  const g = prompts[0].g, by = c => Object.values(g).filter(n => n.class_type === c);
  ok(prompts[0].pc === R && by('LoadImage')[0].inputs.image.startsWith('charcreator/sheet_c1'), 'sheet sent to the PC that made it');
  ok(by('SAM3_Detect').map(n => g[n.inputs.conditioning[0]].inputs.text).join() === 'person:8,face:8' && by('SAM3_Detect').every(n => n.inputs.individual_masks === true && n.inputs.max_objects === 10), 'SAM 3 finds each person and each face (missing inputs filled)');
  ok(by('LoadBackgroundRemovalModel')[0].inputs.bg_removal_name === 'birefnet.safetensors' && by('CheckpointLoaderSimple')[0].inputs.ckpt_name === 'sam3.1_multiplex_fp16.safetensors', 'BiRefNet + SAM 3.1');
  const sizes = await page.evaluate(async () => { const X = JSON.parse(localStorage.getItem('charcreator')).items[0].split; return X.parts.map(P => P.w + 'x' + P.h); });
  ok(/^2\d\dx6\d\d,2\d\dx6\d\d,\d+x\d+,10\dx10\d$/.test(sizes.join()), 'parts cropped to their own size: ' + sizes);
  const alpha = await page.evaluate(async () => { const img = document.querySelector('#split .part img'); const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const x = c.getContext('2d'); x.drawImage(img, 0, 0); return [x.getImageData(0, 0, 1, 1).data[3], x.getImageData(c.width >> 1, c.height >> 1, 1, 1).data[3]]; });
  ok(alpha[0] === 0 && alpha[1] === 255, 'see-through round the figure, solid on it');
  ok(/Figure/.test(await page.textContent('#split')) && await page.inputValue('#chDesc') === 'young woman, long red hair', 'description filled from the sheet');
  if(process.env.SHOT) await page.screenshot({path:path.join(__dirname, 'shot.png'), fullPage:true});
  // discard the prop, save without a name = asks, then with a name
  await page.click('#split .part:nth-child(4)'); ok(await page.$eval('#split .part:nth-child(4)', n => n.classList.contains('off')) && /3 of 4 kept/.test(await page.textContent('#split')), 'tap discards a part');
  await page.click('[data-sp="lib"]'); ok(!Object.keys(userdata).some(k => k.startsWith(M)), 'no name: nothing saved');
  await page.fill('#chName', 'Rosie'); await page.click('[data-sp="lib"]');
  await page.waitForFunction(() => /Saved to your character Library/.test(document.querySelector('#split').textContent), null, {timeout:8000}).then(() => ok(true, 'says it is saved'), () => ok(false, 'says it is saved'));
  for(const pc of [R, M]){ const j = JSON.parse(userdata[pc + '/userdata/h3reel_chars.json'] || '{}'), L = (j.lib || []).find(x => x.name === 'Rosie');
    ok(L && L.reel && L.kind === 'char' && L.pics.length === 3 && L.desc === 'young woman, long red hair' && L.pics.every(id => j.media[id] && j.media[id].thumb && j.up[id + '|' + pc] === 'h3deck/h3deck_' + id + '.png'), (pc === R ? 'Render' : 'Main') + ': Rosie in Reel\'s Library with 3 pictures in input/h3deck');
    if(pc === R) ok(j.lib.some(x => x.id === 'Lold') && j.gone.includes('Lgone') && j.up['mold|' + R], 'Render: her other characters kept'); }
  ok(uploads.filter(u => u.sub === 'h3deck').length === 6, 'pictures uploaded to both PCs');
  // Reel overwrote the file before reading her in: she comes back
  const j0 = JSON.parse(userdata[R + '/userdata/h3reel_chars.json']); j0.lib = j0.lib.filter(x => x.name !== 'Rosie'); userdata[R + '/userdata/h3reel_chars.json'] = JSON.stringify(j0);
  await page.evaluate(() => keepChars()); ok(JSON.parse(userdata[R + '/userdata/h3reel_chars.json']).lib.some(x => x.name === 'Rosie'), 'put back if Reel wrote over her');
  // saving again updates the same character
  await page.click('#split .part:nth-child(4)'); await page.click('[data-sp="lib"]'); await page.waitForTimeout(500);
  const j2 = JSON.parse(userdata[M + '/userdata/h3reel_chars.json']); ok(j2.lib.filter(x => x.name === 'Rosie').length === 1 && j2.lib.find(x => x.name === 'Rosie').pics.length === 4, 'saving again updates her (4 pictures now)');
  await browser.close();
  console.log(fail ? fail + ' FAILED' : 'all passed'); process.exit(fail ? 1 : 0);
})();
