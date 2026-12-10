'use strict';
/* Paycheck (v2, Jordan 2026-11-29): two tabs and a keypad, nothing else.
   Money: your bank balance (typed) minus this pay period's bills that haven't come out yet = what's left until payday,
   sorted into your own categories. Bills: grouped by payday. Bills never take money themselves: the date says whether
   one should be out of the bank already, and the bank update lets you say "not yet". Every amount is in cents. */
const APP_VERSION = 2;
const KEY = 'paycheck';
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- money and dates ---------- */
const toC = v => { const n = parseFloat(String(v).replace(/[^0-9.]/g, '')); return isFinite(n) && n > 0 ? Math.round(n * 100) : 0; };
const dollars = c => (Math.max(0, c) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const m = c => '$' + dollars(c);
const mSplit = c => { const s = dollars(c), i = s.lastIndexOf('.'); return `$${s.slice(0, i)}<span class="c">${s.slice(i)}</span>`; };
const showCents = c => c % 100 ? m(c) : '$' + (c / 100).toLocaleString();
const isoOf = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const today = () => isoOf(new Date());
const isoAdd = (d, n) => { const x = new Date(d + 'T12:00'); x.setDate(x.getDate() + n); return isoOf(x); };
const days = (a, b) => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 864e5);
const dayTxt = d => new Date(d + 'T12:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const wkTxt = d => new Date(d + 'T12:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const ISO = /^\d{4}-\d\d-\d\d$/;

/* ---------- saved data ---------- */
// bank: last typed balance, less spends since · pay: {next, every} · bills: monthly {id,name,amt,due,from,until} · once: {id,name,amt,date}
// cats: your categories {id,name,amt} · out: {'billId@date': true|false} when you said a bill did or didn't come out
// landed: the payday whose paycheck already landed early · spends: [{id,t,amt,cat,took}] · favorites: [{id,name,cents}]
// paid: {'billId@date': cents} taken off the bank when you tapped a bill out, so tapping it back puts exactly that back
// Older fields (goals, adv, cleared, cushion, ...) ride along untouched so a backup never loses anything.
const blank = () => ({ v: 1, bank: null, bankAt: null, pay: null, bills: [], once: [], cats: [], out: {}, paid: {}, landed: null, spends: [], favorites: [] });
function fix(s) {
  const c = n => Math.max(0, Math.round(Number(n) || 0));
  if (!s || typeof s !== 'object') return blank();
  const b = Object.assign({}, s, blank());
  b.bank = s.bank == null ? null : c(s.bank); b.bankAt = typeof s.bankAt === 'string' ? s.bankAt : null;
  if (s.pay && ISO.test(s.pay.next)) b.pay = Object.assign({}, s.pay, { next: s.pay.next, every: +s.pay.every === 7 ? 7 : 14 });
  b.bills = (Array.isArray(s.bills) ? s.bills : []).filter(x => x && x.id).map(x => Object.assign({}, x, { id: String(x.id), name: String(x.name || 'Bill').slice(0, 40), amt: c(x.amt), due: x.due >= 1 && x.due <= 31 ? Math.round(x.due) : 1, until: /^\d{4}-\d\d$/.test(x.until) ? x.until : null, from: /^\d{4}-\d\d$/.test(x.from) ? x.from : null }));
  // later: a bill with no start date yet. It shows under "Starts later" and counts nowhere until it gets a first month.
  b.bills.forEach(x => { x.later = !!x.later && !x.from; });
  // One-time adds, so a bill deleted later doesn't come back.
  b.added = Array.isArray(s.added) ? s.added.map(String) : [];
  if (!b.added.includes('loan')) { b.added.push('loan');
    if (!b.bills.some(x => x.id === 'b_loan')) b.bills.push({ id: 'b_loan', name: 'Student loan', amt: 9800, due: 1, until: null, from: null, later: true }); }
  b.once = (Array.isArray(s.once) ? s.once : []).filter(x => x && x.id && ISO.test(x.date)).map(x => ({ id: String(x.id), name: String(x.name || 'Bill').slice(0, 40), amt: c(x.amt), date: x.date }));
  // first time on v2: the old cushion becomes a category, so that money stays put
  b.cats = Array.isArray(s.cats) ? s.cats.filter(x => x && x.id).map(x => ({ id: String(x.id), name: String(x.name || 'Category').slice(0, 30), amt: c(x.amt) }))
    : c(s.cushion) ? [{ id: uid(), name: 'Cushion', amt: c(s.cushion) }] : [];
  b.out = s.out && typeof s.out === 'object' ? s.out : {};
  b.paid = {}; if (s.paid && typeof s.paid === 'object') for (const k in s.paid) { const v = c(s.paid[k]); if (v) b.paid[k] = v; }
  b.landed = ISO.test(s.landed) ? s.landed : null;
  b.spends = (Array.isArray(s.spends) ? s.spends : []).filter(x => x && x.amt > 0).slice(-300).map(x => ({ id: String(x.id || uid()), t: Number(x.t) || Date.now(), amt: c(x.amt), cat: String(x.cat || ''), took: c(x.took) }));
  b.favorites = (Array.isArray(s.favorites) ? s.favorites : []).filter(f => f && f.cents > 0).slice(0, 3).map(f => ({ id: String(f.id || uid()), name: String(f.name || '').slice(0, 24), cents: c(f.cents) }));
  return b;
}
function load() { try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.v === 1) return fix(s); } catch (e) {} return blank(); }
let state = load();
function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { toast("Couldn't save on this phone"); } }

