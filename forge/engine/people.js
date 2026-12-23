// NPC life: needs, daily schedules, pathfinding, reactions to the world, conversations.
import { THREE } from '../vendor/vendor.js';
import { material, rng } from './assets.js';

const CELL=2;
function navGrid(g){
  const blocked=new Set(), cost=new Map(), K=(i,k)=>i+','+k, cell=v=>Math.round(v/CELL);
  for(const [x0,z0,x1,z1] of g.blocks||[]) for(let i=cell(x0);i<=cell(x1);i++) for(let k=cell(z0);k<=cell(z1);k++) blocked.add(K(i,k));
  const disc=(x,z,r,c)=>{ for(let i=cell(x-r);i<=cell(x+r);i++) for(let k=cell(z-r);k<=cell(z+r);k++) if(Math.hypot(i*CELL-x,k*CELL-z)<=r) cost.set(K(i,k),c); };
  if(g.roads){ const rows=g.roads.ribbons.flatMap(r=>r.rows.map(w=>({w,half:(w.cs.median+[...w.cs.f,...w.cs.b].reduce((a,b)=>a+b,0))/2,walk:w.cs.sidewalk})));
    for(const {w,half,walk} of rows) if(w.e<1&&walk) disc(...w.p,half+walk,0.6);
    for(const {w,half} of rows) if(w.e<1) disc(...w.p,half,6);
    for(const j of g.roads.junctions) for(const a of j.arms) if(a.cs.sidewalk){ const n=[-a.out[1],a.out[0]]; for(let s=-12;s<=12;s+=1.5) disc(a.p[0]+a.out[0]*1.7+n[0]*s,a.p[1]+a.out[1]*1.7+n[1]*s,1.4,1); } } // crosswalks
  const price=(i,k)=>blocked.has(K(i,k))?Infinity:cost.get(K(i,k))??1;
  function path(from,to){
    const s=[cell(from.x),cell(from.z)], t=[cell(to.x),cell(to.z)], h=(i,k)=>Math.hypot(i-t[0],k-t[1]);
    const heap=[], push=n=>{ heap.push(n); for(let c=heap.length-1;c;){ const p=(c-1)>>1; if(heap[p].f<=heap[c].f) break; [heap[p],heap[c]]=[heap[c],heap[p]]; c=p; } };
    const pop=()=>{ const top=heap[0], last=heap.pop(); if(heap.length){ heap[0]=last; for(let p=0;;){ let c=p*2+1; if(c>=heap.length) break; if(heap[c+1]?.f<heap[c].f) c++; if(heap[p].f<=heap[c].f) break; [heap[p],heap[c]]=[heap[c],heap[p]]; p=c; } } return top; };
    const seen=new Map([[K(...s),0]]); push({i:s[0],k:s[1],g:0,f:h(...s),from:null});
    for(let steps=0;heap.length&&steps<9000;steps++){ const n=pop(); if(h(n.i,n.k)<1.5){ const out=[]; for(let m=n;m;m=m.from) out.push(new THREE.Vector3(m.i*CELL,0,m.k*CELL)); return out.reverse().slice(1).concat([to.clone()]); }
      for(const [di,dk] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]]){ const i=n.i+di,k=n.k+dk, c=price(i,k); if(c===Infinity) continue; const d=n.g+c*Math.hypot(di,dk), id=K(i,k); if(d<(seen.get(id)??1e9)){ seen.set(id,d); push({i,k,g:d,f:d+h(i,k)*0.8,from:n}); } } }
    return [to.clone()];
  }
  return { path, free:(x,z)=>price(cell(x),cell(z))!==Infinity };
}

