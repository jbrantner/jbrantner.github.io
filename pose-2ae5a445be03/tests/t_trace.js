// 🦴 Pose Collage: trace a skeleton on a sketch (tap joints in order, skip, undo, zoom, drag, auto eyes/ears), save it as a
// library pose, and the Qwen job uses it as it is (no DWPose / depth). Stand-in PCs as in t_pose.js.
// Run: NODE_PATH=$(npm root -g) node pose-2ae5a445be03/tests/t_trace.js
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
  // a "sketch": a white page 600x900 with a few lines
  const sk = Buffer.from(await page.evaluate(async () => { const c = document.createElement('canvas'); c.width = 600; c.height = 900; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 600, 900); x.strokeStyle = '#000'; x.lineWidth = 3; x.beginPath(); x.moveTo(300, 100); x.lineTo(300, 500); x.stroke(); const b = await new Promise(r => c.toBlob(r)); return [...new Uint8Array(await b.arrayBuffer())]; }));
  const skf = path.join(__dirname, 'sketch.png'); fs.writeFileSync(skf, sk);
  await page.click('#poseBtn'); ok(await page.isVisible('#traceBtn'), '🦴 Trace button in the pose sheet');
  await page.setInputFiles('#traceFile', skf); await page.waitForSelector('#trace:not([hidden])');
  ok(/1 of 14: her nose/.test(await page.textContent('#trAsk')), 'asks for the nose first');
  const box = await page.$eval('#trView', n => { const r = n.getBoundingClientRect(); return {x:r.left, y:r.top, w:r.width, h:r.height}; });
  const tr = await page.evaluate(() => TR.v); let at = (ix, iy) => [0, 0];
  const live = async () => { const b = await page.$eval('#trView', n => { const r = n.getBoundingClientRect(); return {x:r.left, y:r.top}; }), v = await page.evaluate(() => TR.v); at = (ix, iy) => [b.x + v.x + ix * v.s, b.y + v.y + iy * v.s]; }; await live();
  // a T-pose in sketch pixels
  const J = [[300, 120], [300, 200], [240, 200], [170, 200], [100, 200], [360, 200], [430, 200], [500, 200], [270, 450], [270, 620], [270, 800], [330, 450], [330, 620], [330, 800]];
  const tap = async (ix, iy) => { await live(); const [x, y] = at(ix, iy); await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.up(); };
  for(let i = 0; i < 7; i++) await tap(...J[i]);
  ok(/8 of 14: her left wrist/.test(await page.textContent('#trAsk')), 'after 7 taps it asks for the left wrist');
  // hold to aim: press off target, slide, lift → placed where lifted
  const aim = async () => { await live(); const [x0, y0] = at(200, 400), [x1, y1] = at(...J[7]);
    await page.mouse.move(x0, y0); await page.mouse.down(); const lo = await page.$eval('#trLoupe', n => !n.hidden);
    await page.mouse.move(x1, y1, {steps:5}); await page.mouse.up(); return lo; };
  ok(await aim(), 'magnifier shows while aiming');
  { const p = await page.evaluate(() => TR.kp[7]); ok(Math.abs(p[0] - 500) < 2 && Math.abs(p[1] - 200) < 2, 'placed where the finger lifted: ' + p); }
  await page.click('[data-tr="undo"]'); ok(/8 of 14: her left wrist/.test(await page.textContent('#trAsk')) && await page.evaluate(() => TR.kp[7] === undefined), '↶ Undo takes the left wrist back');
  await aim();
  await page.click('[data-tr="skip"]'); ok(/her right knee/.test(await page.textContent('#trAsk')), '⤼ Skip leaves the right hip out');
  for(let i = 9; i < 14; i++) await tap(...J[i]);
  const kp = await page.evaluate(() => TR.kp);
  ok(kp[8] === null && kp.slice(14).every(p => Array.isArray(p)), 'right hip hidden, eyes and ears placed for her');
  ok(kp[14][0] < 300 && kp[15][0] > 300 && kp[14][1] < 120 && kp[16][0] < kp[14][0], 'her right eye/ear on the viewer\'s left, above the nose');
  ok(/All joints placed/.test(await page.textContent('#trAsk')) && await page.isVisible('[data-tr="save"]'), 'done: Save shows');
  // pinch-free zoom check with the wheel, then drag a dot
  { const [x, y] = at(300, 450); await page.mouse.move(x, y); await page.mouse.wheel(0, -300); const s1 = await page.evaluate(() => TR.v.s); ok(s1 > tr.s, 'zoomed in'); await page.click('[data-tr="fit"]'); await live();
    const [ax, ay] = at(...J[12]); await page.mouse.move(ax, ay); await page.mouse.down(); await page.mouse.move(ax + 20 * tr.s, ay, {steps:4}); await page.mouse.up();
    const p = await page.evaluate(() => TR.kp[12]); ok(Math.abs(p[0] - 350) < 2, 'dragged the left knee: ' + p);
    ok(/left knee/.test(await page.textContent('#trAsk')), 'dragged dot is selected'); }
  await page.click('[data-trshow="8"]'); ok(await page.evaluate(() => Array.isArray(TR.kp[8])), '＋ brings a hidden joint back'); await page.click('[data-tr="hide"]');
  await page.fill('#trName', 'Crouch sketch'); await page.click('[data-tr="save"]'); await page.waitForSelector('#trace[hidden]', {state:'attached'});
  const P = await page.evaluate(() => S.poses[0]);
  ok(P.name === 'Crouch sketch' && P.skel && P.kp.length === 18 && P.kp[8] === null && Math.abs(P.kp[0][0] - 0.5) < 0.01, 'saved to the pose library with its joints');
  ok(await page.evaluate(() => S.pose === S.poses[0].id), 'and picked');
  // the saved picture: black page with OpenPose colours
  const px = await page.evaluate(async id => { const b = await IDB.get('pose_' + id), im = await imgOf(URL.createObjectURL(b)), c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const x = c.getContext('2d'); x.drawImage(im, 0, 0);
    const at = (u, v) => [...x.getImageData(Math.round(u * c.width), Math.round(v * c.height), 1, 1).data]; return {w:c.width, h:c.height, corner:at(0.02, 0.02), neck:at(0.5, 200 / 900), sk:!!(await IDB.get('sketch_' + id))}; }, P.id);
  ok(px.w === 600 && px.h === 900 && px.corner[0] < 20 && px.corner[1] < 20 && px.neck[0] > 200 && px.neck[1] > 40 && px.neck[1] < 140, 'skeleton picture: black page, orange neck dot: ' + JSON.stringify(px));
  ok(px.sk, 'sketch kept on the phone for ✏');
  ok(/traced skeleton/.test(await page.textContent('#skelChips')), 'Pose-from chips say the traced skeleton is used as it is');
  await page.waitForFunction(() => Object.keys(window.__ud || {}).length >= 0); await new Promise(r => setTimeout(r, 400));
  ok(Object.entries(userdata).some(([k, v]) => /posecollage_poses/.test(k) && /"skel":true/.test(v) && /"kp":\[/.test(v)), 'PC backup keeps the skeleton flag and joints');
  // generate with it
  await page.click('#charBtn'); await page.waitForSelector('#charList .char'); await page.click('[data-pic="mg1"]');
  await page.click('#gen'); await page.waitForFunction(() => document.querySelectorAll('#opts .opt img').length === 4, null, {timeout:8000});
  const g = prompts[0].g, by = c => Object.values(g).filter(n => n.class_type === c), enc = by('TextEncodeQwenImageEditPlus')[0], p2 = g[enc.inputs.image2[0]];
  ok(p2.class_type === 'LoadImage' && /^posecollage\/pose_/.test(p2.inputs.image) && !by('DWPreprocessor').length && !by('DepthAnythingV2Preprocessor').length, 'Picture 2 = the traced skeleton as it is (no DWPose, no depth)');
  ok(/OpenPose keypoint skeleton/.test(enc.inputs.prompt), 'skeleton wording');
  // ✏ reopens it with the joints
  await page.click('#poseBtn'); await page.click('#poseGrid [data-ed]'); await page.waitForSelector('#trace:not([hidden])');
  ok(await page.evaluate(() => TR.step === 14 && TR.kp[8] === null && Math.abs(TR.kp[12][0] - 350) < 2), '✏ reopens the sketch with its joints');
  await page.fill('#trName', 'Crouch v2'); await page.click('[data-tr="save"]'); await page.waitForSelector('#trace[hidden]', {state:'attached'});
  const names = await page.evaluate(() => S.poses.map(P => P.name)); ok(names.join() === 'Crouch v2', 'edit replaces the old pose: ' + names);
  await page.screenshot({path:'/tmp/trace_shot.png'});
  fs.unlinkSync(skf); await browser.close(); console.log(fail ? fail + ' FAILED' : 'all ok'); process.exit(fail ? 1 : 0);
})();
