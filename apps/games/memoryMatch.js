// Minigame: Element Memory Match — 12 cards that flip in 3D: match each element symbol with its name. Fewer flips = more points (1000 for a perfect run of 6 tries, −60 per extra try).
Games.register({ id: "memoryMatch", play(content, api){
  const CC = (typeof OS !== 'undefined' && OS.data && OS.data.CATEGORY_COLORS) || {}, all = (typeof ELEMENTS !== 'undefined' ? ELEMENTS : []).filter(e => e[1] && e[2] && e[0] <= 54), chosen = [];
  while(chosen.length < 6){ const e = all[Math.floor(Math.random() * all.length)]; if(!chosen.includes(e)) chosen.push(e); }
  const cards = []; chosen.forEach(e => { cards.push({ key: e[1], label: e[1], big: true, col: CC[e[4]] || '#5aa9f0' }); cards.push({ key: e[1], label: e[2], big: false, col: CC[e[4]] || '#5aa9f0' }); });
  cards.sort(() => Math.random() - .5);
  content.innerHTML = '<style>.mm-g{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;max-width:420px;margin:0 auto;perspective:900px}.mm-c{aspect-ratio:3/4;position:relative;border:0;background:none;padding:0;cursor:pointer;transform-style:preserve-3d;transition:transform .45s cubic-bezier(.3,1.3,.5,1)}.mm-c.up{transform:rotateY(180deg)}.mm-f{position:absolute;inset:0;border-radius:12px;display:grid;place-items:center;backface-visibility:hidden;-webkit-backface-visibility:hidden;font:800 clamp(13px,3.6vw,20px) system-ui;text-align:center;padding:4px;overflow:hidden}.mm-b{background:linear-gradient(150deg,#5a4a8a,#2e2552);box-shadow:inset 0 0 0 2px rgba(255,255,255,.18);color:rgba(255,255,255,.35);font-size:26px}.mm-fr{transform:rotateY(180deg);color:#15100b;box-shadow:inset 0 0 0 2px rgba(255,255,255,.5)}.mm-c.ok .mm-fr{box-shadow:0 0 0 3px #5cd68a,inset 0 0 0 2px rgba(255,255,255,.5)}.mm-c.ok{animation:mmp .5s .3s}.mm-c.no{animation:mmx .4s .35s}@keyframes mmp{50%{transform:rotateY(180deg) scale(1.1)}}@keyframes mmx{25%{transform:rotateY(180deg) translateX(-6px)}75%{transform:rotateY(180deg) translateX(6px)}}</style><h3>Element Memory Match</h3><p class="gx-hint">Flip two cards: match each element symbol to its name. Fewer flips pay more.</p><div class="gx-bar"><span id="mmPairs">0/6 pairs</span><span id="mmTries">0 tries</span></div><div class="mm-g" id="mmG"></div><div id="mmRes"></div>';
  const g = content.querySelector('#mmG'), pEl = content.querySelector('#mmPairs'), tEl = content.querySelector('#mmTries'), res = content.querySelector('#mmRes');
  let first = null, lock = false, tries = 0, pairs = 0, over = false;
  const btns = cards.map((c, i) => { const b = document.createElement('button'); b.className = 'mm-c'; b.setAttribute('aria-label', 'Card ' + (i + 1)); b.innerHTML = '<div class="mm-f mm-b">?</div><div class="mm-f mm-fr" style="background:' + c.col + (c.big ? ';font-size:clamp(20px,6vw,32px)' : '') + '"></div>'; b.querySelector('.mm-fr').textContent = c.label; g.appendChild(b); b.addEventListener('click', () => flip(i)); return b; });
  function flip(i){
    const b = btns[i]; if(over || lock || b.classList.contains('ok') || b.classList.contains('up')) return; b.classList.add('up');
    if(first === null){ first = i; return; }
    const a = first; first = null; lock = true; tries++; tEl.textContent = tries + ' tries';
    if(cards[a].key === cards[i].key){ setTimeout(() => { btns[a].classList.add('ok'); b.classList.add('ok'); pairs++; pEl.textContent = pairs + '/6 pairs'; lock = false;
        if(pairs === 6){ over = true; api.score('memoryMatch', Math.max(100, 1000 - (tries - 6) * 60), res, 'All matched in ' + tries + ' tries!'); } }, 380); }
    else { setTimeout(() => { btns[a].classList.add('no'); b.classList.add('no'); }, 0); setTimeout(() => { if(!content.isConnected) return; btns[a].classList.remove('up', 'no'); b.classList.remove('up', 'no'); lock = false; }, 1050); }
  }
} });