/* ---------- pay periods and bills on the calendar ---------- */
// A pay period runs from a payday to the day before the next. Payday itself starts the new one.
function calEnd() { const P = state.pay; if (!P) return null; let n = P.next; const t = today(); while (n <= t) n = isoAdd(n, P.every); return n; }
function period() {
  const end = calEnd(); if (!end) return null;
  const ev = state.pay.every, early = state.landed === end;   // a paycheck that landed early moves you into the next period now
  return { start: isoAdd(end, -ev), end: early ? isoAdd(end, ev) : end, payday: end, early, every: ev };
}
const activeIn = (b, mk) => !b.later && (!b.until || mk <= b.until) && (!b.from || mk >= b.from);
function occ(from, to) {   // every bill dated from `from` up to (not including) `to`
  const out = [], f = new Date(from + 'T12:00');
  for (let k = 0; k < 3; k++) {
    const y = f.getFullYear(), mo = f.getMonth() + k, last = new Date(y, mo + 1, 0).getDate();
    for (const b of state.bills) {
      const d = isoOf(new Date(y, mo, Math.min(b.due, last)));
      if (b.amt && d >= from && d < to && activeIn(b, d.slice(0, 7))) out.push({ key: b.id + '@' + d, id: b.id, kind: 'bill', name: b.name, amt: b.amt, d });
    }
  }
  for (const o of state.once) if (o.amt && o.date >= from && o.date < to) out.push({ key: o.id + '@' + o.date, id: o.id, kind: 'once', name: o.name, amt: o.amt, d: o.date });
  return out.sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : a.name.localeCompare(b.name));
}
// Out of the bank already? What you said wins; otherwise a bill dated before today is out and one dated today or later isn't.
const isOut = o => o.key in state.out ? !!state.out[o.key] : o.d < today();

/* ---------- what's left ---------- */
function money() {
  const P = period(); if (!P || state.bank == null) return null;
  const coming = occ(P.start, P.end).filter(o => !isOut(o)), comingAmt = coming.reduce((a, o) => a + o.amt, 0);
  const left = Math.max(0, state.bank - comingAmt), sorted = state.cats.reduce((a, x) => a + x.amt, 0);
  return { P, coming, comingAmt, left, short: Math.max(0, comingAmt - state.bank), sorted, free: Math.max(0, left - sorted) };
}
// Categories never hold more than is left: if what's left drops below them, the last ones give it back first.
function fitCats() {
  const Z = money(); if (!Z) return false;
  let over = Z.sorted - Z.left, changed = false;
  for (let i = state.cats.length - 1; i >= 0 && over > 0; i--) { const t = Math.min(state.cats[i].amt, over); if (t) { state.cats[i].amt -= t; over -= t; changed = true; } }
  return changed;
}
const catOf = id => state.cats.find(x => x.id === id);