const DECAY={ hunger:0.9, energy:0.5, fun:0.8, social:0.7 };
export function buildPeople(g,cfg){
  const r=rng(cfg.seed), pick=a=>a[Math.floor(r()*a.length)], nav=navGrid(g);
  const places=Object.entries(cfg.places).map(([name,p])=>({name,capacity:6,restores:{},...p,at:new THREE.Vector3(p.pos[0],0,p.pos[1]),users:new Set()}));
  const roles=cfg.roles.length?cfg.roles:[{name:'local'}];
  const spot=(c,rad)=>{ for(let n=0;n<40;n++){ const x=c.x+(r()-0.5)*rad*2, z=c.z+(r()-0.5)*rad*2; if(nav.free(x,z)) return new THREE.Vector3(x,0,z); } return c.clone(); };
  const centre=new THREE.Vector3(cfg.center[0],0,cfg.center[1]);
  const people=[];
  for(const role of roles) for(let n=0;n<(role.count??Math.ceil(cfg.count/roles.length));n++){
    const obj=new THREE.Group(), shirt=role.color||'#'+new THREE.Color().setHSL(r(),0.55,0.5).getHexString();
    const body=new THREE.Mesh(new THREE.CapsuleGeometry(0.28,0.8,4,8),material({color:shirt})); body.position.y=0.95; const head=new THREE.Mesh(new THREE.SphereGeometry(0.22,10,8),material({color:pick(['#f1c9a5','#d9a374','#a86f45','#6d4329'])})); head.position.y=1.82; obj.add(body,head); body.castShadow=true; g.scene.add(obj);
    const home=g.doors?.length?pick(g.doors).pos.clone():spot(centre,cfg.radius);
    obj.position.copy(home);
    people.push({obj,role,home,work:places.find(p=>p.name===role.work),name:`${pick(cfg.names)} ${String.fromCharCode(65+Math.floor(r()*26))}.`,needs:Object.fromEntries(Object.keys(DECAY).map(k=>[k,40+r()*60])),path:[],state:'idle',wait:r()*4,opinion:0,memory:[],bubble:0,speed:cfg.speed*(0.8+r()*0.4)});
  }
  g.people=people;

  const leave=p=>{ p.place?.users.delete(p); p.place=null; };
  const goTo=(p,target,state)=>{ p.path=nav.path(p.obj.position,target); p.state=state; };
  const say=(p,text,secs=2.5)=>{ p.sprite?.removeFromParent(); const c=document.createElement('canvas'); c.width=512; c.height=96; const x=c.getContext('2d'); x.font='34px sans-serif'; const w=Math.min(500,x.measureText(text).width+30); x.fillStyle='rgba(255,255,255,.93)'; x.fillRect(256-w/2,16,w,62); x.fillStyle='#111'; x.textAlign='center'; x.fillText(text,256,58,480);
    const s=new THREE.Sprite(new THREE.SpriteMaterial({map:new THREE.CanvasTexture(c),depthTest:false})); s.scale.set(4.2,0.8,1); s.position.y=2.6; p.obj.add(s); p.sprite=s; p.bubble=secs; };

  // Choose what to do: scheduled role duty first, otherwise whatever best fills the most urgent need.
  function decide(p){
    leave(p);
    const hour=g.clock, sched=(p.role.schedule||[]).filter(s=>s.at<=hour).pop()||(p.role.schedule||[]).at(-1);
    let target=null;
    if(sched) target=sched.go==='home'?{at:p.home}:sched.go==='work'?p.work:places.find(x=>x.name===sched.go);
    const urgent=Object.entries(p.needs).sort((a,b)=>a[1]-b[1])[0];
    if(!target||urgent[1]<20){ const best=places.filter(x=>x.users.size<x.capacity&&x.restores[urgent[0]]).map(x=>({x,score:x.restores[urgent[0]]/(10+x.at.distanceTo(p.obj.position)*0.1)})).sort((a,b)=>b.score-a.score)[0]; if(best&&urgent[1]<60) target=best.x; }
    if(target?.users){ target.users.add(p); p.place=target; goTo(p,spot(target.at,3),'going'); }
    else if(target) goTo(p,target.at,'going');
    else goTo(p,spot(r()<0.5?p.obj.position:centre,40),'stroll');
  }

  // world events → reactions.  rule: {when:'shot', within:30, do:'flee'|'watch'|'approach'|'say'|'follow', say:'...', opinion:-20, role:'police'}
  const rules=[...cfg.reactions,{when:'shot',within:35,do:'flee',say:'Run!',opinion:-25},{when:'explosion',within:45,do:'flee',say:'Get back!'}];
  const stimulus=(type,pos,data)=>{ for(const p of people){ const rule=rules.find(x=>x.when===type&&(!x.role||x.role===p.role.name)&&p.obj.position.distanceTo(pos)<(x.within??20)); if(!rule) continue; leave(p);
      p.memory.push({type,time:g.time}); if(p.memory.length>10) p.memory.shift(); p.opinion=Math.max(-100,Math.min(100,p.opinion+(rule.opinion||0))); if(rule.say) say(p,rule.say);
      if(rule.do==='flee'){ const away=p.obj.position.clone().sub(pos).setY(0).normalize(); goTo(p,spot(p.obj.position.clone().addScaledVector(away,30),8),'flee'); }
      else if(rule.do==='approach') goTo(p,spot(pos,2),'going'); else if(rule.do==='watch'){ p.path=[]; p.state='watch'; p.wait=4; p.look=pos.clone(); } else if(rule.do==='follow'){ p.state='follow'; p.wait=20; } g.emit('npc:react',{npc:p,type,data}); } };
  g.stimulus=stimulus; g.say=say;

  // conversations: nodes {text, choices:[{text, next, opinion, need, event, if:{var:'coins',min:5}}]}
  let talking=null, box=null;
  const close=()=>{ box?.remove(); box=null; if(talking){ talking.state='idle'; talking.wait=1; talking=null; } };
  const show=(p,id)=>{ const set=cfg.dialogue[p.role.dialogue||p.role.name]||cfg.dialogue.default||{start:{text:p.opinion<-20?'Stay away from me.':`Hi, I'm ${p.name}`,choices:[{text:'Bye'}]}};
    const node=set[id]; if(!node) return close(); const choices=(node.choices||[{text:'Bye'}]).filter(c=>!c.if||(g.vars[c.if.var]||0)>=(c.if.min??1)).slice(0,6);
    box?.remove(); box=g.hud.node('ui center',''); box.style.pointerEvents='auto'; const head=document.createElement('div'); head.textContent=`${p.name}: ${node.text}`; box.appendChild(head);
    p.choose=choices.map(c=>()=>{ p.opinion+=c.opinion||0; if(c.event) g.emit(c.event,{npc:p}); c.next?show(p,c.next):close(); });
    choices.forEach((c,i)=>{ const b=document.createElement('button'); b.textContent=`${i+1}. ${c.text}`; b.style.display='block'; b.onclick=p.choose[i]; box.appendChild(b); }); };

  let tick=0;
  g.on('update',dt=>{
    tick+=dt;
    const player=g.player?.obj.position;
    if(talking){ for(let i=0;i<6;i++) if(g.input.hit('Digit'+(i+1))) talking.choose[i]?.(); if(player&&talking&&talking.obj.position.distanceTo(player)>5) close(); }
    else if(player&&g.input.hit('KeyE')){ const p=people.find(p=>p.obj.position.distanceTo(player)<2.6); if(p){ talking=p; p.path=[]; p.state='talk'; g.input.pressed.delete('KeyE'); show(p,'start'); g.emit('npc:talk',{npc:p}); } }
    if(g.input.hit('KeyF')||g.input.mouseDown&&g.player?.def.behaviors?.some(b=>(b.type||b)==='shooter')) if(player&&tick>0.5){ tick=0; stimulus('shot',player); }
    for(const p of people){
      for(const k in DECAY) p.needs[k]=Math.max(0,p.needs[k]-DECAY[k]*dt);
      if(p.bubble>0&&(p.bubble-=dt)<=0) p.sprite?.removeFromParent();
      const at=p.obj.position;
      if(p.state==='talk'){ if(player) p.obj.rotation.y=Math.atan2(player.x-at.x,player.z-at.z); continue; }
      if(p.state==='watch'){ p.obj.rotation.y=Math.atan2(p.look.x-at.x,p.look.z-at.z); if((p.wait-=dt)<0) p.state='idle'; continue; }
      if(p.state==='follow'&&player){ if((p.wait-=dt)<0) p.state='idle'; p.path=at.distanceTo(player)>3?[player.clone()]:[]; }
      if(p.path.length){
        const t=p.path[0], dx=t.x-at.x, dz=t.z-at.z, d=Math.hypot(dx,dz), sp=p.speed*(p.state==='flee'?2.8:1)*dt;
        if(d<=sp){ at.x=t.x; at.z=t.z; p.path.shift(); } else { at.x+=dx/d*sp; at.z+=dz/d*sp; p.obj.rotation.y=Math.atan2(dx,dz); }
      } else if(p.state==='going'&&p.place){ p.state='using'; p.wait=6+r()*8;
        const other=[...p.place.users].find(o=>o!==p&&o.state==='using'); if(other&&r()<0.6){ say(p,pick(cfg.chat)); p.needs.social=Math.min(100,p.needs.social+30); other.needs.social=Math.min(100,other.needs.social+30); } }
      else if(p.state!=='follow'){ if(p.state==='using'&&p.place) for(const [k,v] of Object.entries(p.place.restores)) p.needs[k]=Math.min(100,(p.needs[k]??0)+v*dt);
        if((p.wait-=dt)<0){ p.wait=2+r()*5; decide(p); } }
      at.y=g.heightAt(at.x,at.z)+0.1;
    }
  });
}
