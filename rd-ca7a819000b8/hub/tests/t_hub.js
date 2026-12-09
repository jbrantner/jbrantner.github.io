// Render Deck hub: home tiles, 🎞 Shot list form → numbered job, jobs.json on the PCs, ▶ Render now → Reel's 🤖 inbox.json,
// a ➕ carry-on shot waits for the shot before it, the 📋 board shows WIP % and finished videos from Reel's state.json, 🤖 For Claude.
// Fake PCs (Render online, Main offline). Run: [CLIP=<a short .webm>] NODE_PATH=$(npm root -g) node rd-ca7a819000b8/hub/tests/t_hub.js   (from the repo root)
const { chromium } = require('playwright');
const path = require('path'), http = require('http'), fs = require('fs');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if(!c) fails++; };
const RENDER = 'https://jordo-desktop.tailadee9a.ts.net', MAIN = 'https://jordo-main.tailadee9a.ts.net';
(async () => {
  const root = path.join(__dirname, '..', '..', '..');
  const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream'}); r.end(b); }); }).listen(8061);
  let PROG = {progress:1, prompt_id:null, value:0, max:0}; // the Render Deck helper's 📶 running step
  const FILES = {}; // Claude/<name> on the shared output folder
  FILES['state.json'] = {v:1, t:Date.now(), pcs:[{name:'Render', online:true, busy:false}], characters:[{name:'Mae', pics:[{id:'m1', view:'back', file:'h3deck/h3deck_m1.png'}, {id:'m2', view:'face', file:'h3deck/h3deck_m2.png'}]}, {name:'Flame girl', pics:[]}],
    models:[{key:'tri', name:'TriPRISM'}, {key:'mm', name:'H3 Reference'}], reels:[{id:'r1', name:'Breakfast', clips:[]}], done:{}};
  const br = await chromium.launch(), ctx = await br.newContext({viewport:{width:390, height:844}}), page = await ctx.newPage();
  page.on('pageerror', e => { console.log('PAGE ERROR', e.message); fails++; });
  await ctx.route(MAIN + '/**', rt => rt.abort());
  await ctx.route(RENDER + '/**', async rt => { const u = new URL(rt.request().url()), p = u.pathname, H = {'Access-Control-Allow-Origin':'*'};
    if(p==='/renderdeck/progress') return rt.fulfill({status:200, headers:H, contentType:'application/json', body:JSON.stringify(PROG)});
    if(p==='/system_stats') return rt.fulfill({status:200, headers:H, contentType:'application/json', body:'{}'});
    if(p==='/view' && u.searchParams.get('subfolder')==='Claude'){ const f = FILES[u.searchParams.get('filename')]; return f ? rt.fulfill({status:200, headers:H, body:JSON.stringify(f)}) : rt.fulfill({status:404, headers:H, body:''}); }
    if(p==='/view') return rt.fulfill({status:200, headers:H, contentType:'video/webm', body:process.env.CLIP && fs.existsSync(process.env.CLIP) ? fs.readFileSync(process.env.CLIP) : ''});
    if(p==='/upload/image'){ const b = rt.request().postDataBuffer().toString('latin1'); const name = /filename="([^"]+)"/.exec(b)[1];
      const s = b.indexOf('\r\n\r\n', b.indexOf('filename=')) + 4, e = b.indexOf('\r\n--', s); FILES[name] = JSON.parse(Buffer.from(b.slice(s, e), 'latin1').toString('utf8'));
      return rt.fulfill({status:200, headers:H, contentType:'application/json', body:JSON.stringify({name, subfolder:'Claude'})}); }
    return rt.fulfill({status:404, headers:H, body:''}); });
  await page.goto('http://localhost:8061/rd-ca7a819000b8/hub/');
  await page.waitForTimeout(1500);
  ok(await page.locator('.tile').count()===4, 'home has 4 tiles (Video, Image, Characters, Job board)');
  await page.click('.tile[data-b=video]');
  ok(await page.locator('.skill').count()===7, 'Video lists 7 skills');
  ok(await page.locator('.skill.soon').count()===6, '6 are coming soon');
  await page.click('.skill[data-k=shots]');
  ok(await page.locator('#reelSel option').count()===2, 'Reel is a dropdown of the reels (+ "Pick a reel…")');
  await page.selectOption('#reelSel', 'Breakfast');
  ok(await page.locator('.cast .none').count()===1, "Who's in it starts empty");
  await page.click('[data-pk="0"]');
  ok(await page.locator('.pick .face').count()===2, '＋ opens a grid of the Library characters');
  const th = await page.locator('.pick .face[data-n="Mae"] img').getAttribute('src');
  ok(/type=input&subfolder=h3deck&filename=h3deck_m2\.png/.test(th), "a character's thumbnail is her face picture on the PC (" + th + ')');
  await page.click('.pick .face[data-n="Mae"]');
  await page.click('[data-pk="0"]');
  ok(await page.locator('.pick').count()===0 && await page.locator('.cast .face[data-rmw="0"]').count()===1, "the grid folds away and the box shows who's in the shot");
  await page.fill('[data-act="0"]', 'Mae sits at the kitchen table eating a bowl of cereal.');
  await page.selectOption('[data-cam="0"]', 'Static medium shot at eye level.');
  await page.click('#addShot');
  ok(await page.locator('.face[data-rmw="1"]').count()===1, 'shot 2 copies who\'s in it');
  await page.click('[data-car="1"]');
  await page.fill('[data-act="1"]', 'She looks up and smiles.');
  await page.fill('#notes', 'Cosy morning light.');
  await page.click('#saveJob');
  await page.waitForTimeout(800);
  ok(await page.locator('.job .num').first().textContent()==='#1', 'saved as job #1 on the board');
  ok(FILES['jobs.json'] && FILES['jobs.json'].jobs.length===1 && FILES['jobs.json'].jobs[0].n===1, 'jobs.json written to the PC');
  ok(FILES['jobs.json'].jobs[0].shots[1].carry===true && FILES['jobs.json'].jobs[0].auto===true, 'job keeps the carry-on and Claude-picks settings');
  ok(await page.locator('.st.new').count()===1, 'status: Not started');
  // a Claude chat edits jobs.json (newer mt wins)
  const j = FILES['jobs.json'].jobs[0]; FILES['jobs.json'] = {v:1, jobs:[Object.assign({}, j, {claudeNote:'TriPRISM, 2 options, light carry-on.', mt:Date.now() + 5000})], gone:[]};
  await page.evaluate(() => HUB.sync());
  await page.waitForTimeout(300);
  ok(await page.locator('.note').count()===1 && /TriPRISM/.test(await page.locator('.note').textContent()), 'Claude\'s note from jobs.json shows in the job');
  // ▶ Render now: shot 1 goes, the ➕ shot waits
  await page.click('[data-run]');
  await page.waitForTimeout(800);
  const ib = FILES['inbox.json']; ok(ib && ib.reqs.length===1 && ib.reqs[0].op==='new' && ib.reqs[0].job===1, 'shot 1 sent to Reel\'s inbox as op new, tagged job 1');
  ok(ib.reqs[0].words==='Mae sits at the kitchen table eating a bowl of cereal. Static medium shot at eye level.' && ib.reqs[0].who[0]==='Mae' && ib.reqs[0].reel==='Breakfast', 'words = action + camera; who and reel set');
  ok(JSON.stringify(ib.reqs[0].refs)==='{"Mae":["full","face"]}', '🎯 a medium shot sends her full body + face pictures (' + JSON.stringify(ib.reqs[0].refs) + ')');
  ok(JSON.stringify(await page.evaluate(() => [HUB.viewsFor({camera:'Close-up on her face.'}), HUB.viewsFor({camera:'Handheld, following from behind.', action:'She runs.'}), HUB.viewsFor({camera:'Handheld, following from behind.', action:'She turns around and waves.'})]))==='[["face"],["back","full"],["back","full","face"]]', '🎯 close-up = face; from behind = back + full body; turning around adds her face');
  const q1 = ib.reqs[0].id;
  // Reel takes it: one option rendering
  const st = FILES['state.json']; st.done[q1] = {state:'sent', reel:'Breakfast', reelId:'r1', clip:1, clipId:'c1', takes:['t1', 't2']};
  st.reels[0].clips = [{n:1, id:'c1', words:'…', pick:'t1', takes:[{id:'t1', state:'working', pct:40, left:'2 min', pc:'Render'}, {id:'t2', state:'working', pct:0, left:'5 min'}]}];
  await page.evaluate(() => HUB.poll()); await page.waitForTimeout(300);
  ok(await page.locator('.vid.wip').count()===2 && /40%/.test(await page.locator('.vid.wip').first().textContent()), 'board shows two WIP videos with %');
  ok(await page.locator('.st.sent').count()===1, 'status: Rendering');
  // 📶 live steps: the take lists its ComfyUI job ids; the board asks the PC for the running step every 2 s and updates in place
  st.reels[0].clips[0].takes[0].pids = ['p-a']; await page.evaluate(() => HUB.poll()); await page.waitForTimeout(300);
  PROG = {progress:1, prompt_id:'p-a', value:7, max:20}; await page.evaluate(() => HUB.progTick());
  const w1 = page.locator('.vid.wip').first(); ok(/Step 7\/20/.test(await w1.textContent()) && /40% of the video/.test(await w1.textContent()), '📶 shows the running step (' + await w1.textContent() + ')');
  ok(await w1.locator('.bar i').evaluate(e => e.style.width)==='35%', '📶 the bar follows the steps');
  PROG.value = 8; await page.evaluate(() => HUB.progTick()); ok(/Step 8\/20/.test(await w1.textContent()), '📶 the next step comes in without waiting for Reel');
  ok(!/Step/.test(await page.locator('.vid.wip').nth(1).textContent()), "📶 the other take (not running) keeps its plain %");
  PROG = {progress:1, prompt_id:null, value:0, max:0}; await page.evaluate(() => HUB.progTick()); ok(!/Step/.test(await w1.textContent()) && /40%/.test(await w1.textContent()), '📶 between jobs it goes back to the %');
  ok(FILES['inbox.json'].reqs.length===1, 'carry-on waits for shot 1');
  st.reels[0].clips[0].takes = [{id:'t1', state:'done', pct:100, file:'Comfy_UI_Output/Output_Render/H3Deck/h3_x/a.mp4', secs:5}, {id:'t2', state:'working', pct:60}];
  await page.evaluate(() => HUB.poll()); await page.waitForTimeout(500);
  const ib2 = FILES['inbox.json'].reqs; ok(ib2.length===2 && ib2[1].op==='next' && ib2[1].after===1 && ib2[1].words==='She looks up and smiles.', 'shot 2 goes as op next after clip 1 once its pick is done');
  await page.click('.vid[data-play]'); const src = await page.locator('.ov video').getAttribute('src'); await page.click('.ov .x');
  ok(/\/view\?filename=a\.mp4&subfolder=Output_Render%2FH3Deck%2Fh3_x&type=output/.test(src), 'finished video plays from the PC (' + src + ')');
  await page.click('.vid[data-play]'); ok(await page.locator('.ov video').count()===1, 'tapping a video opens it'); await page.click('.ov .x');
  if(process.env.CLIP){ await page.waitForTimeout(2500); ok(await page.locator('.vid[data-play] img').count() >= 1, 'a finished video shows a frame from it (thumbnail grabbed)'); }
  // a Claude request tagged job 1 shows up too
  FILES['inbox.json'].reqs.push({id:'c-1', job:1, op:'upscale', at:new Date().toISOString()});
  st.done[ib2[1].id] = {state:'sent', reel:'Breakfast', reelId:'r1', clip:2, clipId:'c2', takes:['t3']}; st.done['c-1'] = {state:'sent', reel:'Breakfast', reelId:'r1', clip:1, clipId:'c1', takes:['t4']};
  st.reels[0].clips.push({n:2, id:'c2', pick:'t3', takes:[{id:'t3', state:'done', file:'Comfy_UI_Output/Output_Main/H3Deck/h3_y/b.mp4'}]});
  st.reels[0].clips[0].takes.push({id:'t4', state:'working', pct:10, up:true, by:'claude'});
  st.reels[0].clips[0].takes[1].state = 'done'; st.reels[0].clips[0].takes[1].file = 'Comfy_UI_Output/Output_Render/H3Deck/h3_x/c.mp4';
  await page.evaluate(() => HUB.poll()); await page.waitForTimeout(300);
  ok(FILES['inbox.json'].reqs.filter(q => q.shot===2).length===1, 'shot 2 sent only once');
  ok(await page.locator('.job .vid').count()===4, 'job shows all 4 videos incl. Claude\'s upscale (' + await page.locator('.job .vid').count() + ')');
  st.reels[0].clips[0].takes[2].state = 'done'; st.reels[0].clips[0].takes[2].file = 'Comfy_UI_Output/Output_Render/H3Deck/h3_z/d.mp4';
  await page.evaluate(() => HUB.poll()); await page.waitForTimeout(300);
  ok(await page.locator('.st.done').count()===1, 'all finished → Rendered (in Done)');
  // second job → 🤖 For Claude
  await page.click('#mk'); await page.click('#reelNew'); await page.fill('#reel', 'Flight'); await page.fill('[data-act="0"]', 'Flame girl flies across the city.'); await page.click('#saveJob'); await page.waitForTimeout(500);
  ok(FILES['jobs.json'].jobs.some(x => x.n===2), 'job #2 numbered and saved');
  await page.click('[data-cl]'); await page.waitForTimeout(500);
  ok(FILES['jobs.json'].jobs.find(x => x.n===2).status==='claude', 'job #2 marked for Claude in jobs.json');
  ok(await page.locator('.st.claude').count()===1, 'board shows 🤖 For Claude');
  await page.click('#back'); await page.waitForTimeout(200);
  ok(/1/.test(await page.locator('.tile .badge').textContent()), 'home Job board tile counts open jobs');
  await br.close(); srv.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