/* ---------- screens ---------- */
let tab = 'home';
function render() {
  if (fitCats()) save();
  $('dateLabel').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  if (tab === 'bills') { $('homeList').innerHTML = billsTop(); $('townList').innerHTML = billsAll(); }
  else { $('homeList').innerHTML = heroCard(); $('townList').innerHTML = catsHTML() + spentList(); }
}
function heroCard() {
  if (!state.pay) return `<div class="vl-hero pp-panel mh-have"><div class="mh-cu"><span class="vl-k">Let's set up</span><span class="vl-sub">Add your next payday in Settings, then your bills in the Bills tab.</span></div><div class="pc-row"><button class="big" data-go="settings">Open Settings</button></div></div>`;
  if (state.bank == null) return `<div class="vl-hero pp-panel mh-have"><div class="mh-cu"><span class="vl-k">What's in your bank?</span><span class="vl-sub">Check your bank app and type what you see. This tab takes out the bills still coming before payday.</span></div><div class="pc-row"><button class="big" data-act="bank">Type my bank balance</button></div></div>`;
  const Z = money(), ago = state.bankAt ? Math.floor((Date.now() - new Date(state.bankAt)) / 36e5) : 0;
  const agoTxt = ago < 1 ? 'just now' : ago < 24 ? `${ago} hour${ago === 1 ? '' : 's'} ago` : `${Math.floor(ago / 24)} day${ago < 48 ? '' : 's'} ago`;
  const fill = Z.left > 0 ? Math.min(1, Z.free / Z.left) : 0; // share of what's left that isn't sorted yet
  return `<div class="vl-hero pp-panel mh-have"><div class="mh-cu"><span class="vl-k">Free to spend until payday <small>${wkTxt(Z.P.end)}</small></span>`
    + `<span class="vl-total num">${mSplit(Z.free)}</span><span class="mh-bar" aria-hidden="true"><i style="width:${(fill * 100).toFixed(1)}%"></i></span>`
    + `<div class="pc-mini pc-mini2"><div>In your bank<b class="num">${m(state.bank)}</b></div><div>Bills still coming<b class="num">${m(Z.comingAmt)}</b></div></div>`
    + (Z.short ? `<span class="pc-old">Bills still coming need ${m(Z.short)} more than your bank has. Nothing here is safe to spend yet.</span>` : '')
    + (Z.P.early ? `<span class="pc-since">Your ${dayTxt(Z.P.payday)} paycheck is in, so this runs to ${dayTxt(Z.P.end)}.</span>` : '')
    + `<span class="${ago >= 48 ? 'pc-old' : 'pc-since'}">Bank updated ${agoTxt}${ago >= 48 ? '. Update it so this stays right' : ''}</span>`
    + `</div><div class="pc-row"><button class="big" data-act="bank">Update bank balance</button></div></div>`;
}
function catsHTML() {
  const Z = money(); if (!Z) return '';
  let h = `<div class="pp-sec pp-sec-home"><h3 class="pp-h2">Sorted <small class="pc-hs">${m(Z.sorted)} of ${m(Z.left)}</small></h3></div><div class="pp-panel pc-list pc-cats-list">`;
  h += state.cats.map(x => `<div class="pc-li"><button class="grow link pc-catb" data-act="spendcat" data-id="${x.id}" aria-label="Spend from ${esc(x.name)}"><b>${esc(x.name)}</b><small>Tap to spend from it</small></button><span class="num">${m(x.amt)}</span><button class="vl-pay" data-act="editcat" data-id="${x.id}">Edit</button></div>`).join('');
  h += `<div class="pc-li pc-free"><span class="grow"><b>Not sorted yet</b><small>The Spend button takes from here first</small></span><span class="num">${m(Z.free)}</span></div>`;
  return h + `</div><button class="pp-big alt pp-add" data-act="newcat">＋ Add a category</button>`;
}
function spentList() {
  const Z = money(); if (!Z) return '';
  const from = new Date(Z.P.start + 'T00:00').getTime(), L = state.spends.filter(x => x.t >= from); if (!L.length) return '';
  return `<div class="pp-sec pp-sec-home"><h3 class="pp-h2">Spent this pay period <small class="pc-hs">${m(L.reduce((a, x) => a + x.amt, 0))}</small></h3></div><div class="pp-panel pc-list pc-today">`
    + [...L].reverse().slice(0, 30).map(x => `<div class="pc-li"><span class="grow"><b>${esc(x.cat && catOf(x.cat) ? catOf(x.cat).name : x.name || 'Spent')}</b><small>${new Date(x.t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} ${new Date(x.t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</small></span><span class="num">${m(x.amt)}</span><button class="vl-pay undo" data-act="unspend" data-id="${x.id}">Undo</button></div>`).join('') + `</div>`;
}
function billsTop() {
  const P = period();
  if (!P) return `<div class="vl-hero pp-panel mh-have bs-bills"><div class="mh-cu"><span class="vl-k">Bills</span><span class="vl-sub">Add your next payday in Settings and your bills get grouped by payday.</span></div><div class="pc-row"><button class="big" data-go="settings">Open Settings</button></div></div>`;
  const L = occ(P.start, P.end), out = L.filter(isOut), all = L.reduce((a, o) => a + o.amt, 0), outAmt = out.reduce((a, o) => a + o.amt, 0);
  return `<div class="vl-hero pp-panel mh-have bs-bills"><div class="mh-cu"><span class="vl-k">Bills this pay period <small>to ${dayTxt(isoAdd(P.end, -1))}</small></span><span class="vl-total num">${mSplit(all)}</span>`
    + `<span class="mh-bar" aria-hidden="true"><i style="width:${(all ? outAmt / all * 100 : 0).toFixed(1)}%"></i></span><span class="vl-sub">${out.length} of ${L.length} out already · ${m(all - outAmt)} still coming</span></div></div>`;
}
function billsAll() {
  const P = period(); let h = '';
  if (P) {
    const t = today(); let s = P.start;
    for (let k = 0; k < 3; k++) {
      const e = isoAdd(s, P.every), L = occ(s, e), tot = L.reduce((a, o) => a + o.amt, 0);
      const now = s <= t && t < e;
      h += `<div class="pp-sec pp-sec-home"><h3 class="pp-h2">${now ? 'Now: ' : ''}Payday ${dayTxt(s)} <small class="pc-hs">${m(tot)} · to ${dayTxt(isoAdd(e, -1))}</small></h3></div><div class="pp-panel pc-list">`
        + (L.length ? L.map(o => { const out = isOut(o), past = o.d <= t;
          return `<div class="pc-li${out ? ' done' : ''}"><button class="grow link pc-catb" data-act="${o.kind === 'once' ? 'editonce' : 'editbill'}" data-id="${o.id}"><b>${esc(o.name)}</b><small>${wkTxt(o.d)}${o.kind === 'once' ? ' · just once' : ''}</small></button><span class="num">${m(o.amt)}</span>`
            + `<button class="vl-pay${out ? ' undo' : ''}" data-act="outflip" data-k="${esc(o.key)}" aria-label="${esc(o.name)}: ${out ? 'came out. Tap if it has not' : past ? 'not out yet. Tap if it came out' : 'coming. Tap if you paid it early'}">${out ? 'Out ✓' : past ? 'Not yet' : 'Paid early?'}</button></div>`; }).join('')
          : `<div class="pc-li"><span class="grow">No bills this pay period</span></div>`) + `</div>`;
      s = e;
    }
  }
  const W = state.bills.filter(b => b.later);
  if (W.length) h += `<div class="pp-sec pp-sec-home"><h3 class="pp-h2">Starts later <small class="pc-hs">not counted yet</small></h3></div><div class="pp-panel pc-list">`
    + W.map(b => `<div class="pc-li"><button class="grow link pc-catb" data-act="editbill" data-id="${b.id}"><b>${esc(b.name)}</b><small>Tap to set the first month</small></button><span class="num">${m(b.amt)}</span></div>`).join('') + `</div>`;
  return h + `<button class="pp-big alt pp-add" data-act="newbill">＋ Add a bill</button>`;
}

// Tapping a bill out takes it off the bank, so the bank number matches your bank app without retyping it.
// What's left doesn't move: the bill stops counting as "still coming" by the same amount. Tapping it back puts the
// same amount back. A bill that counts as out only because its date passed never touched the bank, so nothing comes back.
function markOut(o, out) {
  let took = 0, back = 0;
  if (out) { if (state.bank != null && !(o.key in state.paid)) { took = Math.min(state.bank, o.amt); state.bank -= took; if (took) state.paid[o.key] = took; } }
  else if (o.key in state.paid) { back = state.paid[o.key]; delete state.paid[o.key]; if (state.bank != null) state.bank += back; }
  state.out[o.key] = out; fitCats(); save(); render();
  toast(out ? `${o.name} paid ✓` + (took ? ` · ${m(took)} off your bank` : '') : `${o.name} not out yet` + (back ? ` · ${m(back)} back in your bank` : `: it's counted as still coming`));
}

