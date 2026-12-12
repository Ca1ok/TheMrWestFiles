// Minigame: Falling Elements Catch — six rounds. Symbols rain down; tap the one that matches the element named at the top before it splashes into the tray. 5+ catches earns; a clean sweep scores 1000.
Games.register({ id: "fallingCatch", play(content, api){
  const W = 360, H = 400, TOTAL = 6, COLS = 4, FLOOR = H - 42, CC = (typeof OS !== 'undefined' && OS.data && OS.data.CATEGORY_COLORS) || {};
  const pool = (typeof ELEMENTS !== 'undefined' ? ELEMENTS : []).filter(e => e[1] && e[2] && e[0] <= 54);
  content.innerHTML = '<h3>Falling Elements Catch</h3><p class="gx-hint">Tap the symbol that matches the element named above before it hits the tray. Six rounds, they fall faster each time.</p><div class="gx-bar"><span id="fcRound">Round 1/6</span><span id="fcScore">0 caught</span></div><canvas class="gx-cv" id="fcCv" width="' + W + '" height="' + H + '" style="cursor:pointer"></canvas><div id="fcRes"></div>';
  const cv = content.querySelector('#fcCv'), ctx = cv.getContext('2d'), rEl = content.querySelector('#fcRound'), sEl = content.querySelector('#fcScore'), res = content.querySelector('#fcRes');
  let round = 0, correct = 0, over = false, prev = performance.now(), tiles = [], answer = null, state = 'intro', st = 0, flash = null, marks = [];
  function newRound(){
    round++; if(round > TOTAL) return end(); rEl.textContent = 'Round ' + round + '/' + TOTAL;
    answer = pool[Math.floor(Math.random() * pool.length)]; const set = [answer]; while(set.length < COLS){ const c = pool[Math.floor(Math.random() * pool.length)]; if(!set.includes(c)) set.push(c); }
    const cols = set.map((e, i) => i).sort(() => Math.random() - .5); const speed = 78 + round * 17;
    tiles = set.map((e, i) => ({ e, x: W / COLS * (cols[i] + .5), y: -30 - i * (70 + Math.random() * 40), vy: speed * (.9 + Math.random() * .25), ok: e === answer, dead: false, pop: 0, shake: 0 })); state = 'play'; st = 0;
  }
  function settle(good){ if(state !== 'play') return; state = 'result'; st = 0; if(good){ correct++; sEl.textContent = correct + ' caught'; } marks.push(good); flash = good ? 'good' : 'bad'; }
  cv.addEventListener('pointerdown', e => { e.preventDefault(); if(over || state !== 'play') return; const r = cv.getBoundingClientRect(), px = (e.clientX - r.left) * W / r.width, py = (e.clientY - r.top) * H / r.height;
    const t = tiles.filter(t => !t.dead && Math.hypot(px - t.x, py - t.y) < 34).sort((a, b) => Math.hypot(px - a.x, py - a.y) - Math.hypot(px - b.x, py - b.y))[0]; if(!t) return;
    if(t.ok){ t.pop = .001; settle(true); } else { t.shake = .3; t.dead = true; settle(false); } });
  content.__dbg = () => ({ state, round, correct, answer: answer && answer[1], tiles: tiles.map(t => ({ x: t.x, y: t.y, sym: t.e[1], ok: t.ok, dead: t.dead })) });   // test hook
  function end(){ if(over) return; over = true; api.score('fallingCatch', correct * 150 + (correct === TOTAL ? 100 : 0), res, correct + '/' + TOTAL + ' caught!'); }
  function draw(){
    const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#16233a'); g.addColorStop(1, '#0c1322'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,.05)'; for(let i = 1; i < COLS; i++) ctx.fillRect(W / COLS * i - .5, 0, 1, H);
    // tray
    ctx.fillStyle = '#26364f'; ctx.fillRect(0, FLOOR, W, H - FLOOR); ctx.fillStyle = '#7fd0ff'; ctx.fillRect(0, FLOOR, W, 3); ctx.fillStyle = 'rgba(127,208,255,.18)'; ctx.fillRect(0, FLOOR + 3, W, 10);
    // prompt
    if(answer){ ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(0, 0, W, 44); ctx.fillStyle = '#fff'; ctx.font = '700 12px system-ui'; ctx.textAlign = 'center'; ctx.globalAlpha = .65; ctx.fillText('CATCH', W / 2, 15); ctx.globalAlpha = 1; ctx.font = '800 22px system-ui'; ctx.fillText(answer[2], W / 2, 37); }
    tiles.forEach(t => { if(t.dead && t.shake <= 0) return; ctx.save(); const sc = t.pop ? 1 + t.pop * 2.2 : 1; ctx.translate(t.x + (t.shake > 0 ? Math.sin(t.shake * 90) * 6 : 0), t.y); ctx.scale(sc, sc); ctx.globalAlpha = t.pop ? Math.max(0, 1 - t.pop * 2.4) : (t.dead ? Math.max(0, t.shake / .3) : 1);
      const col = t.dead ? '#e0443a' : (CC[t.e[4]] || '#5aa9f0'), gr = ctx.createLinearGradient(-26, -26, 26, 26); gr.addColorStop(0, '#fff'); gr.addColorStop(.18, col); gr.addColorStop(1, 'rgba(0,0,0,.4)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(-27, -27, 54, 54, 12) : ctx.rect(-27, -27, 54, 54); ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 2; ctx.stroke(); ctx.fillStyle = '#15100b'; ctx.font = '800 22px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(t.e[1], 0, 1); ctx.restore(); });
    ctx.textBaseline = 'alphabetic'; marks.forEach((m, i) => { ctx.fillStyle = m ? '#5cd68a' : '#e0624f'; ctx.beginPath(); ctx.arc(W / 2 - (TOTAL - 1) * 9 + i * 18, H - 14, 5, 0, 7); ctx.fill(); });
    if(flash && state === 'result'){ ctx.globalAlpha = Math.max(0, .35 - st * .5); ctx.fillStyle = flash === 'good' ? '#5cd68a' : '#e0443a'; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
    if(state === 'intro'){ ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = '#fff'; ctx.font = '800 26px system-ui'; ctx.textAlign = 'center'; ctx.fillText('Get ready…', W / 2, H / 2); }
  }
  (function loop(now){
    if(over || !content.isConnected) return; const dt = Math.min(.05, (now - prev) / 1000 || .016); prev = now; st += dt;
    if(state === 'intro' && st > .9) newRound();
    else if(state === 'play'){ tiles.forEach(t => { t.y += t.vy * dt; if(t.ok && t.y > FLOOR - 24 && !t.dead){ t.dead = true; t.shake = .3; settle(false); } else if(!t.ok && t.y > FLOOR + 40) t.dead = true; }); }
    else if(state === 'result'){ if(st > .75){ if(round >= TOTAL){ draw(); return end(); } newRound(); } }
    tiles.forEach(t => { if(t.pop) t.pop += dt; if(t.shake > 0) t.shake -= dt; if(state === 'result' && !t.ok && !t.dead) t.y += t.vy * dt; });
    draw(); requestAnimationFrame(loop);
  })(performance.now());
} });
