// Everything a shipped game needs around the gameplay: loading screen, pause and settings menu,
// quality levels with auto-adjust, touch buttons, minimap and a performance readout.
const KEY='westengine:settings';
export const QUALITY={ low:{ ratio:0.75, shadows:false, bloom:false, far:0.6 }, medium:{ ratio:1, shadows:true, bloom:false, far:1 }, high:{ ratio:1.75, shadows:true, bloom:true, far:1.4 } };
export function loadPrefs(){ const d={ quality:'high', auto:true, volume:0.7, music:true, sensitivity:1, invertY:false, minimap:true, stats:false }; try{ return { ...d, ...JSON.parse(localStorage.getItem(KEY)) }; }catch{ return d; } }

const el=(tag,cls,text,parent)=>{ const n=document.createElement(tag); if(cls) n.className=cls; if(text!=null) n.textContent=text; parent?.appendChild(n); return n; };

export class Shell {
  constructor(game){
    this.game=game; this.prefs=loadPrefs(); this.fps=60; this.slow=0;
    const root=this.root=el('div','shell',null,game.el);
    this.loading=el('div','overlay loading','Loading…',root); this.loading.hidden=true;
    this.pauseButton=el('button','pausebtn','❚❚',root); this.pauseButton.setAttribute('aria-label','Pause'); this.pauseButton.onclick=()=>this.pause(true);
    this.menu=el('div','overlay',null,root); this.menu.hidden=true;
    this.map=el('canvas','minimap',null,root); this.map.width=this.map.height=180;
    this.stats=el('div','stats',null,root);
    this.touch=el('div','touch',null,root);
    for(const [label,code,hold] of [['Jump','Space'],['Use','KeyE'],['Fire','KeyF',true],['Run','ShiftLeft',true],['Bag','KeyI']]){
      const b=el('button',null,label,this.touch);
      b.onpointerdown=e=>{ e.preventDefault(); game.input.press(code); if(hold) game.input.keys.add(code); else game.input.keys.add(code); };
      b.onpointerup=b.onpointercancel=b.onpointerleave=()=>game.input.keys.delete(code);
    }
    addEventListener('keydown',e=>{ if(e.code==='Escape'&&game.playing) this.pause(this.menu.hidden); if(e.code==='F3'){ e.preventDefault(); this.set('stats',!this.prefs.stats); } });
    document.addEventListener('visibilitychange',()=>{ if(document.hidden&&game.playing) this.pause(true); });
  }
  set(key,value){ this.prefs[key]=value; try{ localStorage.setItem(KEY,JSON.stringify(this.prefs)); }catch{ /* private window */ } this.apply(); }
  apply(){
    const g=this.game, p=this.prefs, q=QUALITY[p.quality]||QUALITY.high;
    g.renderer.setPixelRatio(Math.min(devicePixelRatio,q.ratio));
    if(g.sun) g.sun.castShadow=q.shadows;
    if(g.bloomPass) g.bloomPass.enabled=q.bloom;
    if(g.scene?.fog&&g.settings?.fog){ g.scene.fog.near=g.settings.fog[0]*q.far; g.scene.fog.far=g.settings.fog[1]*q.far; }
    g.audio.setVolume(p.volume); g.audio.musicOn=p.music; g.input.sensitivity=p.sensitivity; g.input.invertY=p.invertY;
    g.resize();
  }
  pause(on){
    const g=this.game; if(!g.playing&&on) return;
    g.paused=on; this.menu.hidden=!on; if(!on){ g.input.release(); g.audio.resume(); return; }
    g.audio.suspend(); this.menu.textContent='';
    const box=el('div','panel',null,this.menu); el('h2',null,g.doc.title||'Paused',box);
    const button=(text,fn)=>{ const b=el('button',null,text,box); b.onclick=fn; return b; };
    const row=(label,input)=>{ const l=el('label',null,label,box); l.appendChild(input); return input; };
    button('Resume',()=>this.pause(false));
    const sel=el('select'); for(const q in QUALITY) sel.add(new Option(q,q,false,q===this.prefs.quality)); row('Graphics',sel).onchange=()=>{ this.set('auto',false); this.set('quality',sel.value); };
    const slider=(label,key,min,max,step)=>{ const i=el('input'); Object.assign(i,{type:'range',min,max,step,value:this.prefs[key]}); row(label,i).oninput=()=>this.set(key,+i.value); };
    const check=(label,key)=>{ const i=el('input'); i.type='checkbox'; i.checked=this.prefs[key]; row(label,i).onchange=()=>this.set(key,i.checked); };
    slider('Volume','volume',0,1,0.05); check('Music','music'); slider('Look speed','sensitivity',0.3,2.5,0.1); check('Invert look','invertY'); check('Minimap','minimap'); check('Show FPS','stats'); check('Lower graphics automatically','auto');
    button('Save game',()=>{ g.save(); g.message('Saved'); this.pause(false); });
    button('Load game',()=>{ const ok=g.restore(); this.pause(false); g.message(ok?'Loaded':'No save found'); });
    button('Restart',async()=>{ this.pause(false); await g.load(g.doc,g.script); g.play(); });
    el('p',null,'WASD move · drag look · Space jump · E use/talk · F fire · I bag · Esc menu · gamepad supported',box);
  }
  update(dt){
    const g=this.game;
    this.pauseButton.hidden=this.touch.hidden=!g.playing;
    this.fps+=(1/Math.max(dt,0.001)-this.fps)*0.05;
    if(g.playing&&!g.paused&&this.prefs.auto&&this.prefs.quality!=='low'){ this.slow=this.fps<28?this.slow+dt:0; if(this.slow>4){ this.slow=0; this.set('quality',this.prefs.quality==='high'?'medium':'low'); } }
    this.stats.hidden=!this.prefs.stats;
    if(this.prefs.stats){ const i=g.renderer.info.render; this.stats.textContent=`${Math.round(this.fps)} fps · ${i.calls} draws · ${(i.triangles/1000|0)}k tris · ${this.prefs.quality}`; }
    this.map.hidden=!(g.playing&&this.prefs.minimap&&g.player);
    if(!this.map.hidden&&(this.mapClock=(this.mapClock||0)+dt)>0.1){ this.mapClock=0; this.drawMap(); }
  }
  drawMap(){
    const g=this.game, x=this.map.getContext('2d'), S=180, range=g.mapImage?520:120, p=g.player.obj.position, k=S/(range*2);
    const X=v=>S/2+(v-p.x)*k, Y=v=>S/2+(v-p.z)*k;
    x.clearRect(0,0,S,S); x.save(); x.beginPath(); x.arc(S/2,S/2,S/2,0,7); x.clip(); x.fillStyle=g.mapImage?'#24698c':'rgba(35,62,40,.85)'; x.fillRect(0,0,S,S);
    if(g.mapImage){ const m=g.mapImage; x.drawImage(m.canvas,X(m.x0),Y(m.z0),m.canvas.width*m.cell*k,m.canvas.height*m.cell*k); }
    x.fillStyle='#9a9ca3'; for(const [a,b,c,d] of g.blocks) x.fillRect(X(a),Y(b),(c-a)*k,(d-b)*k);
    x.strokeStyle='#e8e8ea'; x.lineCap='round';
    for(const l of g.roads?.lanes||[]) if(!l.walk){ x.lineWidth=3.5*k; x.beginPath(); l.pts.forEach((q,i)=>x[i?'lineTo':'moveTo'](X(q[0]),Y(q[1]))); x.stroke(); }
    const dot=(v,colour,r)=>{ let dx=X(v.x)-S/2, dy=Y(v.z)-S/2; const d=Math.hypot(dx,dy), max=S/2-6; if(d>max){ dx*=max/d; dy*=max/d; } x.fillStyle=colour; x.beginPath(); x.arc(S/2+dx,S/2+dy,r,0,7); x.fill(); };
    for(const n of g.people) if(Math.hypot(n.obj.position.x-p.x,n.obj.position.z-p.z)<range) dot(n.obj.position,'#7fd4ff',2);
    if(g.questTarget) dot(g.questTarget,'#ffd34d',5);
    const yaw=g.camera.getWorldDirection(g.tmp).x, fz=g.camera.getWorldDirection(g.tmp).z;
    x.translate(S/2,S/2); x.rotate(Math.atan2(yaw,-fz)); x.fillStyle='#fff'; x.beginPath(); x.moveTo(0,-7); x.lineTo(5,6); x.lineTo(-5,6); x.fill(); x.restore();
  }
}