/* ---------- bank update ---------- */
let bankAns = {};
function askList() {   // bills this pay period dated today or before, and the paycheck if payday is close
  const P = period(); if (!P) return [];
  const t = today(), out = [];
  const soon = days(t, P.payday);
  if (soon <= 4) out.push({ key: 'pay', name: 'Your paycheck', say: `payday is ${wkTxt(P.payday)}. Already in your bank?`, def: P.early });
  for (const o of occ(P.start, P.end)) if (o.d <= t) out.push({ key: o.key, name: o.name, amt: o.amt, say: o.d === t ? 'due today' : 'was due ' + dayTxt(o.d), def: isOut(o) });
  return out;
}
function openBank() {
  const list = askList(); bankAns = {}; list.forEach(x => bankAns[x.key] = x.def);
  $('bankAmt').value = '';
  $('bankAsk').innerHTML = list.length ? `<div class="pc-ask"><h3>Has this come out yet?</h3>${list.map(x => `<div class="pc-li"><span class="grow"><b>${esc(x.name)}</b><small>${x.say}</small></span>${x.amt ? `<span class="num">${m(x.amt)}</span>` : ''}<span class="pc-yn" data-key="${esc(x.key)}"><button type="button" data-yn="1">Yes</button><button type="button" data-yn="0">Not yet</button></span></div>`).join('')}</div>` : '';
  ynSync(); bankPrev(); showAsk('bankBox'); setTimeout(() => $('bankAmt').focus(), 60);
}
function ynSync() { document.querySelectorAll('#bankAsk .pc-yn').forEach(s => s.querySelectorAll('button').forEach(b => b.classList.toggle('on', (b.dataset.yn === '1') === !!bankAns[s.dataset.key]))); }
function applyAnswers(S) {
  const P = period();
  for (const k in bankAns) { if (k === 'pay') S.landed = bankAns[k] ? P.payday : null; else S.out[k] = !!bankAns[k]; }
  // forget answers about bills more than two months back
  const old = isoAdd(today(), -62); for (const k in S.out) if (k.split('@')[1] < old) delete S.out[k];
  for (const k in S.paid) if (k.split('@')[1] < old) delete S.paid[k];
}
function bankPrev() {
  const v = $('bankAmt').value.trim(); if (v === '') { $('bankPrev').innerHTML = ''; $('bankGo').disabled = true; return; }
  $('bankGo').disabled = false;
  const keep = state; state = fix(JSON.parse(JSON.stringify(keep))); applyAnswers(state); state.bank = toC(v); const Z = money(); state = keep;
  $('bankPrev').innerHTML = Z ? (Z.short ? `Bills still coming need <b>${m(Z.short)}</b> more than that.` : `That leaves <b>${m(Z.left)}</b> until payday ${wkTxt(Z.P.end)}.`) : '';
}
function bankGo() {
  const v = $('bankAmt').value.trim(); if (v === '') return;
  applyAnswers(state); state.bank = toC(v); state.bankAt = new Date().toISOString(); state.paid = {}; fitCats(); save(); hideAsk(); render();   // a typed balance is the truth: older taps have nothing to give back
  const Z = money(); toast(Z ? `${m(Z.left)} left until payday` : 'Saved ✓');
}

