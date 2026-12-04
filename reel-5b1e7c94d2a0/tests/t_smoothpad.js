// 🪄 Smoothing keeps the clip's real end (2026-12-04, Pilgrim part 1 v2's Run it all: carry-on clips of 118 frames were smoothed as 107, the next
// clip then started ~0.46 s of motion later and the join jumped). Fake PCs. Run: CLIP=<118-frame 24 fps video> NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_smoothpad.js
const { chromium } = require('playwright');
const path = require('path'), http = require('http'), fs = require('fs');
const R = 'http://render.test', M = 'http://main.test', CLIP = process.env.CLIP; let AGENTV = 2; const agentCalls = [], awakes = [];
if(!CLIP || !fs.existsSync(CLIP)){ console.log('set CLIP to a short video'); process.exit(2); }
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if(!c) fails++; };
const SCHEMA = {
  UNETLoader:{input:{required:{unet_name:[['minimax_h3_ref2va_pruned_int8_convrot.safetensors', 'minimax_h3_fl2va_pruned_int8_convrot.safetensors', 'singularityV2X10eros_prismPIKA.safetensors']], weight_dtype:[['default']]}}},
  LoraLoaderModelOnly:{input:{required:{lora_name:[['minimax_h3_ref2v_turbo_4step.safetensors', 'open_regenerate_h3_ref2va.safetensors']], strength_model:['FLOAT', {default:1}]}}},
  MiniMaxH3MotionContext:{input:{required:{}, optional:{context_frames:['IMAGE'], context_latent:['LATENT'], audio_vae:['VAE'], context_audio:['AUDIO']}}},
  CLIPLoader:{input:{required:{clip_name:[['minimax_h3_text_encoder.safetensors']], type:[['minimax']], device:[['default']]}}},
  VAELoader:{input:{required:{vae_name:[['minimax_h3_video_vae_fp16.safetensors', 'minimax_h3_audio_vae.safetensors']]}}},
  ImageBatch:{input:{required:{image1:['IMAGE'], image2:['IMAGE']}}},
  MinimaxH3LatentUpscaler3D:{input:{required:{model_name:[['minimax_h3_latent_upscaler_3d_bf16.safetensors']]}}},
};
const OTHER = ['ColorMatch','ConditioningSetTimestepRange','ConditioningCombine','MiniMaxH3ReferenceToVideo','NAGGuiderMiniMaxH3','CLIPTextEncode','MiniMaxH3MotionContextTrim','MiniMaxH3MotionContextSaveLatent','MiniMaxH3MotionContextLoadLatent','MiniMaxH3AddGuide','MMH3FitReferences','RenderDeckH3Join',
  'LoadImage','LoadVideo','BasicGuider','BasicScheduler','KSamplerSelect','RandomNoise','SamplerCustomAdvanced','VAEDecodeTiled','VAEDecodeAudio','CreateVideo','SaveVideo','ConcatenateVideo','GetVideoComponents','ImageScale',
  'SplitSigmas','DisableNoise','Video Slice','ImageFromBatch','TrimAudioDuration','VAEEncode','LTXVSeparateAVLatent','LTXVConcatAVLatent','ManualSigmas','RepeatImageBatch','ReverseImageBatch','ImageUpscaleWithModel','UpscaleModelLoader','RenderDeckClipColorMatch','BatchImagesNode','MiniMaxH3ImageToVideo'];
