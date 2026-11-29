// 🎨 Match colours (Jordan 2026-11-29: "Could we get a color match for selected clips? Have it based on one of the clips and have the rest mimic it"):
// pick clips, ★ one as the reference, each picked clip's video is graded toward it on a PC (no model) and comes back as a new, picked option
// with the same trim. Render has the helper's steady one-grade node (RenderDeckClipColorMatch); Main only has KJNodes ColorMatch. Fake PCs.
// Run: CLIP=<a ~5 s video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_grade.js   (from the repo root)
const { chromium } = require('playwright');
const path = require('path'), http = require('http'), fs = require('fs');
const R = 'http://render.test', M = 'http://main.test', CLIP = process.env.CLIP;
if(!CLIP || !fs.existsSync(CLIP)){ console.log('set CLIP to a short video'); process.exit(2); }
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if(!c) fails++; };
const SCHEMA = {
  UNETLoader:{input:{required:{unet_name:[['minimax_h3_ref2va_pruned_int8_convrot.safetensors', 'singularityV2X10eros_prismPIKA.safetensors']], weight_dtype:[['default']]}}},
  LoraLoaderModelOnly:{input:{required:{lora_name:[['minimax_h3_ref2v_turbo_4step.safetensors']], strength_model:['FLOAT', {default:1}]}}},
  MiniMaxH3MotionContext:{input:{required:{}, optional:{context_frames:['IMAGE'], context_latent:['LATENT'], audio_vae:['VAE'], context_audio:['AUDIO']}}},
  CLIPLoader:{input:{required:{clip_name:[['minimax_h3_text_encoder.safetensors']], type:[['minimax']], device:[['default']]}}},
  VAELoader:{input:{required:{vae_name:[['minimax_h3_video_vae_fp16.safetensors', 'minimax_h3_audio_vae.safetensors']]}}},
  ImageBatch:{input:{required:{image1:['IMAGE'], image2:['IMAGE']}}},
};
const OTHER = ['ColorMatch','ConditioningSetTimestepRange','ConditioningCombine','MiniMaxH3ReferenceToVideo','NAGGuiderMiniMaxH3','CLIPTextEncode','MiniMaxH3MotionContextTrim','MiniMaxH3MotionContextSaveLatent','MiniMaxH3MotionContextLoadLatent','MiniMaxH3AddGuide','MMH3FitReferences','RenderDeckH3Join',
  'LoadImage','LoadVideo','BasicGuider','BasicScheduler','KSamplerSelect','RandomNoise','SamplerCustomAdvanced','VAEDecodeTiled','VAEDecodeAudio','CreateVideo','SaveVideo','ConcatenateVideo','GetVideoComponents','ImageScale',
  'SplitSigmas','DisableNoise','Video Slice','ImageFromBatch','TrimAudioDuration','VAEEncode','LTXVSeparateAVLatent','LTXVConcatAVLatent','ManualSigmas'];