/* ---------- spend: the main app's keypad, wheels and all ---------- */
const PK_ROW = 50, PK_R = PK_ROW / 2 / Math.tan(Math.PI / 10);   // ten faces around a drum, 50px apart
const lessMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let wheels = [], pickVal = 0, spendFrom = '', favEdit = false, favAdd = null, favAt = 0, spendClose = 0;
const FAV_MAX = 3;
const kpOpen = () => document.documentElement.classList.contains('kp-on');
function roomFor(cat) { const Z = money(); if (!Z) return 0; const x = cat && catOf(cat); return x ? x.amt : Z.free; }
function openSpend(cat) {
  if (state.bank == null || !state.pay) return state.pay ? openBank() : showView('settings');
  clearTimeout(spendClose); spendFrom = cat && catOf(cat) ? cat : ''; pickVal = 0; favEdit = false; favAdd = null;
  wheelsTo(0, false); pickChanged();
  document.documentElement.classList.add('kp-on'); setTimeout(() => $('packGo').focus({ preventScroll: true }), 30);
}
function closeSpend() { clearTimeout(spendClose); document.documentElement.classList.remove('kp-on'); favAdd = null; favEdit = false; }
const wheelsVal = () => wheels.reduce((s, w) => s * 10 + (w.goal != null ? w.goal : w.digit), 0);
function wheelTurned(w) { if (w.goal == null) pickVal = wheelsVal(); pickChanged(); }
// Like a cash register there's no point: digits come in from the right, so 1, 2, 3 is $1.23 and 4, 5, 00 is $45.00.
function pickKey(k) {
  let v = pickVal;
  if (k === 'del') v = Math.floor(v / 10);
  else for (const ch of k) { if (!v && ch === '0') continue; if (v >= 10000) return pickBump('The wheels go up to $999.99'); v = v * 10 + Number(ch); }
  pickVal = v; wheelsTo(v, true, 0); pickChanged();
}
function pickBump(msg) { const l = $('pickWheel'); l.classList.remove('bump'); void l.offsetWidth; l.classList.add('bump'); if (msg) toast(msg); }
function pickChanged() {
  const c = pickVal, room = roomFor(spendFrom), x = spendFrom && catOf(spendFrom);
  if (wheels.length) { wheels[0].el.classList.toggle('lead', c < 10000); wheels[1].el.classList.toggle('lead', c < 1000); }
  const Z = money(), total = Z ? Z.left : 0, a = Math.max(0, (x ? room : total) - c);
  const label = (x ? `${esc(x.name)} left` : 'Left until payday') + (c ? ' after this' : '');
  const s = dollars(a), i = s.lastIndexOf('.');
  $('kpToday').innerHTML = `<div class="kp-tl">${label}</div><div class="kp-tn num">$${s.slice(0, i)}<span class="c">${s.slice(i)}</span></div>`
    + (c && c > (x ? room : total) ? `<div class="kp-note">${x ? `That's more than ${esc(x.name)} has. The rest comes from what's not sorted.` : `That's more than is left before payday.`}</div>` : '');
  $('packGo').disabled = !c; $('packGo').textContent = c ? `Spend ${showCents(c)}` : 'Spend';
  $('pickSaid').textContent = c ? showCents(c) : '';
  renderFav();
}
// Turn the wheels to an amount in cents, the short way round each one. Typing turns them all at once; Clear one after another.
function wheelsTo(c, animate, stagger = 70) {
  const ds = String(Math.min(99999, Math.max(0, Math.round(c)))).padStart(5, '0').split('').map(Number);
  wheels.forEach((w, i) => {
    let d = (((ds[i] - w.digit) % 10) + 10) % 10; if (d > 5) d -= 10;
    w.stop(); w.goal = ds[i];
    if (!d && w.pos === Math.round(w.pos)) return;
    if (!animate || lessMotion()) w.set(ds[i]);
    else if (stagger) w.timer = setTimeout(() => w.spinTo(Math.round(w.pos) + d), i * stagger);
    else w.spinTo(Math.round(w.pos) + d);
  });
}
// After Spend: the band flashes, the amount floats up, and each wheel spins forward to land on 0, left to right.
const SPIN_MS = 1350;
function spendSpin(c) {
  const lock = $('pickWheel');
  lock.classList.remove('cash'); void lock.offsetWidth; lock.classList.add('cash'); setTimeout(() => lock.classList.remove('cash'), 950);
  const tag = document.createElement('div'); tag.className = 'paid'; tag.textContent = '−' + showCents(c); lock.appendChild(tag); setTimeout(() => tag.remove(), 1050);
  wheels.forEach((w, i) => { w.goal = 0; w.spinFor((Math.floor(w.pos / 10) + 2) * 10, 620 + i * 60, 60 + i * 85); });
}
function logSpend(c, name) {
  const x = spendFrom && catOf(spendFrom), took = x ? Math.min(x.amt, c) : 0;
  if (x) x.amt -= took;
  state.spends.push({ id: uid(), t: Date.now(), amt: c, cat: x ? x.id : '', took, name: name || '' }); if (state.spends.length > 300) state.spends.splice(0, state.spends.length - 300);
  state.bank = Math.max(0, state.bank - c); fitCats(); save(); render();
  const Z = money(); toast(`${showCents(c)}${x ? ' from ' + x.name : name ? ' · ' + name : ''} · ${m(x ? x.amt : Z ? Z.left : 0)} left`);
}
function packGo() {
  const c = pickVal; if (!c) return;
  logSpend(c); pickVal = 0; pickChanged(); $('packGo').disabled = true;
  if (lessMotion()) { wheelsTo(0, false); closeSpend(); return; }
  spendSpin(c); spendClose = setTimeout(closeSpend, SPIN_MS);
}
function unspend(id) {
  const x = state.spends.find(s => s.id === id); if (!x) return;
  state.spends = state.spends.filter(s => s !== x); state.bank += x.amt;
  const cat = x.cat && catOf(x.cat); if (cat) cat.amt += x.took;
  save(); render(); toast(`${m(x.amt)} back`);
}
// Favorites: up to three amounts you spend a lot. One tap spends it.
function renderFav() {
  const l = state.favorites; if (!l.length) favEdit = false;
  const h = `<div class="kp-fav-cap"><span>Favorites</span>${l.length && !favAdd ? `<button type="button" class="kp-fav-ed" data-fav-edit aria-pressed="${favEdit}">${favEdit ? 'Done' : 'Edit'}</button>` : ''}</div>`
    + (favAdd ? '<div class="kp-fav-form"><div class="kp-fav-in"><input id="favName" maxlength="24" placeholder="Name, e.g. Coffee" aria-label="Favorite name" autocomplete="off" enterkeyhint="next">'
        + `<input id="favAmt" type="number" inputmode="decimal" min="0" step="any" placeholder="$" aria-label="Favorite amount" enterkeyhint="done" value="${favAdd.c ? (favAdd.c / 100).toFixed(2) : ''}"></div>`
        + '<div class="kp-fav-go"><button type="button" class="kp-fav-no" data-fav-cancel>Cancel</button><button type="button" class="kp-fav-ok" data-fav-save>Save favorite</button></div></div>'
      : '<div class="kp-fav-row">' + l.map(f => favEdit
          ? `<button type="button" class="kp-fav-b del" data-fav="${esc(f.id)}" aria-label="Take ${esc(f.name)} off your favorites"><b>Remove</b><small>${esc(f.name)}</small></button>`
          : `<button type="button" class="kp-fav-b" data-fav="${esc(f.id)}" aria-label="Spend ${showCents(f.cents)} on ${esc(f.name)}"><b>${showCents(f.cents)}</b><small>${esc(f.name)}</small></button>`).join('')
        + (l.length < FAV_MAX && !favEdit ? '<button type="button" class="kp-fav-b kp-fav-add" data-fav-add aria-label="Add a favorite"><b>+</b><small>Add favorite</small></button>' : '') + '</div>');
  if (renderFav.h !== h) { renderFav.h = h; $('kpFav').innerHTML = h; }
}
function favSave() {
  const name = $('favName').value.trim(), c = Math.round(Math.abs(Number($('favAmt').value)) * 100);
  if (!name) { toast('Give it a name'); $('favName').focus(); return; }
  if (!(c > 0)) { toast('Type the amount'); $('favAmt').focus(); return; }
  state.favorites = state.favorites.concat([{ id: uid(), name, cents: c }]).slice(-FAV_MAX); save();
  favAdd = null; renderFav(); toast(`${name}, ${showCents(c)}, is a favorite now`);
}
$('kpFav').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.fav) {
    const f = state.favorites.find(x => x.id === b.dataset.fav); if (!f) return;
    if (!favEdit) { if (Date.now() - favAt < 700) return; favAt = Date.now(); logSpend(f.cents, f.name); pickChanged(); return; }   // a double tap spends once
    state.favorites = state.favorites.filter(x => x !== f); save(); renderFav(); toast(`Took ${f.name} off your favorites`); return;
  }
  if (b.hasAttribute('data-fav-save')) return favSave();
  if (b.hasAttribute('data-fav-edit')) favEdit = !favEdit;
  else if (b.hasAttribute('data-fav-add')) { favAdd = { c: pickVal }; favEdit = false; }
  else if (b.hasAttribute('data-fav-cancel')) favAdd = null;
  renderFav(); if (favAdd && $('favName')) $('favName').focus();
});
$('kpFav').addEventListener('keydown', e => {
  if (e.key !== 'Enter' || !e.target.matches('#favName, #favAmt')) return;
  e.preventDefault(); if (e.target.id === 'favName' && !$('favAmt').value) $('favAmt').focus(); else favSave();
});
// The wheels: drums of ten faces. A touch on the lock grabs the nearest wheel; flick it, or tap above or below for one notch.
wheels = [...document.querySelectorAll('#pickWheel .wheel')].map(el => {
  el.innerHTML = '<div class="drum">' + Array.from({ length: 10 }, (_, d) => `<div class="face" style="transform: rotateX(${-d * 36}deg) translateZ(${PK_R}px)">${d}</div>`).join('') + '</div><div class="shade"></div>';
  const drum = el.firstChild, w = { el, pos: 0, vel: 0, digit: 0, raf: 0, timer: 0, goal: null };
  const turn = p => { drum.style.transform = `translateZ(${-PK_R}px) rotateX(${p * 36}deg)`; };
  w.set = p => { w.pos = p; turn(p); const d = ((Math.round(p) % 10) + 10) % 10; if (d !== w.digit) { w.digit = d; el.setAttribute('aria-valuenow', d); wheelTurned(w); } };
  const settle = () => { w.pos = ((Math.round(w.pos) % 10) + 10) % 10; turn(w.pos); };
  w.stop = () => { clearTimeout(w.timer); cancelAnimationFrame(w.raf); };
  w.grab = () => { w.stop(); w.vel = 0; if (w.goal != null) { if (w.pos !== w.goal) w.set(w.goal); w.goal = null; } };
  w.spinTo = target => {
    w.stop();
    if (lessMotion()) { w.set(target); settle(); return; }
    const step = () => { const d = target - w.pos; if (Math.abs(d) < .003) { w.set(target); settle(); return; } w.set(w.pos + d * .28); w.raf = requestAnimationFrame(step); };
    w.raf = requestAnimationFrame(step);
  };
  w.spinFor = (target, ms, wait) => {
    w.stop(); const from = w.pos, ease = f => { const c = 1.4; return 1 + (c + 1) * Math.pow(f - 1, 3) + c * Math.pow(f - 1, 2); };
    w.timer = setTimeout(() => { const t0 = performance.now();
      const step = now => { const f = Math.min(1, (now - t0) / ms); if (f >= 1) { w.set(target); settle(); w.goal = null; return; } w.set(from + (target - from) * ease(f)); w.raf = requestAnimationFrame(step); };
      w.raf = requestAnimationFrame(step); }, wait);
  };
  w.fling = () => { w.stop(); const step = () => { if (Math.abs(w.vel) > .0016 && !lessMotion()) { w.set(w.pos + w.vel * 16); w.vel *= .935; w.raf = requestAnimationFrame(step); return; } w.spinTo(Math.round(w.pos)); }; w.raf = requestAnimationFrame(step); };
  el.addEventListener('keydown', e => {
    const k = { ArrowUp: 1, ArrowDown: -1 }[e.key];
    if (k) { e.preventDefault(); e.stopPropagation(); w.grab(); w.spinTo(Math.round(w.pos) + k); }
  });
  turn(0);
  return w;
});
{ const lock = $('pickWheel'), drags = new Map();
  const nearest = x => wheels.reduce((b, w) => { const r = w.el.getBoundingClientRect(), d = Math.abs(x - r.left - r.width / 2); return d < b.d ? { w, d } : b; }, { w: wheels[0], d: Infinity }).w;
  lock.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    const w = nearest(e.clientX); w.grab();
    try { lock.setPointerCapture(e.pointerId); } catch (err) {}
    drags.set(e.pointerId, { w, x: e.clientX, y: e.clientY, p: w.pos, t: performance.now(), ly: e.clientY, moved: 0 });
  });
  lock.addEventListener('pointermove', e => {
    const g = drags.get(e.pointerId); if (!g) return;
    const now = performance.now(), dt = Math.max(1, now - g.t);
    g.w.vel = .75 * g.w.vel + .25 * ((g.ly - e.clientY) / PK_ROW / dt);
    g.t = now; g.ly = e.clientY; g.moved = Math.max(g.moved, Math.abs(e.clientY - g.y) + Math.abs(e.clientX - g.x));
    g.w.set(g.p + (g.y - e.clientY) / PK_ROW);
  });
  lock.addEventListener('pointerup', e => {
    const g = drags.get(e.pointerId); if (!g) return; drags.delete(e.pointerId);
    const w = g.w;
    if (g.moved < 6) { const r = w.el.getBoundingClientRect(), y = e.clientY - r.top; w.spinTo(Math.round(w.pos) + (y < r.height / 2 - PK_ROW / 2 ? -1 : y > r.height / 2 + PK_ROW / 2 ? 1 : 0)); return; }
    if (performance.now() - g.t > 80) w.vel = 0;
    w.fling();
  });
  lock.addEventListener('pointercancel', e => { const g = drags.get(e.pointerId); if (!g) return; drags.delete(e.pointerId); g.w.spinTo(Math.round(g.w.pos)); });
  const hold = e => { if (e.cancelable) e.preventDefault(); };
  lock.addEventListener('touchstart', hold, { passive: false });
  lock.addEventListener('touchmove', hold, { passive: false });
  lock.addEventListener('wheel', e => { e.preventDefault(); const w = nearest(e.clientX); w.grab(); w.spinTo(Math.round(w.pos) + (e.deltaY > 0 ? 1 : -1)); }, { passive: false });
}

