// 🧍 Pose Collage: stand-in PCs check the Qwen job (pose + character → cut out), 4 options, canvas add/swap, export, pose backup.
// Run: NODE_PATH=$(npm root -g) node pose-2ae5a445be03/tests/t_pose.js
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const R = 'https://jordo-desktop.tailadee9a.ts.net', M = 'https://jordo-main.tailadee9a.ts.net';
let fail = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if(!c) fail++; };
(async () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const browser = await chromium.launch(); const page = await browser.newPage({viewport:{width:390, height:844}});
  page.on('pageerror', e => { console.log('PAGEERROR', e.message); fail++; });
  // a see-through PNG with a solid block in the middle (so trimming has something to cut)
  const cut = Buffer.from(await (async () => { const p = await browser.newPage(); const a = await p.evaluate(async () => { const c = document.createElement('canvas'); c.width = 400; c.height = 600; const x = c.getContext('2d'); x.fillStyle = '#c33'; x.fillRect(100, 100, 200, 400); const b = await new Promise(r => c.toBlob(r)); return [...new Uint8Array(await b.arrayBuffer())]; }); await p.close(); return a; })());
  const info = {UNETLoader:{input:{required:{unet_name:[['other.safetensors', 'qwen_image_edit_2511_fp8mixed.safetensors']]}}}, CLIPLoader:{input:{required:{clip_name:[['qwen_2.5_vl_7b_fp8_scaled.safetensors']]}}},
    VAELoader:{input:{required:{vae_name:[['qwen_image_vae.safetensors']]}}}, LoraLoaderModelOnly:{input:{required:{lora_name:[['Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors']]}}},
    LoadBackgroundRemovalModel:{input:{required:{bg_removal_name:[['birefnet.safetensors']]}}}, TextEncodeQwenImageEditPlus:{input:{}}, DWPreprocessor:{input:{required:{image:['IMAGE'], detect_hand:[['enable','disable']], detect_body:[['enable','disable']], detect_face:[['enable','disable']], resolution:['INT', {default:512}], bbox_detector:[['yolox_l.onnx','None']], pose_estimator:[['dw-ll_ucoco_384_bs5.torchscript.pt']]}}}, DepthAnythingV2Preprocessor:{input:{required:{image:['IMAGE'], ckpt_name:[['depth_anything_v2_vitg.pth','depth_anything_v2_vits.pth','depth_anything_v2_vitl.pth']], resolution:['INT', {default:512}]}}}, CLIPSetLastLayer:{input:{}}, CheckpointLoaderSimple:{input:{required:{ckpt_name:[['mossThing.safetensors', 'oneObsession_v24.safetensors', 'BismuthIlMix_v8.safetensors']]}}}, ModelSamplingAuraFlow:{input:{}}, CFGNorm:{input:{}}, EmptyImage:{input:{}}, RemoveBackground:{input:{}}, JoinImageWithAlpha:{input:{}}, InvertMask:{input:{}}};
  const prompts = [], uploads = [], hist = {}, userdata = {}; let mainHas = false;
  const handler = async r => { const u = new URL(r.request().url()), main = u.origin===M;
    if(u.pathname==='/models/checkpoints') return r.fulfill({contentType:'application/json', body:JSON.stringify(['BismuthIlMix_v8.safetensors', 'oneObsession_v24.safetensors', 'sam3.1_multiplex_fp16.safetensors'])});
    if(u.pathname==='/object_info/CheckpointLoaderSimple') return r.fulfill({status:500, body:''});
    if(u.pathname.startsWith('/object_info/')){ const c = u.pathname.split('/').pop(); let d = info[c]; if(main && !mainHas && c==='UNETLoader') d = {input:{required:{unet_name:[['x.safetensors']]}}}; return r.fulfill({contentType:'application/json', body:JSON.stringify(d ? {[c]:d} : {})}); }
    if(u.pathname==='/upload/image'){ const b = r.request().postData() || ''; const sub = (b.match(/name="subfolder"\r\n\r\n([^\r]*)/) || [])[1] || '', nm = (b.match(/filename="([^"]+)"/) || [])[1]; uploads.push({pc:u.origin, sub, nm}); return r.fulfill({contentType:'application/json', body:JSON.stringify({name:nm, subfolder:sub, type:'input'})}); }
    if(u.pathname==='/prompt'){ const b = JSON.parse(r.request().postData()); prompts.push({pc:u.origin, g:b.prompt}); const pid = 'pid' + prompts.length, g = b.prompt, sv = Object.keys(g).find(k => g[k].class_type==='SaveImage');
      hist[pid] = {status:{status_str:'success'}, outputs:{[sv]:{images:[{filename:'opt_000' + prompts.length + '_.png', subfolder:'RenderDeck/posecollage', type:'output'}]}}}; return r.fulfill({contentType:'application/json', body:JSON.stringify({prompt_id:pid})}); }
    if(u.pathname.startsWith('/history/')){ const id = u.pathname.split('/').pop(); return r.fulfill({contentType:'application/json', body:JSON.stringify(hist[id] ? {[id]:hist[id]} : {})}); }
    if(u.pathname==='/queue') return r.fulfill({contentType:'application/json', body:'{"queue_running":[],"queue_pending":[]}'});
    if(u.pathname==='/view') return r.fulfill({contentType:'image/png', body:cut, headers:{'Access-Control-Allow-Origin':'*'}});
    if(u.pathname.startsWith('/userdata/')){ const k = u.origin + u.pathname; if(r.request().method()==='POST'){ userdata[k] = r.request().postData(); return r.fulfill({contentType:'application/json', body:'{}'}); }
      if(/h3reel_chars/.test(k) && !main) return r.fulfill({contentType:'application/json', body:JSON.stringify({lib:[{id:'Lpc', kind:'char', name:'Alicr', pics:['mpc'], reel:true}], media:{mpc:{id:'mpc', name:'mpc.png'}}, up:{['mpc|' + R]:'h3deck/h3deck_mpc.png'}})});
      return userdata[k] ? r.fulfill({contentType:'application/json', body:userdata[k]}) : r.fulfill({status:404, body:''}); }
    r.fulfill({status:404, body:''}); };
  await page.route(R + '/**', handler); await page.route(M + '/**', handler);
  await page.route('https://app.test/**', r => r.fulfill({contentType:'text/html', body:html}));
  await page.route(/fonts\.g|icon-|manifest/, r => r.fulfill({status:200, body:''}));
  await page.addInitScript(() => { window.PC_POLL = 60; if(!sessionStorage.getItem('seeded')){ sessionStorage.setItem('seeded', '1');
    localStorage.setItem('h3reel_engine', JSON.stringify({lib:[{id:'Lgoth', kind:'char', name:'Goth woman', pics:['mg1', 'mg2'], reel:true}, {id:'Lplace', kind:'place', name:'Room', pics:['mp']}], media:{mg1:{id:'mg1', thumb:'data:image/gif;base64,R0lGODlhAQABAAAAACw='}}, up:{['mg1|https://jordo-desktop.tailadee9a.ts.net']:'h3deck/h3deck_mg1.png'}})); } });
  await page.goto('https://app.test/pose-2ae5a445be03/');
  await page.waitForFunction(() => document.querySelector('#pcs span.on'));
  ok(await page.$eval('#pcs', n => n.querySelectorAll('span.on').length===1 && n.querySelectorAll('span.half').length===1), 'Render ready, Main on but missing Qwen');
  // a pose from a picture
  const pic = path.join(__dirname, 'pose.png'); fs.writeFileSync(pic, cut);
  await page.click('#poseBtn'); await page.setInputFiles('#poseFile', pic); await page.waitForSelector('#poseGrid .card');
  ok(await page.$$eval('#poseGrid .card', l => l.length)===1, 'pose saved to the library');
  await page.click('#poseGrid .card'); ok(await page.$eval('#poseSheet', n => n.hidden), 'picking a pose closes the sheet');
  ok(await page.$eval('#poseBtn img', n => !!n.src), 'pose slot shows it');
  // a character from Reel's save + the PC's copy (places left out)
  await page.click('#charBtn'); await page.waitForSelector('#charList .char');
  const names = await page.$$eval('#charList .nm', l => l.map(n => n.textContent)); ok(names.join()==='Alicr,Goth woman', 'Reel characters listed, places left out: ' + names);
  await page.click('[data-pic="mg1"]'); ok(/Goth/.test(await page.textContent('#charName')), 'character picked');
  await page.waitForFunction(() => /^blob:/.test((document.querySelector('#charBtn img') || {}).src || ''), null, {timeout:5000}).then(() => ok(true, 'character slot shows her picture (from the PC copy)'), () => ok(false, 'character slot shows her picture'));
  ok(await page.$eval('[data-pic="mg2"] img', n => true).catch(() => false), 'second picture listed');
  await page.fill('#words', 'angry face');
  await page.click('#gen');
  await page.waitForFunction(() => document.querySelectorAll('#opts .opt img').length===4, null, {timeout:8000});
  ok(prompts.length===4 && prompts.every(p => p.pc===R), '4 jobs, all on Render (Main lacks Qwen)');
  const g = prompts[0].g, by = c => Object.values(g).filter(n => n.class_type===c);
  ok(by('UNETLoader')[0].inputs.unet_name==='qwen_image_edit_2511_fp8mixed.safetensors', '2511 model');
  ok(/Lightning/.test(by('LoraLoaderModelOnly')[0].inputs.lora_name) && by('KSampler')[0].inputs.steps===4 && by('KSampler')[0].inputs.cfg===1, 'Lightning 4 steps CFG 1');
  const enc = by('TextEncodeQwenImageEditPlus'), li = by('LoadImage').map(n => n.inputs.image);
  ok(li.includes('h3deck/h3deck_mg1.png') && li.some(x => /^posecollage\/pose_/.test(x)), 'character picture used from the PC, pose uploaded to posecollage: ' + li);
  const dp = g[enc[0].inputs.image2[0]]; ok(g[enc[0].inputs.image1[0]].inputs.image==='h3deck/h3deck_mg1.png' && dp.class_type==='DepthAnythingV2Preprocessor' && /^posecollage/.test(g[dp.inputs.image[0]].inputs.image), 'Picture 1 = character, Picture 2 = the pose as a depth map (default)');
  ok(dp.inputs.ckpt_name==='depth_anything_v2_vitl.pth' && dp.inputs.resolution===1024 && /depth map/.test(enc[0].inputs.prompt) && /complete outfit from Picture 1/.test(enc[0].inputs.prompt), 'depth Large (not the gated Giant) + depth/outfit wording');
  ok(/angry face\./.test(enc[0].inputs.prompt) && enc[1].inputs.prompt==='', 'words in the prompt, empty negative');
  ok(by('RemoveBackground').length===1 && by('JoinImageWithAlpha').length===1 && by('LoadBackgroundRemovalModel')[0].inputs.bg_removal_name==='birefnet.safetensors', 'cut out in the same job');
  ok(new Set(prompts.map(p => by.call(null, 'KSampler') && Object.values(p.g).find(n => n.class_type==='KSampler').inputs.seed)).size===4, '4 different seeds');
  ok(Object.values(g).every(n => Object.values(n.inputs).every(v => !Array.isArray(v) || (g[v[0]] && typeof v[1]==='number'))), 'links are whole');
  ok(uploads.filter(u => u.sub==='posecollage').length >= 1 && !uploads.some(u => /h3deck_mg1/.test(u.nm)), 'pose uploaded, character picture not re-sent');
  // add to canvas, swap keeps place
  await page.click('#opts .opt:nth-child(1)'); await page.click('#add'); await page.waitForSelector('#stage .item');
  const it0 = await page.evaluate(() => { const it = JSON.parse(localStorage.getItem('posecollage')).items[0]; return it; });
  ok(Math.abs(it0.ar - 210 / 412) < 0.02, 'trimmed to the character (' + it0.ar.toFixed(3) + ')');
  const box = await page.$eval('#stage .item', n => { const r = n.getBoundingClientRect(); return {x:r.x + r.width / 2, y:r.y + r.height / 2}; });
  await page.mouse.move(box.x, box.y); await page.mouse.down(); await page.mouse.move(box.x - 40, box.y + 10, {steps:4}); await page.mouse.up();
  const it1 = await page.evaluate(() => JSON.parse(localStorage.getItem('posecollage')).items[0]); ok(it1.x < it0.x - 0.05, 'drag moves it');
  await page.evaluate(() => { const S = JSON.parse(localStorage.getItem('posecollage')); }); 
  ok(await page.$eval('#stage .item', n => n.classList.contains('sel')), 'selected after the drag');
  await page.click('#opts .opt:nth-child(3)');
  const it2 = await page.evaluate(() => JSON.parse(localStorage.getItem('posecollage')).items);
  ok(it2.length===1 && it2[0].opt!==it1.opt && it2[0].x===it1.x && it2[0].s===it1.s, 'tapping another option swaps the picture, keeps place and size');
  await page.click('#flip'); ok(await page.evaluate(() => JSON.parse(localStorage.getItem('posecollage')).items[0].flip), 'flip');
  await page.click('#dup'); ok(await page.evaluate(() => JSON.parse(localStorage.getItem('posecollage')).items.length)===2, 'duplicate');
  // export: canvas + characters
  await page.evaluate(() => { navigator.canShare = () => true; navigator.share = async o => { window.__shared = o.files.map(f => f.name + ':' + f.size); }; });
  await page.click('#export'); await page.waitForFunction(() => window.__shared, null, {timeout:5000});
  const sh = await page.evaluate(() => window.__shared); ok(sh.length===2 && /^collage_/.test(sh[0]) && /^char_1_Goth_woman/.test(sh[1]), 'export = canvas + one file per character picture: ' + sh.join(' '));
  // poses backed up to the PC
  await page.waitForTimeout(300); const bk = userdata[R + '/userdata/posecollage_poses.json']; ok(bk && JSON.parse(bk).poses.length===1, 'pose list copied to Render');
  // reload: everything kept
  await page.reload(); await page.waitForSelector('#stage .item'); ok(await page.$$eval('#stage .item', l => l.length)===2 && await page.$$eval('#opts .opt img', l => l.length)===4, 'canvas and options survive a reload');
  // 🖼 the picture as it is
  await page.click('[data-sk="skel"]'); { const b1 = prompts.length; await page.click('#gen'); await page.waitForFunction(n => document.querySelector('#runat').textContent.startsWith('2 of 2'), null, {timeout:8000});
    for(let i = 0; i < 80 && prompts.length <= b1; i++) await new Promise(z => setTimeout(z, 100));
    const sg = prompts[b1].g, dw = Object.values(sg).find(n => n.class_type==='DWPreprocessor'); ok(dw && dw.inputs.bbox_detector==='None' && dw.inputs.resolution===1024 && dw.inputs.detect_hand==='enable' && /skeleton/.test(Object.values(sg).find(n => n.class_type==='TextEncodeQwenImageEditPlus').inputs.prompt), '🦴 Skeleton: DWPose settings + skeleton wording'); }
  await page.click('[data-sk="pic"]'); const b0 = prompts.length; await page.click('#gen'); await page.waitForFunction(n => document.querySelectorAll('#opts .opt img').length===4 && document.querySelector('#runat').textContent.startsWith('3 of 3'), null, {timeout:8000});
  const pg = prompts[b0].g; ok(!Object.values(pg).some(n => n.class_type==='DWPreprocessor') && /exact pose of the figure in Picture 2/.test(Object.values(pg).find(n => n.class_type==='TextEncodeQwenImageEditPlus').inputs.prompt), '🖼 The picture sends the pose picture itself');
  // ✨ mannequin from words
  await page.click('#poseBtn'); await page.fill('#poseWords', 'kneeling, one hand up'); await page.click('#poseMake');
  await page.waitForFunction(() => document.querySelectorAll('#poseMade img').length===4, null, {timeout:8000});
  const mg = prompts[prompts.length - 1].g; ok(/mannequin/.test(Object.values(mg).find(n => n.class_type==='TextEncodeQwenImageEditPlus').inputs.prompt) && /kneeling/.test(JSON.stringify(mg)), 'mannequin job asks for the pose');
  await page.click('#poseMade .opt'); await page.waitForFunction(() => document.querySelectorAll('#poseGrid .card').length===2);
  ok(true, 'mannequin saved as a pose');
  // 🎨 Illustrious mannequins
  await page.click('[data-pm="ill"]'); await page.waitForFunction(() => document.querySelector('#poseCkpt').value==='BismuthIlMix_v8.safetensors', null, {timeout:4000}).then(() => ok(true, 'Illustrious finds Bismuth (from /models/checkpoints) and picks it first'), () => ok(false, 'Illustrious finds Bismuth'));
  ok(!(await page.$$eval('#poseCkpt option', l => l.map(o => o.value))).some(v => /sam3/.test(v)), 'SAM left out of the list');
  const before = prompts.length; await page.fill('#poseWords', 'jumping kick, from below'); await page.click('#poseMake');
  await page.waitForFunction(n => document.querySelectorAll('#poseMade img').length===4, null, {timeout:8000});
  const ig = prompts[before].g, ib = c => Object.values(ig).filter(n => n.class_type===c);
  ok(prompts.length - before===4 && ib('CheckpointLoaderSimple')[0].inputs.ckpt_name==='BismuthIlMix_v8.safetensors' && ib('CLIPSetLastLayer')[0].inputs.stop_at_clip_layer===-2, '4 Illustrious jobs, clip skip 2');
  ok(/jumping kick, from below, dynamic pose, full body/.test(ib('CLIPTextEncode')[0].inputs.text) && /nsfw/.test(ib('CLIPTextEncode')[1].inputs.text) && ib('KSampler')[0].inputs.sampler_name==='euler_ancestral', 'her words as the pose tags');
  ok(Object.values(ig).every(n => Object.values(n.inputs).every(v => !Array.isArray(v) || (ig[v[0]] && typeof v[1]==='number'))), 'Illustrious links are whole');
  await page.screenshot({path:path.join(__dirname, 'shot.png')}); await page.click('#poseSheet [data-close]'); await page.screenshot({path:path.join(__dirname, 'shot2.png'), fullPage:true});
  fs.unlinkSync(pic); await browser.close(); console.log(fail ? fail + ' FAILED' : 'all ok'); process.exit(fail ? 1 : 0);
})();