const HAS = {[R]:OTHER.concat(['RenderDeckClipColorMatch']), [M]:OTHER.slice()};
const nodes = (g, t) => Object.values(g).filter(n => n.class_type===t);
(async () => {
  const root = path.join(__dirname, '..', '..'); const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream'}); r.end(b); }); }).listen(8057);
  const br = await chromium.launch(), ctx = await br.newContext({viewport:{width:390, height:844}, deviceScaleFactor:1}), page = await ctx.newPage();
  page.on('pageerror', e => { console.log('PAGE ERROR', e.message); fails++; });
  const sent = []; const BUSY = {[R]:0, [M]:0};
  const fake = async rt => { const u = new URL(rt.request().url()), p = u.pathname, H = u.origin, J = o => rt.fulfill({status:200, contentType:'application/json', headers:{'Access-Control-Allow-Origin':'*'}, body:JSON.stringify(o)});
    if(p==='/system_stats') return J({devices:[]});
    if(p==='/object_info' || p.startsWith('/object_info/')){ const c = decodeURIComponent(p.slice(13)), has = HAS[H] || []; if(!c){ const all = Object.assign({}, SCHEMA); has.forEach(o => all[o] = {input:{required:{}}}); return J(all); } return J(SCHEMA[c] ? {[c]:SCHEMA[c]} : has.includes(c) ? {[c]:{input:{required:{}}}} : {}); }
    if(p==='/agent/status') return J({agent:1, comfy:'up', wanted:true});
    if(p==='/queue') return J({queue_running:[], queue_pending:Array.from({length:BUSY[H] || 0}, (x, i) => [i, 'busy' + i])});
    if(p==='/renderdeck/images') return J({shared:true, pc:'Output_Render', images:[]});
    if(p.startsWith('/userdata/')) return rt.request().method()==='GET' ? rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}) : J({});
    if(p.startsWith('/renderdeck/h3run')) return J({});
    if(p==='/view') return rt.fulfill({status:200, contentType:'video/webm', headers:{'Access-Control-Allow-Origin':'*'}, body:fs.readFileSync(CLIP)});
    if(p==='/upload/image') return J({name:'up_' + Date.now() + '.png', subfolder:'h3deck', type:'input'});
    if(p==='/prompt'){ const pid = 'p' + (sent.length + 1); sent.push({pid, host:H, g:JSON.parse(rt.request().postData()).prompt}); return J({prompt_id:pid}); }
    if(p.startsWith('/history')) return J({});
    return rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}); };
  await page.route(R + '/**', fake); await page.route(M + '/**', fake);
  const PNG = fs.readFileSync(path.join(root, 'reel-5b1e7c94d2a0', 'icon-violet-180.png')).toString('base64');
  const PCS = [{name:'Render', url:R, on:true, speed:1}, {name:'Main', url:M, on:true, speed:1}];
  const DECK = {pcs:PCS, f:{model:'', aspect:'16:9', mp:0.41, turbo:true}, takes:[],
    lib:[{id:'Lmia', kind:'char', name:'Mia', stand:'woman', desc:'red hair', pics:['mPic'], keep:'exact', what:''}], media:{mPic:{id:'mPic', kind:'img', name:'mia.png', type:'image/png', w:180, h:180, thumb:'data:image/png;base64,' + PNG}}, up:{['mPic|' + R]:'h3deck/h3deck_mPic.png', ['mPic|' + M]:'h3deck/h3deck_mPic.png'}};
  await page.addInitScript(([deck, pcs]) => { if(!sessionStorage.getItem('init')){ localStorage.clear(); localStorage.setItem('h3deck', JSON.stringify(deck)); sessionStorage.setItem('init', '1'); } window.H3_PCS = pcs; }, [DECK, PCS]);
  await page.goto('http://127.0.0.1:8057/reel-5b1e7c94d2a0/');
  await page.waitForFunction(() => window.REEL && REEL.E() && REEL.E().ready(), null, {timeout:30000});
  await page.waitForTimeout(800);
  const eng = page.frames().find(f => /engine=1/.test(f.url()));
  const mk = async w => page.evaluate(async w => { const E = REEL.E(), r = await E.make({words:w, who:['Lmia'], secs:5, n:1}); const c = REEL.addClip(REEL.clips().length, {kind:'new', words:w}); c.takes = r.ids.slice(); c.pick = r.ids[0]; return r.ids[0]; }, w);
  const finish = (id, pc, name) => eng.evaluate(([id, pc, name]) => { const t = H3.S.takes.find(x => x.id===id); t.state = 'done'; t.pc = pc; t.pieces.forEach(p => { p.state = 'done'; p.file = {filename:name, subfolder:'H3Deck/' + id, type:'output'}; }); t.final = t.pieces[0].file; }, [id, pc, name]);
  const ids = []; for(const w of ['Mia walks in', 'Mia sits', 'Mia waves']) ids.push(await mk(w));
  await finish(ids[0], R, 'a.mp4'); await finish(ids[1], R, 'b.mp4'); await finish(ids[2], M, 'c.mp4');
  await page.evaluate(() => { const cs = REEL.clips(); cs[1].in = 1; cs[1].out = 4; cs[2].in = 0.5; REEL.go(1); REEL.refresh(); }); await page.waitForTimeout(600);
  const n0 = sent.length;

  // the 🎨 Match chip opens the sheet: every finished clip, the one on screen ★, the rest picked
  if(process.env.SHOT) await page.screenshot({path:process.env.SHOT + '/viewer.png'});
  await page.click('#gdBtn'); await page.waitForTimeout(300); if(process.env.SHOT) await page.screenshot({path:process.env.SHOT + '/sheet.png'});
  const sh = await page.evaluate(() => ({tiles:[...document.querySelectorAll('#gdList [data-gd]')].map(el => el.textContent.replace(/\s+/g, ' ').trim()), go:document.querySelector('#gdGo').textContent, warn:/frame by frame/.test(document.querySelector('#card').textContent)}));
  ok(sh.tiles.length===3 && /★ 2/.test(sh.tiles[1]) && /✓ 1/.test(sh.tiles[0]) && /✓ 3/.test(sh.tiles[2]), 'three clips listed, the one on screen (2) is ★, the others ✓ (' + JSON.stringify(sh.tiles) + ')');
  ok(/Match 2 clips to clip 2/.test(sh.go), 'the button says what it will do (' + sh.go + ')');
  ok(!sh.warn, 'no "frame by frame" warning: a PC has the steady match');
  // ★ clip 1 instead, then untick clip 3 and tick it back on
  await page.click('#gdList [data-gd]:nth-child(1) [data-star]'); await page.waitForTimeout(100);
  ok(/Match 2 clips to clip 1/.test(await page.textContent('#gdGo')), '★ another clip makes it the reference (the old one becomes a picked clip)');
  await page.click('#gdList [data-gd]:nth-child(3)'); await page.waitForTimeout(100);
  ok(/Match 1 clip to clip 1/.test(await page.textContent('#gdGo')), 'tapping a clip leaves it out');
  await page.click('#gdList [data-gd]:nth-child(3)'); await page.waitForTimeout(100);
  await page.click('#gdLv button[data-v="0.75"]'); await page.click('#gdLight');
  await page.click('#gdGo'); await page.waitForTimeout(2500);
  const G = sent.slice(n0);
  ok(G.length===2, 'two jobs sent, one per matched clip (' + G.length + ')');
  ok(G.every(x => !nodes(x.g, 'UNETLoader').length && !nodes(x.g, 'SamplerCustomAdvanced').length), 'no model in them: nothing is redrawn');
  const gB = G.find(x => nodes(x.g, 'LoadVideo').some(n => /b\.mp4/.test(n.inputs.file))), gC = G.find(x => nodes(x.g, 'LoadVideo').some(n => /c\.mp4/.test(n.inputs.file)));
  ok(gB && gC, 'one job for clip 2 (b.mp4), one for clip 3 (c.mp4)');
  if(gB){ const cm = nodes(gB.g, 'RenderDeckClipColorMatch')[0];
    ok(gB.host===R && cm && cm.inputs.strength===0.75 && cm.inputs.light===false, 'clip 2 on Render with the steady one-grade node, Medium, colour only (' + JSON.stringify(cm && cm.inputs) + ')');
    ok(cm && cm.inputs.stat_start===24 && cm.inputs.stat_count===72, 'its look is read from the stretch on screen, 1 s to 4 s (' + (cm && [cm.inputs.stat_start, cm.inputs.stat_count]) + ')');
    const sl = nodes(gB.g, 'Video Slice')[0], refL = nodes(gB.g, 'LoadVideo').find(n => /a\.mp4/.test(n.inputs.file));
    ok(refL && sl && sl.inputs.duration <= 4.001 && sl.inputs.start_time >= 0, 'the reference is clip 1\'s video, at most its middle 4 s (' + JSON.stringify(sl && sl.inputs) + ')');
    const cv = nodes(gB.g, 'CreateVideo')[0], gc = cv && gB.g[cv.inputs.audio[0]];
    ok(cv && gc && gc.class_type==='GetVideoComponents' && gB.g[gc.inputs.video[0]].inputs.file.includes('b.mp4'), 'the sound is the clip\'s own'); }
  if(gC){ ok(gC.host===R || gC.host===M, 'clip 3 sent to a PC (' + gC.host + ')'); }
  // the options: picked, same trim, old ones kept
  const cs = await page.evaluate(() => REEL.clips().map(c => ({takes:c.takes.length, pick:c.pick, in:c.in || 0, out:c.out, meta:(c.meta || {})[c.pick] || {}})));
  ok(cs[0].takes===1, 'the ★ clip is left alone');
  ok(cs[1].takes===2 && cs[1].pick!==ids[1] && cs[1].in===1 && cs[1].out===4 && cs[1].meta.grade && cs[1].meta.same===ids[1], 'clip 2 has the match as a new picked option with the same trim, the old one kept (' + JSON.stringify(cs[1]) + ')');
  ok(cs[2].takes===2 && cs[2].in===0.5, 'clip 3 too');
  // engine: a copy of the clip's take (its settings, same length), settings point back to the source
  const T = await eng.evaluate(([id, src]) => { const t = H3.S.takes.find(x => x.id===id); return {gradeOf:t.gradeOf, grade:!!t.combo.grade, secs:t.seconds, prompt:t.prompt, srcPrompt:H3.S.takes.find(x => x.id===src).prompt, state:t.state}; }, [cs[1].pick, ids[1]]);
  ok(T.gradeOf===ids[1] && T.grade && T.prompt===T.srcPrompt && T.state==='working', 'the matched take is a copy of the clip\'s take, waiting in the PC\'s line (' + JSON.stringify(T) + ')');
  ok(await page.evaluate(() => REEL.reelWork()), 'it counts as work, so 🌙 Render carries it on with the phone locked');
  const inf = await page.evaluate(id => REEL.E().info(id), cs[1].pick);
  ok(Math.abs(inf.secs - 5) < 0.2, 'same length as the clip (' + inf.secs + ' s)');

  // PCs with only KJNodes ColorMatch (the helper not updated yet): frame by frame toward the reference's middle frame, and the sheet says so
  HAS[R] = OTHER.slice(); const p2 = await (await br.newContext({viewport:{width:390, height:844}})).newPage(); p2.on('pageerror', e => { console.log('PAGE ERROR', e.message); fails++; });
  await p2.route(R + '/**', fake); await p2.route(M + '/**', fake);
  await p2.addInitScript(([deck, pcs]) => { if(!sessionStorage.getItem('init')){ localStorage.clear(); localStorage.setItem('h3deck', JSON.stringify(deck)); sessionStorage.setItem('init', '1'); } window.H3_PCS = pcs; }, [DECK, PCS]);
  await p2.goto('http://127.0.0.1:8057/reel-5b1e7c94d2a0/'); await p2.waitForFunction(() => window.REEL && REEL.E() && REEL.E().ready(), null, {timeout:30000}); await p2.waitForTimeout(800);
  const e2 = p2.frames().find(f => /engine=1/.test(f.url()));
  const q = []; for(const w of ['Mia walks in', 'Mia sits']){ q.push(await p2.evaluate(async w => { const r = await REEL.E().make({words:w, who:['Lmia'], secs:5, n:1}); const c = REEL.addClip(REEL.clips().length, {kind:'new', words:w}); c.takes = r.ids.slice(); c.pick = r.ids[0]; return r.ids[0]; }, w)); }
  for(const [i, id] of q.entries()) await e2.evaluate(([id, name]) => { const t = H3.S.takes.find(x => x.id===id); t.state = 'done'; t.pieces.forEach(p => { p.state = 'done'; p.file = {filename:name, subfolder:'H3Deck/' + id, type:'output'}; }); t.final = t.pieces[0].file; }, [id, i ? 'y.mp4' : 'x.mp4']);
  await p2.evaluate(() => { REEL.go(0); REEL.refresh(); }); await p2.waitForTimeout(400);
  ok(!(await p2.evaluate(() => REEL.E().gradeSteady())), 'no PC has the steady node');
  await p2.click('#gdBtn'); await p2.waitForTimeout(300);
  ok(/frame by frame/.test(await p2.textContent('#card')), 'the sheet says it matches frame by frame until the PCs are updated');
  const n1 = sent.length; await p2.click('#gdGo'); await p2.waitForTimeout(2000);
  const g2 = sent.slice(n1)[0], kj = g2 && nodes(g2.g, 'ColorMatch')[0];
  ok(g2 && !nodes(g2.g, 'RenderDeckClipColorMatch').length && kj && kj.inputs.method==='mkl' && kj.inputs.strength===1 && g2.g[kj.inputs.image_ref[0]].class_type==='ImageFromBatch', 'it falls back to KJNodes ColorMatch mkl toward one reference frame (' + JSON.stringify(kj && kj.inputs) + ')');
  ok(await p2.evaluate(() => REEL.clips()[1].takes.length===2), 'and the clip gets its new option');
  // the sheet needs two finished clips
  await page.evaluate(() => { const cs = REEL.clips(); cs.splice(1); REEL.refresh(); }); await page.click('#gdBtn').catch(() => {}); await page.waitForTimeout(300);
  ok(await page.evaluate(() => document.querySelector('#sheet').hidden || !document.querySelector('#gdList')), 'with one clip it says it needs two, no sheet');
  await br.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
