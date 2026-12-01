/* KERNEL · work — the "Centrelink" side of the economy: more ways to earn, and a way back from debt.
 *   OS.work.status()            → what's available today (check-in, odd jobs, Work for the Dole), and whether you qualify for the Dole
 *   OS.work.checkIn()           → daily bonus, grows with a streak (cap 7 days)
 *   OS.work.start(kind)/finish(kind, correct) → a shift is a 5-question counting task (Work.html); ≥ 4 right pays. kind: 'job' | 'dole'
 * Everything pays through K.earn (pool → you, taxed, bounded by the account's earning allowance and the pool's daily cap), so no new money is created and the rules still bound it.
 * You qualify for the Dole when you owe a loan or hold under $500: it pays 2.5× an odd job and allows more shifts a day — but only until you are back on your feet. */
(window.__OSM = window.__OSM || []).push(function(K){
  const PAY = { job: 90, dole: 240 }, MAXN = { job: 6, dole: 8 }, CHECKIN = 250, STREAK_STEP = 50, STREAK_MAX = 7, MIN_MS = 6000, NEED_CASH = 500;
  const no = msg => ({ ok: false, msg }), L = () => K.ledger;
  const day = () => K.gameDay(), wk = () => { const g = day(); if(!g.work || typeof g.work !== 'object') g.work = { job: 0, dole: 0, ci: 0 }; return g.work; };
  const debt = () => (L() && L().debt ? L().debt() : 0), qualifies = () => !L().guest && (debt() > 0 || K.S.cash < NEED_CASH);
  let started = null;
  function status(){
    const w = wk(), g = day(), st = g.streak || { last: '', n: 0 }, ec = K.econ(), dole = qualifies();
    return { signedIn: !L().guest, dole, debt: debt(), cash: K.S.cash, checkedIn: !!w.ci, streak: st.n, nextCheckIn: Math.round((CHECKIN + STREAK_STEP * Math.min(STREAK_MAX - 1, st.last ? st.n : 0)) * ec * 100) / 100,
      job: { left: MAXN.job - w.job, pay: Math.round(PAY.job * ec * 100) / 100 }, doleJob: { left: dole ? MAXN.dole - w.dole : 0, pay: Math.round(PAY.dole * ec * 100) / 100, open: dole } };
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
    if(kind !== 'job' && kind !== 'dole') return no('Unknown shift.'); const w = wk();
    if(kind === 'dole' && !qualifies()) return no('Work for the Dole is for people in debt or under $' + NEED_CASH + '.');
    if(w[kind] >= MAXN[kind]) return no('No more ' + (kind === 'dole' ? 'Dole' : 'odd-job') + ' shifts today.');
    started = { kind, t: Date.now() }; return { ok: true };
  }
  function finish(kind, correct){
    if(!started || started.kind !== kind) return no('Start a shift first.'); const dt = Date.now() - started.t; started = null;
    if(dt < MIN_MS) return no('Too fast — take the shift properly.'); correct = Math.max(0, Math.min(5, Math.round(+correct) || 0)); if(correct < 4) return no('You got ' + correct + '/5 — you need 4 for the shift to count.');
    const w = wk(); if(w[kind] >= MAXN[kind]) return no('No more shifts today.'); if(kind === 'dole' && !qualifies()) return no('You are back on your feet — the Dole has stopped.');
    const base = PAY[kind] * (correct === 5 ? 1.15 : 1), got = K.earn(base * K.econ(), kind === 'dole' ? 'Work for the Dole' : 'Odd job'); w[kind]++; K.touch('games'); K.emit('games');
    return { ok: true, amount: got, correct, left: MAXN[kind] - w[kind] };
  }
  K.work = { status, checkIn, start, finish }; K.facade.work = K.work;
});