/* ---------- category dialog ---------- */
let catEdit = null;
function openCat(id) {
  const x = id && catOf(id), Z = money(); catEdit = x ? id : null;
  if (!Z) return openBank();
  $('catTitle').textContent = x ? 'Edit ' + x.name : 'Add a category';
  $('catName').value = x ? x.name : ''; $('catAmt').value = x && x.amt ? (x.amt / 100).toFixed(2) : '';
  $('catRoom').textContent = `(up to ${m(Z.free + (x ? x.amt : 0))})`;
  $('catErr').textContent = ''; $('catDel').hidden = !x; showAsk('catBox'); setTimeout(() => $('catName').focus(), 60);
}
function catGo() {
  const name = $('catName').value.trim(), amt = toC($('catAmt').value), x = catEdit && catOf(catEdit), Z = money(), room = Z.free + (x ? x.amt : 0);
  if (!name) return $('catErr').textContent = 'Give it a name';
  if (amt > room) return $('catErr').textContent = `Only ${m(room)} isn't sorted yet`;
  if (x) Object.assign(x, { name, amt }); else state.cats.push({ id: uid(), name, amt });
  save(); hideAsk(); render();
}
function catDel() { const id = catEdit, x = catOf(id); if (!x) return; confirmAsk(`Delete ${x.name}?`, `Its ${m(x.amt)} goes back to not sorted.`, 'Delete', () => { state.cats = state.cats.filter(c => c.id !== id); save(); render(); }); }

