// Life and navigation for the open world: streaming updates, traffic, walkers, map screen, place names.
import { THREE } from '../vendor/vendor.js';
import { material } from './assets.js';
import { breakables } from './roadkit.js';
import { carModel, personModel } from './models.js';

export function worldLife(g,o,{zones,COLOUR}){
  const w=g.world2, {map}=w, {x0,z0,nx,nz,cell}=map;
  // one picture of the island, used by the map screen and the minimap
  const pic=document.createElement('canvas'); pic.width=nx; pic.height=nz; const px=pic.getContext('2d'), img=px.createImageData(nx,nz), rgb=COLOUR.map(c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16))); rgb[0]=[36,105,140]; rgb[1]=[52,125,160];
  for(let i=0;i<zones.length;i++) img.data.set([...rgb[zones[i]],255],i*4); px.putImageData(img,0,0);
  px.strokeStyle='#f2f2f2'; px.lineCap='round'; for(const l of w.lines){ px.lineWidth=l.w>15?2.6:1.4; px.beginPath(); l.pts.forEach((p,i)=>px[i?'lineTo':'moveTo']((p[0]-x0)/cell,(p[2]-z0)/cell)); px.stroke(); }
  px.strokeStyle='#222'; for(const a of map.airports){ px.lineWidth=3; for(const [p,q] of a.runways){ px.beginPath(); px.moveTo((p[0]-x0)/cell,(p[1]-z0)/cell); px.lineTo((q[0]-x0)/cell,(q[1]-z0)/cell); px.stroke(); } }
  g.mapImage={canvas:pic,x0,z0,cell};

  let screen=null;
  const closeMap=()=>{ screen?.remove(); screen=null; g.paused=false; };
  g.toggleMap=()=>{ if(screen) return closeMap(); g.paused=true;
    screen=g.hud.node('overlay mapscreen',''); screen.style.pointerEvents='auto';
    const c=document.createElement('canvas'); c.width=nx; c.height=nz; screen.appendChild(c); const x=c.getContext('2d'); x.drawImage(pic,0,0);
    x.font='bold 13px sans-serif'; x.textAlign='center'; const used=[];
    for(const [name,wx,wz] of w.places){ const u=(wx-x0)/cell, v=(wz-z0)/cell; if(used.some(([a,b])=>Math.abs(a-u)<90&&Math.abs(b-v)<15)) continue; used.push([u,v]); x.lineWidth=3; x.strokeStyle='#000b'; x.strokeText(name,u,v); x.fillStyle='#fff'; x.fillText(name,u,v); }
    const p=g.player?.obj.position; if(p){ x.fillStyle='#ffd34d'; x.strokeStyle='#000'; x.beginPath(); x.arc((p.x-x0)/cell,(p.z-z0)/cell,8,0,7); x.fill(); x.stroke(); }
    c.onclick=e=>{ const r=c.getBoundingClientRect(); closeMap(); w.teleport(x0+(e.clientX-r.left)/r.width*nx*cell,z0+(e.clientY-r.top)/r.height*nz*cell); };
    const close=document.createElement('button'); close.textContent='Close map'; close.onclick=closeMap; screen.appendChild(close);
  };
  addEventListener('keydown',e=>{ if(e.code==='KeyM'&&g.playing&&g.world2===w) g.toggleMap(); });
  const button=g.hud.node('mapbtn','Map (M)'); button.style.pointerEvents='auto'; button.onclick=()=>g.toggleMap();
  const label=g.hud.node('ui bottom','');

  // ---- traffic and walkers: a fixed pool that follows the player around ----
  const cars=[], walkers=[], colours=['#d8d8d8','#22262c','#b3261e','#2457a6','#e3b21f','#2f7d5b','#ffffff'];
  for(let i=0;i<o.traffic;i++){ const c=carModel(colours[i%colours.length]); c.visible=false; g.scene.add(c); cars.push({obj:c,line:null,i:0,dir:1,t:0,speed:13+Math.random()*9}); }
  const skins=['#f1c9a5','#c98f65','#8d5a3b','#5f3b28'];
  for(let i=0;i<o.walkers;i++){ const p=personModel(colours[(i+2)%colours.length],skins[i%4],i%3?'#2e3a52':'#6d6450'); p.visible=false; g.scene.add(p); walkers.push({obj:p,dir:new THREE.Vector3(),flee:0,phase:i}); }
  // dress the player's own car and character with the same models
  const dress=(name,model,drop)=>{ const e=g.find(name); if(!e) return; if(e.obj.material) e.obj.material=new THREE.MeshBasicMaterial({visible:false}); e.children.forEach(c=>c.obj.visible=false); model.position.y=-drop; e.obj.add(model); return model; };
  let hero=null, dressed=false;
  const near=(p,r)=>{ const out=[]; for(const l of w.lines) for(let i=1;i<l.pts.length;i+=3){ const d=Math.hypot(l.pts[i][0]-p.x,l.pts[i][2]-p.z); if(d>80&&d<r) out.push([l,i]); } return out; };
  let spawnable=[], clock=0;
  const reset=(c,p)=>{ const pick=spawnable[Math.random()*spawnable.length|0]; if(!pick){ c.obj.visible=false; c.line=null; return; } [c.line,c.i]=pick; c.dir=Math.random()<0.5?1:-1; c.t=0; c.obj.visible=true; };
  const urban=zn=>zn>=6&&zn<=10;
  const placeWalker=(q,p)=>{ for(let n=0;n<12;n++){ const gx=Math.round((p.x+(Math.random()-0.5)*220)/64)*64+(Math.random()<0.5?5:-5), z=p.z+(Math.random()-0.5)*220; if(!urban(w.zoneAt(gx,z))||w.roadNear(gx,z,1)) continue; q.obj.position.set(gx,w.ground(gx,z)+0.15,z); q.dir.set(0,0,Math.random()<0.5?1:-1); q.obj.visible=true; return; } q.obj.visible=false; };
  g.stimulus=(type,pos)=>{ for(const q of walkers) if(q.obj.position.distanceTo(pos)<40){ q.dir.subVectors(q.obj.position,pos).setY(0).normalize(); q.flee=6; } };

  breakables(g,w);
  let dry=null, sunk=0;
  let inside=null, where='';
  const liftUp=g.hud.node('mapbtn lift','▲ Up (R)'), liftDown=g.hud.node('mapbtn lift down','▼ Down (T)'); let lift=0;
  liftUp.onclick=()=>lift=1; liftDown.onclick=()=>lift=-1; liftUp.hidden=liftDown.hidden=true;
  g.on('update',dt=>{
    if(!dressed){ dressed=true; dress('car',carModel('#d7261e'),0.45); hero=dress('hero',personModel('#e8a317','#d9a374'),0.9); }
    // buildings: open the ones nearby; indoors the camera goes first person
    const me0=g.player; if(me0?.body){ const want=g.input.hit('KeyR')?1:g.input.hit('KeyT')?-1:lift; lift=0; const q=me0.body.position;
      inside=w.rooms.update(q,want); g.indoors=!!inside&&me0.name!=='car';
      if(inside?.moveTo){ me0.body.position.set(...inside.moveTo); me0.body.velocity.setZero(); me0.obj.position.copy(me0.body.position); g.sound('click'); }
      liftUp.hidden=liftDown.hidden=!inside?.atLift;
      const now=inside?inside.b.seed+':'+inside.floor:''; if(now!==where){ where=now; clock=0; } }
    if(hero){ const m=g.input.move(), moving=Math.min(1,Math.hypot(m.x,m.y)); hero.userData.walk(g.time*9,moving); }
    // drove or walked into the sea: put the player back on the last dry ground
    const me=g.player; if(me){ const q=me.obj.position; if(w.ground(q.x,q.z)>0.6&&q.y>0.2){ dry=[q.x,q.z]; sunk=0; } else if(q.y<-0.4&&(sunk+=dt)>1.5&&dry){ sunk=0; w.teleport(...dry); g.message('Back on dry land'); } }
    const p=g.player?.obj.position||g.camera.position;
    w.stream(p,1);
    if((clock-=dt)<0){ clock=1.5; spawnable=near(p,420);
      let best=null, bd=1e9; for(const [name,x,z,r] of map.districts){ const d=Math.hypot(p.x-x,p.z-z)-r; if(d<bd){ bd=d; best=name; } }
      const zn=w.zoneAt(p.x,p.z), road=w.roadNear(p.x,p.z,8);
      label.textContent=inside?`Floor ${inside.floor+1} of ${inside.floors}${inside.label?' · '+inside.label:''}${inside.floors>1?' · lift at the back right':''}`:(bd<60?best:zn===3?'Everglades':zn===4?'Big Cypress Swamp':zn===5?'Mangrove Coast':zn<2?'Open water':zn===12?'Airfield':'South Florida')+(road?.line.name?' · '+road.line.name:''); }
    if(g.input.hit('KeyF')&&g.player) g.stimulus('shot',p);
    for(const c of cars){
      if(!c.line||c.obj.position.distanceTo(p)>520){ reset(c,p); continue; }
      const next=c.i+c.dir; if(next<0||next>=c.line.pts.length){ c.dir*=-1; continue; }
      const a=c.line.pts[c.i], b=c.line.pts[next], L=Math.hypot(b[0]-a[0],b[2]-a[2])||1;
      // slow for whatever is just ahead
      const hx=(b[0]-a[0])/L, hz=(b[2]-a[2])/L, ahead=(p.x-c.obj.position.x)*hx+(p.z-c.obj.position.z)*hz, side=Math.abs((p.x-c.obj.position.x)*hz-(p.z-c.obj.position.z)*hx);
      if(!(ahead>0&&ahead<14&&side<2.5)) c.t+=c.speed*dt/L;
      while(c.t>=1){ c.t-=1; c.i=next; }
      const off=c.line.w/4; // keep right
      c.obj.position.set(a[0]+(b[0]-a[0])*c.t-hz*off,a[1]+(b[1]-a[1])*c.t,a[2]+(b[2]-a[2])*c.t+hx*off); c.obj.rotation.y=Math.atan2(hx,hz);
    }
    for(const q of walkers){
      if(!q.obj.visible||q.obj.position.distanceTo(p)>170){ placeWalker(q,p); continue; }
      const sp=(q.flee>0?5:1.4)*dt; q.flee-=dt; const x=q.obj.position.x+q.dir.x*sp, z=q.obj.position.z+q.dir.z*sp;
      if(!urban(w.zoneAt(x,z))){ q.dir.multiplyScalar(-1); continue; }
      q.obj.position.set(x,w.ground(x,z)+0.15,z); q.obj.rotation.y=Math.atan2(q.dir.x,q.dir.z); q.phase+=dt*(q.flee>0?14:7); q.obj.userData.walk(q.phase,1);
    }
  });
}
