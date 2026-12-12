// Minigame: Whack-an-Atom — atoms pop out of lab beakers; whack them before they dive back. Red radioactive decoys cost you. 100 points per atom (a decoy takes 100 off).
Games.register({ id: "whackAtom", play(content, api){
  const W = 360, H = 380, DUR = 15, COLS = 3, ROWS = 3, CELL_W = W / COLS, CELL_H = 104, TOP = 30;
  const CC = (typeof OS !== 'undefined' && OS.data && OS.data.CATEGORY_COLORS) || {};
  const pool = (typeof ELEMENTS !== 'undefined' ? ELEMENTS : []).filter(e => e[1] && e[1].length <= 2 && e[0] <= 36);
  content.innerHTML = '<h3>Whack-an-Atom</h3><p class="gx-hint">Tap the atoms as they pop up — fast! Avoid the red radioactive ones (−100). 8+ hits to earn.</p><div class="gx-bar"><span id="waTime">15s</span><span id="waStreak"></span><span id="waScore">0 pts</span></div><canvas class="gx-cv" id="waCv" width="' + W + '" height="' + H + '" style="cursor:pointer"></canvas><div id="waRes"></div>';
  const cv = content.querySelector('#waCv'), ctx = cv.getContext('2d'), tEl = content.querySelector('#waTime'), sEl = content.querySelector('#waScore'), kEl = content.querySelector('#waStreak'), res = content.querySelector('#waRes');
  const holes = []; for(let r = 0; r < ROWS; r++) for(let c = 0; c < COLS; c++) holes.push({ x: CELL_W * (c + .5), y: TOP + CELL_H * (r + .72) + (r === 1 ? 4 : 0), a: null });
  let pts = 0, hits = 0, streak = 0, best = 0, over = false, prev = performance.now(), clock = 0, nextSpawn = .4, parts = [], pops = [];
  const rnd = (a, b) => a + Math.random() * (b - a);
  function spawn(){
    const free = holes.filter(h => !h.a); if(!free.length) return; const hole = free[Math.floor(Math.random() * free.length)], bad = Math.random() < .16, e = pool.length ? pool[Math.floor(Math.random() * pool.length)] : [0, 'H', 'Hydrogen', 0, 'nonmetal'];
    const life = Math.max(.62, 1.15 - clock * .03); hole.a = { t: 0, life, bad, sym: bad ? '☢' : e[1], col: bad ? '#e0443a' : (CC[e[4]] || '#5aa9f0'), hit: false, hitT: 0 };
  }
  function burst(x, y, col, n){ for(let i = 0; i < n; i++){ const a = rnd(0, 6.283), v = rnd(60, 190); parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, life: rnd(.35, .7), t: 0, col, s: rnd(2, 4.5) }); } }
  function whack(px, py){ if(over) return; let hitOne = false;
    holes.forEach(h => { const a = h.a; if(!a || a.hit) return; const p = Math.min(1, a.t / .14), out = a.t > a.life - .16 ? Math.max(0, (a.life - a.t) / .16) : p, ay = h.y - 14 - out * 46;
      if(out > .35 && Math.hypot(px - h.x, py - ay) < 40){ hitOne = true; a.hit = true; a.hitT = 0;
        if(a.bad){ pts = Math.max(0, pts - 100); streak = 0; burst(h.x, ay, '#e0443a', 18); pops.push({ x: h.x, y: ay - 30, t: 0, txt: '−100', col: '#ff7a6e' }); }
        else { pts += 100; hits++; streak++; best = Math.max(best, streak); burst(h.x, ay, a.col, 16); pops.push({ x: h.x, y: ay - 30, t: 0, txt: streak > 2 ? '+100 ×' + streak : '+100', col: '#ffe08a' }); } } });
    if(!hitOne && !over){ streak = 0; }
    sEl.textContent = pts + ' pts'; kEl.textContent = streak > 1 ? '🔥 ' + streak + ' streak' : ''; }
  cv.addEventListener('pointerdown', e => { e.preventDefault(); const r = cv.getBoundingClientRect(); whack((e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height); });
  content.__dbg = () => ({ holes: holes.map(h => ({ x: h.x, y: h.y, a: h.a && { bad: h.a.bad, t: h.a.t, hit: h.a.hit } })), pts, hits });   // test hook
  function end(){ if(over) return; over = true; const msg = 'Hit ' + hits + ' atom' + (hits === 1 ? '' : 's') + (best > 2 ? ' · best streak ' + best : '') + '.'; api.score('whackAtom', pts, res, msg); }
  function draw(){
    const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#2b2036'); g.addColorStop(1, '#171020'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,.04)'; for(let i = 0; i < 9; i++) ctx.fillRect(0, 30 + i * 40, W, 1);
    holes.forEach(h => {
      ctx.save(); ctx.beginPath(); ctx.rect(h.x - CELL_W / 2, h.y - 100, CELL_W, 100); ctx.clip();
      const a = h.a; if(a){ const inP = Math.min(1, a.t / .14), outP = a.t > a.life - .16 ? Math.max(0, (a.life - a.t) / .16) : inP, k = a.hit ? Math.max(0, 1 - a.hitT / .18) * outP : outP, ay = h.y - 14 - k * 46, sc = a.hit ? 1 + a.hitT * 2 : 1;
        ctx.globalAlpha = a.hit ? k : 1; ctx.translate(h.x, ay); ctx.scale(sc, sc * (a.hit ? .8 : 1));
        const gr = ctx.createRadialGradient(0, 0, 2, 0, 0, 34); gr.addColorStop(0, '#fff'); gr.addColorStop(.25, a.col); gr.addColorStop(1, 'rgba(0,0,0,.35)'); ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(0, 0, 31, 0, 7); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 2; ctx.stroke(); ctx.fillStyle = '#17110c'; ctx.font = '800 21px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(a.sym, 0, 1); }
      ctx.restore();
      // beaker mouth in front
      ctx.fillStyle = '#0d0912'; ctx.beginPath(); ctx.ellipse(h.x, h.y + 4, 46, 13, 0, 0, 7); ctx.fill(); ctx.strokeStyle = 'rgba(180,220,255,.5)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(h.x, h.y + 4, 46, 13, 0, 0, 7); ctx.stroke();
      ctx.fillStyle = 'rgba(120,190,255,.16)'; ctx.fillRect(h.x - 44, h.y + 6, 88, 18); ctx.beginPath(); ctx.ellipse(h.x, h.y + 24, 44, 8, 0, 0, Math.PI); ctx.fill();
    });
    parts.forEach(p => { ctx.globalAlpha = Math.max(0, 1 - p.t / p.life); ctx.fillStyle = p.col; ctx.beginPath(); ctx.arc(p.x, p.y, p.s, 0, 7); ctx.fill(); }); ctx.globalAlpha = 1;
    pops.forEach(p => { ctx.globalAlpha = Math.max(0, 1 - p.t / .8); ctx.fillStyle = p.col; ctx.font = '800 18px system-ui'; ctx.textAlign = 'center'; ctx.fillText(p.txt, p.x, p.y - p.t * 40); }); ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(255,255,255,.12)'; ctx.fillRect(0, 0, W, 6); ctx.fillStyle = clock > DUR - 4 ? '#ff7a6e' : '#7fd0ff'; ctx.fillRect(0, 0, W * Math.max(0, 1 - clock / DUR), 6);
  }
  (function loop(now){
    if(over || !content.isConnected) return; const dt = Math.min(.05, (now - prev) / 1000 || .016); prev = now; clock += dt;
    if(clock >= DUR){ clock = DUR; draw(); return end(); }
    nextSpawn -= dt; if(nextSpawn <= 0){ spawn(); if(clock > 6 && Math.random() < .35) spawn(); nextSpawn = Math.max(.34, .72 - clock * .022) + Math.random() * .12; }
    holes.forEach(h => { const a = h.a; if(!a) return; a.t += dt; if(a.hit) a.hitT += dt; if(a.t >= a.life || a.hitT > .2){ if(!a.hit && !a.bad) streak = 0; h.a = null; } });
    parts.forEach(p => { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 520 * dt; }); parts = parts.filter(p => p.t < p.life); pops.forEach(p => { p.t += dt; }); pops = pops.filter(p => p.t < .8);
    tEl.textContent = Math.ceil(DUR - clock) + 's'; kEl.textContent = streak > 1 ? '🔥 ' + streak + ' streak' : ''; draw(); requestAnimationFrame(loop);
  })(performance.now());
} });