/* ---------- bill dialog ---------- */
let billEdit = null, billKind = 'month';
function setBillKind(k) { billKind = k; document.querySelectorAll('[data-bk]').forEach(b => b.classList.toggle('on', b.dataset.bk === k));
  $('billDueF').classList.toggle('hidden', k !== 'month'); $('billDateF').classList.toggle('hidden', k !== 'once'); $('billUntilF').classList.toggle('hidden', k !== 'month'); }
function openBill(id, kind) {
  const b = id && (kind === 'once' ? state.once : state.bills).find(x => x.id === id); billEdit = b ? { id, kind } : null;
  setBillKind(b ? kind : 'month'); document.querySelector('#billBox .pc-seg').classList.toggle('hidden', !!b);
  $('billTitle').textContent = b ? 'Edit ' + b.name : 'Add a bill';
  $('billName').value = b ? b.name : ''; $('billAmt').value = b ? (b.amt / 100).toFixed(2) : '';
  $('billDue').value = b && b.due ? b.due : ''; $('billDate').value = b && b.date ? b.date : ''; $('billUntil').value = b && b.until ? b.until : ''; $('billFrom').value = b && b.from ? b.from : '';
  $('billErr').textContent = ''; $('billDel').hidden = !b; showAsk('billBox');
}
function billGo() {
  const name = $('billName').value.trim(), amt = toC($('billAmt').value);
  if (!name) return $('billErr').textContent = 'Give it a name';
  if (!amt) return $('billErr').textContent = 'How much is it?';
  if (billKind === 'once') { const date = $('billDate').value; if (!ISO.test(date)) return $('billErr').textContent = 'Pick the date it comes out';
    const o = billEdit && state.once.find(x => x.id === billEdit.id); if (o) Object.assign(o, { name, amt, date }); else state.once.push({ id: uid(), name, amt, date }); }
  else { const due = Math.round(+$('billDue').value); if (!(due >= 1 && due <= 31)) return $('billErr').textContent = 'Due day is 1 to 31';
    const until = $('billUntil').value || null, from = $('billFrom').value || null, b = billEdit && state.bills.find(x => x.id === billEdit.id);
    if (b) Object.assign(b, { name, amt, due, until, from, later: !!b.later && !from }); else state.bills.push({ id: uid(), name, amt, due, until, from }); }
  save(); hideAsk(); render();
}
function billDel() {
  if (!billEdit) return; const k = billEdit.kind, id = billEdit.id;
  confirmAsk('Delete this bill?', 'It comes off your pay periods. Nothing else changes.', 'Delete', () => { if (k === 'once') state.once = state.once.filter(x => x.id !== id); else state.bills = state.bills.filter(x => x.id !== id); save(); render(); });
}

