// Input (keyboard, mouse, touch), synth audio, HUD and particles.
import { THREE } from '../vendor/vendor.js';

export class Input {
  onGesture(fn){ const once=()=>{ fn(); removeEventListener('pointerdown',once); removeEventListener('keydown',once); }; addEventListener('pointerdown',once); addEventListener('keydown',once); }
  constructor(el){
    this.sensitivity=1; this.invertY=false; this.pad={x:0,y:0,buttons:[]}; this.keys=new Set(); this.pressed=new Set(); this.look={x:0,y:0}; this.stick={x:0,y:0}; this.mouseDown=false; let drag=null, move=null;
    const typing=e=>/INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
    addEventListener('keydown',e=>{ if(typing(e)) return; if(!this.keys.has(e.code)) this.pressed.add(e.code); this.keys.add(e.code); if(e.code==='Space') e.preventDefault(); });
    addEventListener('keyup',e=>this.keys.delete(e.code));
    addEventListener('blur',()=>this.release());
    el.style.touchAction='none';
    el.addEventListener('pointerdown',e=>{ if(e.pointerType==='touch'&&e.offsetX<el.clientWidth*0.4) move={id:e.pointerId,x:e.clientX,y:e.clientY}; else { drag={id:e.pointerId,x:e.clientX,y:e.clientY}; this.mouseDown=e.pointerType!=='touch'&&e.button===0; } });
    addEventListener('pointermove',e=>{ if(drag?.id===e.pointerId){ this.look.x+=e.clientX-drag.x; this.look.y+=e.clientY-drag.y; drag.x=e.clientX; drag.y=e.clientY; }
      if(move?.id===e.pointerId){ this.stick.x=THREE.MathUtils.clamp((e.clientX-move.x)/50,-1,1); this.stick.y=THREE.MathUtils.clamp((move.y-e.clientY)/50,-1,1); } });
    const up=e=>{ if(drag?.id===e.pointerId){ drag=null; this.mouseDown=false; } if(move?.id===e.pointerId){ move=null; this.stick.x=this.stick.y=0; } };
    addEventListener('pointerup',up); addEventListener('pointercancel',up);
  }
  down(k){ return this.keys.has(k); }
  hit(k){ return this.pressed.has(k); }
  press(k){ this.pressed.add(k); }
  move(){ const k=(a,b)=>this.down(a)||this.down(b)?1:0; const x=k('KeyD','ArrowRight')-k('KeyA','ArrowLeft')+this.stick.x+this.pad.x, y=k('KeyW','ArrowUp')-k('KeyS','ArrowDown')+this.stick.y+this.pad.y; const l=Math.max(1,Math.hypot(x,y)); return {x:x/l,y:y/l}; }
  poll(dt){ // gamepad: sticks move/look, A jump, X use, RT fire, B run
    const p=navigator.getGamepads?.()[0]; if(!p){ this.pad.x=this.pad.y=0; return; }
    const dead=v=>Math.abs(v)<0.18?0:v; this.pad.x=dead(p.axes[0]); this.pad.y=-dead(p.axes[1]); this.look.x+=dead(p.axes[2])*520*dt; this.look.y+=dead(p.axes[3])*380*dt;
    for(const [b,code] of [[0,'Space'],[2,'KeyE'],[7,'KeyF'],[1,'ShiftLeft'],[3,'KeyI']]){ const on=p.buttons[b]?.pressed; if(on&&!this.pad.buttons[b]) this.pressed.add(code), this.keys.add(code); if(!on&&this.pad.buttons[b]) this.keys.delete(code); this.pad.buttons[b]=on; }
  }
  lookDelta(){ return { x:this.look.x*this.sensitivity, y:this.look.y*this.sensitivity*(this.invertY?-1:1) }; }
  endFrame(){ this.pressed.clear(); this.look.x=this.look.y=0; }
  release(){ this.keys.clear(); this.pressed.clear(); this.mouseDown=false; }
}