(async () => {
  const root = path.join(__dirname, '..', '..'); const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream'}); r.end(b); }); }).listen(8093);
  const br = await chromium.launch(), ctx = await br.newContext({viewport:{width:390, height:844}, deviceScaleFactor:1}); const page = await ctx.newPage();
  page.on('pageerror', e => { console.log('PAGE ERROR', e.message); fails++; });
  // a ComfyUI line per PC: pending in order, one running; /history only for finished ones
  const Q = {[R]:{run:[], pend:[]}, [M]:{run:[], pend:[]}}, HIST = {}, sent = []; let N = 0; const HIDE = new Set(); // (files not reached through Dropbox yet)
  const fake = async rt => { const u = new URL(rt.request().url()), p = u.pathname, H = u.origin, J = o => rt.fulfill({status:200, contentType:'application/json', headers:{'Access-Control-Allow-Origin':'*'}, body:JSON.stringify(o)});
    if(p==='/system_stats') return J({devices:[]});
    if(p==='/object_info' || p.startsWith('/object_info/')){ const c = decodeURIComponent(p.slice(13)); if(!c){ const all = Object.assign({}, SCHEMA); OTHER.forEach(o => all[o] = {input:{required:{}}}); if(H===R) all.ExtraOnRender = {input:{required:{}}}; return J(all); } return J(SCHEMA[c] ? {[c]:SCHEMA[c]} : OTHER.includes(c) ? {[c]:{input:{required:{}}}} : {}); }
    if(p==='/agent/status') return J({agent:1, v:AGENTV, comfy:'up', wanted:true});
    if(p==='/agent/restart'){ agentCalls.push({host:H, body:JSON.parse(rt.request().postData() || '{}')}); return J({message:'Starting ComfyUI'}); }
    if(p==='/agent/awake'){ awakes.push(H); return J({awake:900}); }
    if(p==='/queue' && rt.request().method()==='POST'){ const b = JSON.parse(rt.request().postData() || '{}'); if(b.delete) Q[H].pend = Q[H].pend.filter(x => !b.delete.includes(x[1])); return J({}); }
    if(p==='/queue') return J({queue_running:Q[H].run.slice(), queue_pending:Q[H].pend.slice()});
    if(p==='/free') return J({});
    if(p==='/renderdeck/images') return J({shared:true, pc:'Output_Render', images:[]});
    if(p.startsWith('/userdata/')) return rt.request().method()==='GET' ? rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}) : J({});
    if(p.startsWith('/renderdeck/h3run')) return J({});
    if(p==='/view'){ if(HIDE.has(H + '|' + u.searchParams.get('filename'))) return rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}); return rt.fulfill({status:200, contentType:'video/webm', headers:{'Access-Control-Allow-Origin':'*'}, body:fs.readFileSync(CLIP)}); }
    if(p==='/upload/image') return J({name:'up_' + Date.now() + '.png', subfolder:'h3deck', type:'input'});
    if(p==='/prompt'){ const b = JSON.parse(rt.request().postData()), pid = 'p' + (++N); sent.push({pid, host:H, g:b.prompt}); const e = [N, pid]; if(b.front) Q[H].pend.unshift(e); else Q[H].pend.push(e); return J({prompt_id:pid}); }
    if(p.startsWith('/history/')){ const id = p.slice(9); return J(HIST[id] ? {[id]:HIST[id]} : {}); }
    if(p.startsWith('/history')) return J({});
    return rt.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*'}, body:''}); };
  await page.route(R + '/**', fake); await page.route(M + '/**', fake);
  // a PC starts its next waiting job / finishes the one it's on (its video saved under the take's own folder)
  const start = H => { if(!Q[H].run.length && Q[H].pend.length) Q[H].run.push(Q[H].pend.shift()); return (Q[H].run[0] || [])[1]; };
  const finishJob = (H, name) => { const x = Q[H].run.shift(); if(!x) return null; const g = (sent.find(s => s.pid===x[1]) || {}).g || {}, sv = Object.entries(g).find(([k, n]) => n.class_type==='SaveVideo');
    HIST[x[1]] = {status:{completed:true, status_str:'success'}, outputs:{[sv ? sv[0] : '1']:{images:[{filename:(name || x[1]) + '.mp4', subfolder:'H3Deck/x', type:'output'}]}}}; return x[1]; };
  const line = H => Q[H].run.map(x => '*' + x[1]).concat(Q[H].pend.map(x => x[1])).join(' ');
  const PNG = fs.readFileSync(path.join(root, 'reel-5b1e7c94d2a0', 'icon-violet-180.png')).toString('base64');
  const PCS = [{name:'Render', url:R, on:true, speed:1}, {name:'Main', url:M, on:true, speed:1.26}];
  const DECK = {pcs:PCS, f:{model:'', aspect:'16:9', mp:0.41, turbo:true}, takes:[],
    lib:[{id:'Lmia', kind:'char', name:'Mia', stand:'woman', desc:'red hair', pics:['mPic'], keep:'exact', what:''}], media:{mPic:{id:'mPic', kind:'img', name:'mia.png', type:'image/png', w:180, h:180, thumb:'data:image/png;base64,' + PNG}}, up:{['mPic|' + R]:'h3deck/h3deck_mPic.png', ['mPic|' + M]:'h3deck/h3deck_mPic.png'}};
  await page.addInitScript(([deck, pcs]) => { if(!sessionStorage.getItem('init')){ localStorage.clear(); localStorage.setItem('h3deck', JSON.stringify(deck)); sessionStorage.setItem('init', '1'); } window.H3_PCS = pcs; }, [DECK, PCS]);
  await page.goto('http://127.0.0.1:8093/reel-5b1e7c94d2a0/');
  await page.waitForFunction(() => window.REEL && REEL.E() && REEL.E().ready(), null, {timeout:30000});
  await page.waitForTimeout(800);
  const eng = page.frames().find(f => /engine=1/.test(f.url()));
  await eng.evaluate(() => { REBAL_AT = 1e15; }); // (⇄ run by hand below)
  const T = id => eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id); return t ? {pc:t.pc, state:t.state, pids:(t.pieces || []).map(x => x.pid)} : null; }, id);
  const rebal = () => eng.evaluate(async () => { MOVING = false; return await rebalance(); });
  const sweep = () => eng.evaluate(async () => { ROLE_AT = 0; MOVING = false; return await roleSweep(true); });
  const mk = async w => page.evaluate(async w => { const E = REEL.E(), r = await E.make({words:w, who:['Lmia'], secs:5, n:1}); const c = REEL.addClip(REEL.clips().length, {kind:'new', words:w}); c.takes = r.ids.slice(); c.pick = r.ids[0]; return r.ids[0]; }, w);
  const done = (id, pc, name) => eng.evaluate(([id, pc, name]) => { const t = H3.S.takes.find(x => x.id===id); t.state = 'done'; t.pc = pc; t.pieces.forEach(p => { p.state = 'done'; p.file = {filename:name, subfolder:'H3Deck/' + id, type:'output'}; }); t.final = t.pieces[0].file; }, [id, pc, name]);
  const reset = () => { for(const H of [R, M]){ Q[H].run = []; Q[H].pend = []; } };
  const settle = () => eng.evaluate(() => { for(const t of H3.S.takes){ if(t.state==='working') t.state = 'done'; (t.pieces || []).forEach(p => p.state = 'done'); } for(const p of H3.S.pcs) pcOf(p.url).queue = {queue_running:[], queue_pending:[]}; });
  const graphOf = async id => { const pids = await eng.evaluate(id => (H3.S.takes.find(x => x.id===id) || {pieces:[]}).pieces.map(p => p.pid), id); return pids.map(pid => (sent.find(x => x.pid===pid) || {}).g).filter(Boolean); };
  const smInfo = id => eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id); return t ? {pieces:t.pieces.map(p => ({gen:p.gen, deliv:p.deliv, skip:p.skip || 0, tail:p.tail || 0})), keys:t.sm && t.sm.keys ? t.sm.keys.slice(-4) : null, total:t.pieces.reduce((a, p) => a + p.deliv, 0)} : null; }, id);
  const a1 = await mk('Mia opens the door'); reset(); await done(a1, R, 'a1.webm'); await settle();
  const sm = await page.evaluate(async a => { const x = await REEL.E().smooth({take:a, n:1, base:true}); return x && x.ids ? x.ids[0] : JSON.stringify(x); }, a1);
  const I = await smInfo(sm); const gs = await graphOf(sm);
  const last = I && I.pieces[I.pieces.length - 1];
  ok(I && I.total===118, '🪄 the smoothing is as long as the 118-frame clip, not cut to 107 (' + JSON.stringify(I) + ')');
  ok(last && last.tail > 0 && (last.gen - (last.skip || 0) - last.tail)===last.deliv, '🪄 the render is rounded up to the 17k+5 grid and the padding comes off its end (' + JSON.stringify(last) + ')');
  const g = gs[gs.length - 1] || {}, trims = Object.values(g).filter(n => n.class_type==='ImageFromBatch' && n.inputs.batch_index===0 && n.inputs.length===last.deliv);
  ok(gs.length && trims.length===1, '🪄 the graph cuts the padded frames off (ImageFromBatch 0..' + (last && last.deliv) + ') (' + trims.length + ')');
  const guides = Object.values(g).filter(n => n.class_type==='MiniMaxH3AddGuide' && n.inputs.image), fi = Object.values(g).filter(n => n.class_type==='ImageFromBatch' && n.inputs.length===1).map(n => n.inputs.batch_index);
  const S0 = await eng.evaluate(id => { const t = H3.S.takes.find(x => x.id===id), p = t.pieces[t.pieces.length - 1]; return Math.round(p.start * 24); }, sm), e = 117 - S0; // (frames counted from the last window's start)
  ok(fi.length && Math.max(...fi) <= e && fi.filter(x => x===e).length >= 2, '🪄 the pinned frames stop at the clip\'s real last frame and the padding holds it (' + JSON.stringify({e, last:fi.slice(-6)}) + ')');
  // a 🔁 loop is never padded (it wraps)
  const lp = await page.evaluate(async a => { const x = await REEL.E().loop({take:a, n:1}); return x && x.ids ? x.ids[0] : null; }, a1);
  const IL = lp ? await smInfo(lp) : null; ok(!lp || (IL && IL.pieces.every(p => !p.tail)), '🔁 a loop has no padding (' + JSON.stringify(IL) + ')');
  await br.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