/* ---------- backup ---------- */
function exportBackup() {
  const blob = new Blob([JSON.stringify({ app: 'paycheck', ...state }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `paycheck-${today()}.json`;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
function importBackup(file) {
  const r = new FileReader();
  r.onload = () => { let s = null; try { s = JSON.parse(r.result); } catch (e) {}
    if (!s || s.v !== 1 || !Array.isArray(s.bills)) return toast("That file isn't a Paycheck backup");
    confirmAsk('Restore this backup?', 'It replaces what is in the app now.', 'Restore', () => { state = fix(s); save(); showView('home'); toast('Restored ✓'); }); };
  r.readAsText(file);
}

/* ---------- small things ---------- */
let toastT = 0;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600); }
let lastFocus = null, askYes = null;
function showAsk(id) { lastFocus = document.activeElement; document.querySelectorAll('.ask').forEach(a => a.classList.add('hidden')); $(id).classList.remove('hidden'); }
function hideAsk() { document.querySelectorAll('.ask').forEach(a => a.classList.add('hidden')); try { lastFocus && lastFocus.focus && lastFocus.focus({ preventScroll: true }); } catch (e) {} }
function confirmAsk(title, says, yes, fn) { $('askTitle').textContent = title; $('askSays').textContent = says; $('askYes').textContent = yes; askYes = fn; showAsk('askBox'); }

/* ---------- look (same as the budget apps) ---------- */
function palApply() {
  const r = document.documentElement.style, set = (k, v) => r.setProperty(k, palMap(v));
  if (!document.documentElement.classList.contains('look-b')) {
    set('--pal-sky', '#1d1240'); set('--pal-a', '#6ed0ff'); set('--pal-b', '#b89eff'); set('--pal-pk', '#2b7e50'); set('--c-bill', '#4c4c8c');
    for (const k of ['--pp-moss', '--pp-gold', '--accent', '--ok']) set(k, '#6ed0ff');
    set('--pp-ember', '#f594c3'); set('--pp-proj', '#73dee9'); set('--warn', '#fdc495');
    set('--pp-mint-dim', 'color-mix(in srgb, #6ed0ff 62%, #0b0a18)'); set('--pp-hollow', 'color-mix(in srgb, #6ed0ff 35%, #0b0a18)');
    set('--pp-moss-soft', 'color-mix(in srgb, #6ed0ff 18%, #0b0a18)'); set('--pp-gold-soft', 'color-mix(in srgb, #6ed0ff 18%, #0b0a18)');
    return;
  }
  set('--pal-sky', '#145466'); set('--pal-a', '#ff8a80'); set('--pal-b', '#ffd27a'); set('--pal-pk', '#ff8a80'); set('--c-bill', '#8e8ee6');
  for (const k of ['--pp-moss', '--accent', '--ok']) set(k, '#ff8a80');
  set('--pp-gold', '#ffaba4'); set('--pp-ember', '#ffd27a'); set('--pp-proj', '#ff9a92'); set('--warn', '#ffd27a');
  set('--pp-mint-dim', '#3f7686'); set('--pp-hollow', 'rgba(255, 138, 128, .5)');
  set('--pp-moss-soft', 'color-mix(in srgb, #ff8a80 18%, #0b3d4c)'); set('--pp-gold-soft', 'color-mix(in srgb, #ff8a80 18%, #0b3d4c)');
}
function lookSync() { const k = document.documentElement.classList.contains('look-b') ? (palKey || 'b') : 'f'; document.querySelectorAll('[data-look]').forEach(x => x.classList.toggle('on', x.dataset.look === k)); }
document.querySelectorAll('[data-look]').forEach(x => x.onclick = () => {
  const k = x.dataset.look, b = k !== 'f'; document.documentElement.classList.toggle('look-b', b); palKey = PAL_LOOKS[k] ? k : '';
  try { localStorage.setItem('paycheck-look', b ? 'b' : 'f'); localStorage.setItem('paycheck-pal', palKey); } catch (e) {}
  lookSync(); palRemap(document); palApply(); render();
});

/* ---------- views ---------- */
function showView(v) {
  closeSpend();
  tab = v === 'settings' ? tab : v;
  const st = v === 'settings';
  document.documentElement.classList.toggle('full', !st); document.documentElement.classList.toggle('st', st);
  $('view-home').classList.toggle('hidden', st); $('view-settings').classList.toggle('hidden', !st); $('spendFab').classList.toggle('hidden', st);
  $('settingsBtn').innerHTML = st ? '&#10005;' : '&#9881;';
  document.querySelectorAll('nav button').forEach(x => { const on = x.dataset.view === v; x.classList.toggle('active', on); if (on) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); });
  if (st) setSync(); else { render(); const s = $('mainScroll'); if (s) s.scrollTop = 0; }
  window.scrollTo(0, 0);
}
function setSync() { const P = state.pay; $('setPayNext').value = P ? P.next : ''; $('setPayEvery').value = P ? String(P.every) : '14'; }

/* ---------- taps ---------- */
document.addEventListener('click', e => {
  const yn = e.target.closest('#bankAsk [data-yn]'); if (yn) { bankAns[yn.parentElement.dataset.key] = yn.dataset.yn === '1'; ynSync(); bankPrev(); return; }
  const t = e.target.closest('[data-act], [data-go], nav button[data-view]'); if (!t) return;
  if (t.dataset.view) return showView(t.dataset.view);
  if (t.dataset.go) return showView(t.dataset.go);
  const a = t.dataset.act, id = t.dataset.id;
  if (a === 'bank') openBank();
  else if (a === 'newcat') openCat(null);
  else if (a === 'editcat') openCat(id);
  else if (a === 'spendcat') openSpend(id);
  else if (a === 'newbill') openBill(null);
  else if (a === 'editbill') openBill(id, 'month');
  else if (a === 'editonce') openBill(id, 'once');
  else if (a === 'outflip') { const k = t.dataset.k, P = period(), o = P && occ(P.start, isoAdd(P.start, P.every * 3)).find(x => x.key === k);
    if (o) markOut(o, !isOut(o)); }
  else if (a === 'unspend') unspend(id);
});
$('spendFab').onclick = () => openSpend('');
$('kpX').onclick = closeSpend; $('kpScrim').onclick = closeSpend;
document.querySelectorAll('#pickKeys [data-k]').forEach(b => b.onclick = () => pickKey(b.dataset.k));
$('pickZero').onclick = () => { pickVal = 0; wheelsTo(0, true); pickChanged(); };
$('packGo').onclick = packGo;
document.addEventListener('keydown', e => {
  if (!kpOpen() || e.target.closest('input, select, textarea')) return;
  if (e.key === 'Escape') return closeSpend();
  if (/^[0-9]$/.test(e.key)) pickKey(e.key); else if (e.key === 'Backspace') pickKey('del'); else if (e.key === 'Enter') { e.preventDefault(); packGo(); }
});
$('settingsBtn').onclick = () => showView(document.documentElement.classList.contains('st') ? tab : 'settings');
$('settingsBack').onclick = () => showView(tab);
$('bankAmt').oninput = bankPrev; $('bankAmt').onkeydown = e => { if (e.key === 'Enter') bankGo(); };
$('bankCancel').onclick = hideAsk; $('bankGo').onclick = bankGo;
document.querySelectorAll('[data-bk]').forEach(b => b.onclick = () => setBillKind(b.dataset.bk));
$('billCancel').onclick = hideAsk; $('billGo').onclick = billGo; $('billDel').onclick = billDel;
$('catCancel').onclick = hideAsk; $('catGo').onclick = catGo; $('catDel').onclick = catDel;
$('catAmt').onkeydown = $('catName').onkeydown = e => { if (e.key === 'Enter') catGo(); };
$('askNo').onclick = hideAsk; $('askYes').onclick = () => { const f = askYes; askYes = null; hideAsk(); if (f) f(); };
document.querySelectorAll('.ask').forEach(a => a.addEventListener('click', e => { if (e.target === a) hideAsk(); }));
document.addEventListener('keydown', e => { if (e.key === 'Escape') hideAsk(); });
$('setPaySave').onclick = () => { const n = $('setPayNext').value;
  if (!ISO.test(n)) { state.pay = null; save(); return toast('Payday cleared'); }
  state.pay = Object.assign({}, state.pay, { next: n, every: +$('setPayEvery').value === 7 ? 7 : 14 }); save(); toast('Payday saved ✓'); };
$('exportBtn').onclick = exportBackup; $('importBtn').onclick = () => $('backupFile').click();
$('backupFile').onchange = e => { const f = e.target.files[0]; if (f) importBackup(f); e.target.value = ''; };
$('resetBtn').onclick = () => confirmAsk('Clear everything?', 'Removes your bills, categories and settings from this app. Export a backup first if you might want them.', 'Clear', () => { state = blank(); save(); showView('home'); });
$('verLine').textContent = `Paycheck · version ${APP_VERSION}`;

/* ---------- start ---------- */
const setH = () => document.documentElement.style.setProperty('--appH', window.innerHeight + 'px');
window.addEventListener('resize', setH); setH();
palApply(); lookSync(); showView('home');
window.addEventListener('pageshow', () => render());
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
