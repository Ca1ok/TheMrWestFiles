/* KERNEL · work — the "Centrelink" side of the economy: more ways to earn, and a way back from debt.
 *   OS.work.status()            → what's available today (check-in, shifts, Work for the Dole), and whether you qualify for the Dole
 *   OS.work.checkIn()           → daily bonus, grows with a streak (cap 7 days)
 *   OS.work.start(kind)/finish(kind, correct) → a shift is a 5-question task (Work.html); >= 4 right pays.
 *   kinds: 'job' (odd job: sums) · 'till' (cashier: change) · 'sort' (parcels) · 'entry' (data entry) · 'stock' (shelf memory) · 'courier' (routes) · 'dole'
 *   Add a kind: one row in SHIFTS below + one renderer in apps/Work.html (SHIFT_UI). Nothing else.
 * Everything pays through K.earn (pool → you, taxed, bounded by the account's earning allowance and the pool's daily cap), so no new money is created and the rules still bound it.
 * You qualify for the Dole when you owe a loan or hold under $500: it pays 2.5× an odd job and allows more shifts a day — but only until you are back on your feet. */
(window.__OSM = window.__OSM || []).push(function(K){
  /* kind → {name, pay (dollars at econ 1), max per day, minMs (a shift cannot honestly be faster)} */
  const SHIFTS = {
    job:     { name: 'Odd job',        pay: 90,  max: 6, minMs: 6000, sub: 'Five quick sums' },
    till:    { name: 'Cashier',        pay: 100, max: 5, minMs: 6000, sub: 'Count out the right change' },
    sort:    { name: 'Parcel sorting', pay: 105, max: 5, minMs: 6000, sub: 'Send each parcel to its depot' },
    entry:   { name: 'Data entry',     pay: 110, max: 4, minMs: 7000, sub: 'Type the codes exactly' },
    stock:   { name: 'Stock the shelves', pay: 120, max: 4, minMs: 7000, sub: 'Remember what goes where' },
    courier: { name: 'Courier run',    pay: 115, max: 4, minMs: 6000, sub: 'Pick the shortest route' },
    dole:    { name: 'Work for the Dole', pay: 240, max: 8, minMs: 6000, sub: 'Five quick sums', dole: true }
  };
  const PAY = {}, MAXN = {}; Object.keys(SHIFTS).forEach(k => { PAY[k] = SHIFTS[k].pay; MAXN[k] = SHIFTS[k].max; });
  const CHECKIN = 250, STREAK_STEP = 50, STREAK_MAX = 7, NEED_CASH = 500;
  const no = msg => ({ ok: false, msg }), L = () => K.ledger;
  const day = () => K.gameDay(), wk = () => { const g = day(); if(!g.work || typeof g.work !== 'object') g.work = { job: 0, dole: 0, ci: 0 }; Object.keys(SHIFTS).forEach(k => { if(typeof g.work[k] !== 'number') g.work[k] = 0; }); return g.work; };
  const debt = () => (L() && L().debt ? L().debt() : 0), qualifies = () => !L().guest && (debt() > 0 || K.S.cash < NEED_CASH);
  let started = null;
  function status(){
    const w = wk(), g = day(), st = g.streak || { last: '', n: 0 }, ec = K.econ(), dole = qualifies();
    return { signedIn: !L().guest, dole, debt: debt(), cash: K.S.cash, checkedIn: !!w.ci, streak: st.n, nextCheckIn: Math.round((CHECKIN + STREAK_STEP * Math.min(STREAK_MAX - 1, st.last ? st.n : 0)) * ec * 100) / 100,
      job: { left: MAXN.job - w.job, pay: Math.round(PAY.job * ec * 100) / 100 },
      shifts: Object.keys(SHIFTS).filter(k => !SHIFTS[k].dole).map(k => ({ kind: k, name: SHIFTS[k].name, sub: SHIFTS[k].sub, left: MAXN[k] - w[k], max: MAXN[k], pay: Math.round(PAY[k] * ec * 100) / 100 })), doleJob: { left: dole ? MAXN.dole - w.dole : 0, pay: Math.round(PAY.dole * ec * 100) / 100, open: dole } };
  }
  function yesterday(){ const d = new Date(Date.parse(K.today() + 'T00:00:00Z') - 86400000); return d.toISOString().slice(0, 10); }
  function checkIn(){
    if(L().guest) return no('Sign in to work.'); { const m = K.maint.appMsg('Work') || K.maint.appMsg('Games'); if(m) return no(m); }
    const w = wk(), g = day(); if(w.ci) return no('You already checked in today.');
    const st = g.streak || { last: '', n: 0 }; st.n = st.last === yesterday() ? Math.min(STREAK_MAX, st.n + 1) : 1; st.last = K.today(); g.streak = st;
    const got = K.earn((CHECKIN + STREAK_STEP * (st.n - 1)) * K.econ(), 'Work: daily check-in'); w.ci = 1; K.touch('games'); K.emit('games');
    return { ok: true, amount: got, streak: st.n, msg: 'Checked in — day ' + st.n + ' streak.' };
  }
  function start(kind){
    if(L().guest) return no('Sign in to work.'); { const m = K.maint.appMsg('Work') || K.maint.appMsg('Games'); if(m) return no(m); }
    if(!Object.prototype.hasOwnProperty.call(SHIFTS, kind)) return no('Unknown shift.'); const w = wk();
    if(kind === 'dole' && !qualifies()) return no('Work for the Dole is for people in debt or under $' + NEED_CASH + '.');
    if(w[kind] >= MAXN[kind]) return no('No more ' + (kind === 'dole' ? 'Dole' : SHIFTS[kind].name.toLowerCase()) + ' shifts today.');
    started = { kind, t: Date.now() }; return { ok: true };
  }
  function finish(kind, correct){
    if(!started || started.kind !== kind) return no('Start a shift first.'); const dt = Date.now() - started.t; started = null;
    if(dt < SHIFTS[kind].minMs) return no('Too fast — take the shift properly.'); correct = Math.max(0, Math.min(5, Math.round(+correct) || 0)); if(correct < 4) return no('You got ' + correct + '/5 — you need 4 for the shift to count.');
    const w = wk(); if(w[kind] >= MAXN[kind]) return no('No more shifts today.'); if(kind === 'dole' && !qualifies()) return no('You are back on your feet — the Dole has stopped.');
    const base = PAY[kind] * (correct === 5 ? 1.15 : 1), got = K.earn(base * K.econ(), SHIFTS[kind].name); w[kind]++; K.touch('games'); K.emit('games');
    return { ok: true, amount: got, correct, left: MAXN[kind] - w[kind] };
  }
  K.work = { status, checkIn, start, finish, kinds: () => Object.keys(SHIFTS) }; K.facade.work = K.work;
});
