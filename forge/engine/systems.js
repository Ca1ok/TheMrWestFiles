// Input (keyboard, mouse, touch), synth audio, HUD and particles.
import { THREE } from '../vendor/vendor.js';

export class Input {
  constructor(el){
    this.keys=new Set(); this.pressed=new Set(); this.look={x:0,y:0}; this.stick={x:0,y:0}; this.mouseDown=false; let drag=null, move=null;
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
  move(){ const k=(a,b)=>this.down(a)||this.down(b)?1:0; const x=k('KeyD','ArrowRight')-k('KeyA','ArrowLeft')+this.stick.x, y=k('KeyW','ArrowUp')-k('KeyS','ArrowDown')+this.stick.y; const l=Math.max(1,Math.hypot(x,y)); return {x:x/l,y:y/l}; }
  endFrame(){ this.pressed.clear(); this.look.x=this.look.y=0; }
  release(){ this.keys.clear(); this.pressed.clear(); this.mouseDown=false; }
}

export class Audio {
  play(name){
    try{
      const a=this.ctx??=new AudioContext(); a.resume();
      const [f1,f2,t,type]={coin:[880,1760,0.18,'square'],jump:[220,440,0.15,'sine'],hit:[180,60,0.2,'sawtooth'],shoot:[600,150,0.1,'square'],explode:[120,30,0.5,'sawtooth'],win:[520,1040,0.7,'triangle'],lose:[300,80,0.8,'triangle'],click:[500,500,0.05,'sine']}[name]||[440,440,0.1,'sine'];
      const o=a.createOscillator(), g=a.createGain(), n=a.currentTime; o.type=type; o.frequency.setValueAtTime(f1,n); o.frequency.exponentialRampToValueAtTime(f2,n+t); g.gain.setValueAtTime(0.12,n); g.gain.exponentialRampToValueAtTime(0.001,n+t); o.connect(g).connect(a.destination); o.start(n); o.stop(n+t);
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