export class Audio {
  constructor(){ this.volume=0.7; this.musicOn=true; this.chordAt=0; }
  setup(){ if(this.ctx) return this.ctx; const a=this.ctx=new AudioContext(); this.master=a.createGain(); this.master.gain.value=this.volume; this.master.connect(a.destination); return a; }
  setVolume(v){ this.volume=v; if(this.master) this.master.gain.value=v; }
  suspend(){ this.ctx?.suspend(); } resume(){ this.ctx?.resume(); }
  engine(speed){ // continuous motor tone for whatever the player is driving
    if(!speed&&!this.motor) return; try{ const a=this.setup(); if(!this.motor){ const o=a.createOscillator(), g=a.createGain(), f=a.createBiquadFilter(); o.type='sawtooth'; f.type='lowpass'; f.frequency.value=380; g.gain.value=0; o.connect(f).connect(g).connect(this.master); o.start(); this.motor={o,g}; }
      this.motor.o.frequency.setTargetAtTime(45+Math.abs(speed)*5,a.currentTime,0.08); this.motor.g.gain.setTargetAtTime(speed?0.09:0,a.currentTime,0.1); }catch{ /* audio is optional */ } }
  update(game){
    if(!this.ctx||this.ctx.state!=='running') return; const a=this.ctx;
    if((game.settings.weather==='rain'||game.settings.weather==='storm')&&!this.rain){ const b=a.createBuffer(1,a.sampleRate*2,a.sampleRate), d=b.getChannelData(0); for(let i=0;i<d.length;i++) d[i]=Math.random()*2-1; const s=a.createBufferSource(), f=a.createBiquadFilter(), g=a.createGain(); s.buffer=b; s.loop=true; f.type='highpass'; f.frequency.value=900; g.gain.value=0.05; s.connect(f).connect(g).connect(this.master); s.start(); this.rain=s; }
    if(this.rain&&!/rain|storm/.test(game.settings.weather)){ this.rain.stop(); this.rain=null; }
    if(game.settings.music&&this.musicOn&&a.currentTime>this.chordAt){ this.chordAt=a.currentTime+6; const roots={calm:[220,174.6,196,146.8],tense:[110,116.5,103.8,98],bright:[261.6,329.6,349.2,392]}[game.settings.music]||[220,174.6,196,146.8]; const root=roots[this.chord=((this.chord??-1)+1)%4];
      for(const m of [1,1.25,1.5]){ const o=a.createOscillator(), g=a.createGain(), t=a.currentTime; o.type='triangle'; o.frequency.value=root*m; g.gain.setValueAtTime(0.0001,t); g.gain.exponentialRampToValueAtTime(0.025,t+2); g.gain.exponentialRampToValueAtTime(0.0001,t+6.5); o.connect(g).connect(this.master); o.start(t); o.stop(t+6.6); } }
  }
  play(name){
    try{
      const a=this.setup(); a.resume();
      const [f1,f2,t,type]={coin:[880,1760,0.18,'square'],jump:[220,440,0.15,'sine'],hit:[180,60,0.2,'sawtooth'],shoot:[600,150,0.1,'square'],explode:[120,30,0.5,'sawtooth'],win:[520,1040,0.7,'triangle'],lose:[300,80,0.8,'triangle'],click:[500,500,0.05,'sine']}[name]||[440,440,0.1,'sine'];
      const o=a.createOscillator(), g=a.createGain(), n=a.currentTime; o.type=type; o.frequency.setValueAtTime(f1,n); o.frequency.exponentialRampToValueAtTime(f2,n+t); g.gain.setValueAtTime(0.12,n); g.gain.exponentialRampToValueAtTime(0.001,n+t); o.connect(g).connect(this.master); o.start(n); o.stop(n+t);
    }catch{ /* audio is optional */ }
  }
}

export class Hud {
  constructor(el){ this.root=document.createElement('div'); this.root.className='hud'; el.appendChild(this.root); this.items=[]; }
  node(cls,text){ const d=document.createElement('div'); d.className=cls; d.textContent=text; this.root.appendChild(d); return d; }
  build(ui){ this.clear(); this.items=ui.map(u=>{ const d=this.node(`ui ${u.anchor||'top-left'}`,''); if(u.size) d.style.fontSize=u.size+'px'; if(u.color) d.style.color=u.color; return {d,u}; }); }
  update(vars){ for(const {d,u} of this.items){ const t=String(u.text||'').replace(/\{(\w+)\}/g,(_,k)=>Math.round((vars[k]??0)*10)/10); if(d.textContent!==t) d.textContent=t; } }
  message(text,s){ const d=this.node('ui msg',text); setTimeout(()=>d.remove(),s*1000); }
  error(list){ this.errorBox??=this.node('ui errors',''); this.errorBox.textContent=list.slice(0,8).join('\n')+(list.length>8?`\n…and ${list.length-8} more`:''); }
  clear(){ this.root.textContent=''; this.items=[]; this.errorBox=null; }
}

export class Particles {
  constructor(scene){ this.scene=scene; this.live=[]; this.emitters=[]; this.geo=new THREE.BoxGeometry(0.12,0.12,0.12); this.mats={}; }
  mat(c){ return this.mats[c]??=new THREE.MeshBasicMaterial({color:c}); }
  one(pos,color,vel,life,gravity){ if(this.live.length>600) return; const m=new THREE.Mesh(this.geo,this.mat(color)); m.position.copy(pos); this.scene.add(m); this.live.push({m,vel,life,gravity}); }
  burst(pos,color,n){ for(let i=0;i<n;i++) this.one(pos,color,new THREE.Vector3(Math.random()-0.5,Math.random(),Math.random()-0.5).multiplyScalar(8),0.4+Math.random()*0.5,14); }
  emitter(e,o){ this.emitters.push({e,color:o.color||'#dddddd',rate:o.rate||20,speed:o.speed||2,life:o.life||1.5,gravity:o.gravity??-1,acc:0}); }
  update(dt){
    for(const s of this.emitters){ if(!s.e.alive) continue; s.acc+=dt*s.rate; const p=s.e.obj.getWorldPosition(new THREE.Vector3()); while(s.acc>1){ s.acc--; this.one(p,s.color,new THREE.Vector3((Math.random()-0.5)*s.speed*0.4,s.speed,(Math.random()-0.5)*s.speed*0.4),s.life,s.gravity); } }
    for(let i=this.live.length-1;i>=0;i--){ const q=this.live[i]; q.life-=dt; q.vel.y-=q.gravity*dt; q.m.position.addScaledVector(q.vel,dt); q.m.scale.setScalar(Math.min(1,q.life*2)); if(q.life<=0){ q.m.removeFromParent(); this.live.splice(i,1); } }
  }
}
