// Render only (Jordan 2026-12-24: "remove everything regarding this on Main and we just move everything to Render"): with both PCs saved
// on the phone, every page drops Main, never calls it, and a take Main made or left unfinished moves to Render.
// Run: NODE_PATH=$(npm root -g) node reel-5b1e7c94d2a0/tests/t_onepc.js   (from the repo root)
const { chromium } = require('playwright');
const path = require('path'), http = require('http'), fs = require('fs');
const R = 'https://jordo-desktop.tailadee9a.ts.net', M = 'https://jordo-main.tailadee9a.ts.net';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if(!c) fails++; };
const PAGES = ['rd-ca7a819000b8/', 'rd-ca7a819000b8/ph3/', 'rd-ca7a819000b8/mocap/', 'rd-ca7a819000b8/rig/', 'rd-ca7a819000b8/hub/', 'cc-4a2d87b53451/', 'pose-2ae5a445be03/',
  'h3-a875336252cb/', 'h3-a875336252cb/keys/', 'h3-a875336252cb/touchup/', 'h3-a875336252cb/film/', 'reel-5b1e7c94d2a0/'];
(async () => {
  const root = path.join(__dirname, '..', '..'), srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    fs.readFile(f, (e, b) => { if(e){ r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type':/\.html$/.test(f) ? 'text/html' : /\.js$/.test(f) ? 'text/javascript' : 'application/octet-stream'}); r.end(b); }); }).listen(8131);
  const br = await chromium.launch();
  await Promise.all(PAGES.map(async p => { for(const saved of [true, false]){
    const ctx = await br.newContext({viewport:{width:390, height:844}, serviceWorkers:'block'}), page = await ctx.newPage(), hits = {r:0, m:0}, errs = [];
    page.on('pageerror', e => errs.push(e.message));
    await ctx.route(u => u.hostname!=='localhost', rt => { const u = rt.request().url(); if(u.startsWith(M)) hits.m++; if(u.startsWith(R)) hits.r++;
      return u.startsWith(R) ? rt.fulfill({status:200, contentType:'application/json', headers:{'Access-Control-Allow-Origin':'*'}, body:'{}'}) : rt.abort(); });
    await ctx.addInitScript(([R, M, saved]) => { window.ONE_PC = true; if(!saved || localStorage.getItem('seeded')) return; localStorage.setItem('seeded', '1');
      const pcs = [{name:'Render', url:R, on:true, speed:1}, {name:'Main', url:M, on:true, speed:1.26}];
      const deck = {pcs, f:{where:M}, takes:[{id:'t1', pc:M, state:'done', dir:'H3Deck/h3_a', final:{filename:'a.mp4', subfolder:'Output_Main/H3Deck/h3_a', type:'output'}, pieces:[]},
        {id:'t2', pc:M, state:'working', dir:'H3Deck/h3_b', pieces:[{state:'queued', pid:'x'}]}]};
      localStorage.setItem('h3deck', JSON.stringify(deck)); localStorage.setItem('h3reel_engine', JSON.stringify(deck)); localStorage.setItem('rdhub', JSON.stringify({pcs}));
      localStorage.setItem('render-deck-v1', JSON.stringify({servers:pcs, server:M, pcOff:[M], prompt:'', blocks:[{id:1, type:'model', on:true, ckpt:''}, {id:2, type:'sampler', on:true, size:1024, shape:'square', steps:25, cfg:6, sampler:'euler', scheduler:'normal', seed:1}], gallery:[], nextId:3})); }, [R, M, saved]);
    await page.goto('http://localhost:8131/' + p); await page.waitForTimeout(6000);
    const tag = p + (saved ? ' (both PCs saved)' : ' (new phone)');
    ok(hits.m===0, tag + ': Main is never called (' + hits.m + ')');
    const own = errs.filter(e => /notGone|ONE_PC|before initialization|DEFAULT_PCS|KNOWN/.test(e)); ok(!own.length, tag + ': no list errors ' + own.join(' | '));
    if(errs.length) console.log('  note, page errors with the empty fake PC: ' + [...new Set(errs)].slice(0, 2).join(' | '));
    if(saved && p==='h3-a875336252cb/'){ const o = await page.evaluate(() => ({pcs:S.pcs.map(x => x.name), t:S.takes.map(t => [t.id, t.pc, t.state]), w:S.f.where}));
      ok(o.pcs.join()==='Render' && o.w==='both' && o.t.every(t => t[1]===R) && o.t.find(t => t[0]==='t1')[2]==='done' && o.t.find(t => t[0]==='t2')[2]==='failed', 'H3 takes: ' + JSON.stringify(o)); }
    if(saved && p==='rd-ca7a819000b8/'){ const o = await page.evaluate(() => ({s:S.servers.map(x => x.url), v:S.server, off:S.pcOff})); ok(o.s.join()===R && o.v===R && !o.off.length, 'Render Deck: ' + JSON.stringify(o)); }
    await ctx.close(); } }));
  await br.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
