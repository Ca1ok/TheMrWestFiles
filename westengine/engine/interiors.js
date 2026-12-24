// Every building is enterable. From far away it is part of the chunk's merged shell; when the player comes
// close that part is hidden and a hollow version is built: walls, windows, a doorway, floors and rooms.
import { THREE, CANNON } from '../vendor/vendor.js';
import { rng } from './assets.js';

const T=0.22, col=c=>new THREE.Color(c);
const PALETTE={ wall:col('#f2eee6'), floorWood:col('#a9794f'), floorTile:col('#cfccc4'), floorConcrete:col('#8e8f8c'), carpet:col('#66707f'), ceil:col('#f7f6f2'), glass:col('#9fd0ea'),
  wood:col('#8a5a34'), dark:col('#33383f'), white:col('#f6f6f4'), fabric:col('#3f6f8c'), red:col('#a84a3f'), green:col('#4c7a4a'), steel:col('#aeb5bc'), crate:col('#b58a52') };

// ---- floor plans, in local metres: x across the front, z from back (-) to front (+, where the door is) ----
function plan(kind,floor,w,d,r,fh0=3.2){
  const walls=[], props=[], labels=[];
  const a=w/2-T, b=d/2-T;
  // a partition from (x1,z1) to (x2,z2), axis aligned, with an optional doorway at fraction `gap`
  const part=(x1,z1,x2,z2,gap)=>{ const along=x1!==x2, L=Math.abs(along?x2-x1:z2-z1); if(gap==null||L<1.6){ if(gap==null) walls.push([x1,z1,x2,z2]); return; } const c=Math.max(0.75,Math.min(L-0.75,L*gap)), dir=Math.sign(along?x2-x1:z2-z1), at=s=>along?[x1+dir*s,z1]:[x1,z1+dir*s]; if(c-0.6>0.05) walls.push([x1,z1,...at(c-0.6)]); if(L-c-0.6>0.05) walls.push([...at(c+0.6),x2,z2]); };
  const put=(x,z,sx,sy,sz,colour,lift=0)=>{ if(Math.abs(x)+sx/2<=a+0.01&&Math.abs(z)+sz/2<=b+0.01) props.push({x,z,w:sx,h:sy,d:sz,c:colour,lift}); };
  const bed=(x,z)=>{ put(x,z,1.6,0.45,2.1,PALETTE.wood); put(x,z+0.15,1.5,0.18,1.7,PALETTE.fabric,0.45); put(x,z-0.8,1.3,0.16,0.4,PALETTE.white,0.45); };
  const sofa=(x,z,face=1)=>{ put(x,z,2.2,0.45,0.9,PALETTE.fabric); put(x,z-face*0.35,2.2,0.55,0.22,PALETTE.fabric,0.45); put(x,z+face*1.2,1.1,0.4,0.6,PALETTE.wood); };
  const table=(x,z)=>{ put(x,z,1.4,0.08,0.9,PALETTE.wood,0.72); put(x,z,0.12,0.72,0.12,PALETTE.dark); for(const s of [-0.85,0.85]) put(x,z+s,0.45,0.45,0.45,PALETTE.red); };
  const kitchen=(x,z,len)=>{ put(x,z,len,0.9,0.65,PALETTE.white); put(x,z,len,0.06,0.68,PALETTE.dark,0.9); put(x+len/2-0.45,z,0.75,1.9,0.68,PALETTE.steel); };
  const bathroom=(x,z,sx,sz)=>{ put(x-sx/4,z-sz/4,0.45,0.42,0.6,PALETTE.white); put(x+sx/4,z-sz/4,0.6,0.85,0.45,PALETTE.white); put(x,z+sz/5,Math.min(1.6,sx*0.7),0.5,0.75,PALETTE.white); };
  const desk=(x,z)=>{ put(x,z,1.4,0.06,0.7,PALETTE.wood,0.74); put(x,z,1.3,0.74,0.08,PALETTE.dark); put(x,z-0.1,0.55,0.34,0.05,PALETTE.dark,0.8); put(x,z+0.65,0.5,0.48,0.5,PALETTE.fabric); };
  let floorColour=PALETTE.floorTile;

  if(kind==='house'){
    floorColour=PALETTE.floorWood; const mid=-d*0.04, split=w*0.08;
    part(-a,mid,a,mid,0.5+split/w);                                       // front living space / back bedrooms
    part(split,-b,split,mid,null); const bath=Math.max(2,b+mid-3.2);
    part(-a,mid-0.01,-a+0.01,mid,null);
    sofa(-w*0.24,b-1.2,-1); put(-w*0.24,mid+0.4,1.4,0.5,0.4,PALETTE.dark); table(w*0.22,(mid+b)/2); kitchen(w*0.24,mid+0.45,Math.min(3,w*0.3));
    bed(-w*0.25,-b+1.3); put(-a+0.4,mid-0.6,0.6,1.8,1,PALETTE.wood);
    if(w>9.5){ part(split,-b+2.4,a,-b+2.4,0.3); bathroom((split+a)/2,-b+1.2,a-split,2.4); bed(w*0.28,mid-1.4); } else bathroom(w*0.25,-b+1.4,a-split,2.6);
  } else if(kind==='flats'&&floor>0){
    floorColour=PALETTE.floorWood; const half=1.1, n=Math.max(1,Math.floor(w/8)), uw=(2*a)/n;
    for(const s of [-1,1]){ // two rows of apartments off a central corridor
      for(let i=0;i<n;i++){ const x0=-a+i*uw, cx=x0+uw/2, depth=b-half; part(x0,s*half,x0+uw,s*half,0.5); if(i) part(x0,s*half,x0,s*b,null);
        if(depth>4.5){ const cut=s*(half+depth*0.5); part(x0,cut,x0+uw,cut,0.25); sofa(cx+uw*0.18,s*(half+1),s); kitchen(cx-uw*0.2,s*(half+depth*0.5-0.45),Math.min(2.4,uw*0.35)); bed(cx+uw*0.2,s*(b-1.3)); bathroom(x0+1.3,s*(b-1.3),2.4,2.4); }
        else { bed(cx+uw*0.22,s*(b-1.2)); table(cx-uw*0.2,s*(half+depth/2)); } } }
    labels.push('Apartments');
  } else if(kind==='office'||kind==='glass'||kind==='flats'){
    if(floor===0){ // lobby: reception, seating, planters
      put(0,-b*0.25,Math.min(5,w*0.3),1.05,0.8,PALETTE.wood); put(0,-b*0.25-1,0.5,0.9,0.5,PALETTE.dark); for(const s of [-1,1]){ sofa(s*w*0.3,b*0.35,-1); put(s*(a-0.8),b-0.9,0.7,0.6,0.7,PALETTE.dark); put(s*(a-0.8),b-0.9,0.9,0.9,0.9,PALETTE.green,0.6); }
      for(const s of [-1,1]) for(let z=-b+3;z<=b*0.05;z+=5){ if(a>8){ sofa(s*(a-3),z,1); } }
      for(let x=-a+4;x<=a-4;x+=8) if(Math.abs(x)>4) put(x,0,0.7,fh0-0.2,0.7,PALETTE.steel);
      if(a>10) for(let x=-3;x<=3;x+=1.5) put(x,b*0.15,0.2,1,0.9,PALETTE.steel);
      labels.push('Lobby'); }
    else { floorColour=PALETTE.carpet; const room=Math.min(5.5,w*0.3), deep=Math.min(5,d*0.32);
      part(-a,-b+deep,-a+room,-b+deep,0.7); part(-a+room,-b,-a+room,-b+deep,null); table(-a+room/2,-b+deep/2);   // meeting room
      part(a-room,-b+deep,a,-b+deep,0.3); part(a-room,-b,a-room,-b+deep,null); bathroom(a-room/2,-b+deep/2,room,deep); // washrooms
      for(let x=-a+1.6;x<=a-1.6;x+=2.7) for(let z=-b+deep+1.4;z<=b-1.6;z+=2.6) if(Math.hypot(x,z)>3&&r()<0.85) desk(x,z);
      labels.push('Offices'); }
  } else if(kind==='terminal'){
    floorColour=PALETTE.floorTile;
    for(let z=-b+4;z<=b-4;z+=7){ for(const u of [-1.2,0,1.2]) put(a*0.45,z+u,0.7,0.45,0.9,PALETTE.fabric); put(-a*0.5,z,0.9,1.05,3,PALETTE.wood); put(-a*0.5-0.7,z,0.5,0.9,0.5,PALETTE.dark); put(-a*0.5,z,0.1,0.5,1.6,PALETTE.dark,1.5); }
    labels.push('Departures');
  } else { // warehouses, hangars, halls
    floorColour=PALETTE.floorConcrete;
    for(let x=-a+3;x<=a-5;x+=4.2) for(let z=-b+2;z<=b-5;z+=3.4){ put(x,z,1.1,0.1,3,PALETTE.steel,1.6); put(x,z,1.1,0.1,3,PALETTE.steel,3); for(const s of [-1.4,1.4]) put(x,z+s,0.12,3.1,0.12,PALETTE.dark); if(r()<0.8) put(x,z,0.9,0.8+r()*0.5,0.9+r(),PALETTE.crate,r()<0.5?0:1.7); }
    if(a>7){ part(a-6,b-5,a,b-5,0.5); part(a-6,b-5,a-6,b,null); desk(a-3,b-3); }
  }
  return { walls, props, labels, floorColour };
}

export function interiors(g,{Batch,solid}){
  const near=[], open=new Map(); // near: every building record in loaded chunks
  const glassMat=new THREE.MeshStandardMaterial({color:'#9fd0ea',transparent:true,opacity:0.28,roughness:0.08,metalness:0.4,side:THREE.DoubleSide,depthWrite:false});
  const inside=new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.9,side:THREE.DoubleSide,emissive:'#ffffff',emissiveIntensity:0});
  // rooms are lit evenly, so sun shadows never leave them black
  inside.onBeforeCompile=s=>{ s.fragmentShader=s.fragmentShader.replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * 0.33;'); };
  const local=(b,x,z)=>{ const c=Math.cos(b.yaw), s=Math.sin(b.yaw), dx=x-b.x, dz=z-b.z; return [dx*c-dz*s, dx*s+dz*c]; };
  const world=(b,u,v)=>{ const c=Math.cos(b.yaw), s=Math.sin(b.yaw); return [b.x+u*c+v*s, b.z-u*s+v*c]; };

  const hide=(b,on)=>{ for(const r of b.ranges){ const p=r.mesh.geometry.attributes.position; if(on){ r.saved??=p.array.slice(r.from*3,r.to*3); for(let i=r.from;i<r.to;i++) p.setXYZ(i,p.getX(r.from),p.getY(r.from),p.getZ(r.from)); } else if(r.saved) p.array.set(r.saved,r.from*3); p.needsUpdate=true; } };

  function construct(b,floor){
    const group=new THREE.Group(), bodies=[], walls=new Batch(), glass=new Batch(), room=new Batch();
    const F=b.floors, fh=(b.top-b.base)/F, a=b.w/2, d=b.d/2, shell=col(b.colour);
    const box=(batch,u,y,v,w,h,dp,c,collide)=>{ const [x,z]=world(b,u,v); batch.box(x,y,z,w,h,dp,b.yaw,c); if(collide){ const body=new CANNON.Body({mass:0,shape:new CANNON.Box(new CANNON.Vec3(w/2,h/2,dp/2))}); body.position.set(x,y+h/2,z); body.quaternion.setFromEuler(0,b.yaw,0); g.world.addBody(body); bodies.push(body); } };
    // outside walls on every storey, with real window openings; the doorway is in the front
    for(let f=0;f<F;f++){ const y=b.base+f*fh, solidHere=Math.abs(f-floor)<=0;
      for(const [len,at] of [[b.w,(s,o)=>[s,d-o]],[b.w,(s,o)=>[s,-d+o]],[b.d,(s,o)=>[a-o,s]],[b.d,(s,o)=>[-a+o,s]]].map((v,i)=>[v[0],v[1]])){
        const alongX=len===b.w&&at(1,0)[0]===1, front=alongX&&at(0,0)[1]>0, n=Math.max(1,Math.round(len/3.2)), bay=len/n;
        const piece=(s0,s1,y0,y1,c,o=T/2,th=T,collide=solidHere,batch=walls)=>{ if(s1-s0<0.02||y1-y0<0.02) return; const [u,v]=at((s0+s1)/2,o); box(batch,u,y+y0,v,alongX?s1-s0:th,y1-y0,alongX?th:s1-s0,c,collide); };
        for(let i=0;i<n;i++){ const s0=-len/2+i*bay, s1=s0+bay, door=f===0&&front&&i===b.doorBay(n);
          if(door){ const c=(s0+s1)/2, hw=Math.min(1.15,bay/2-0.15); piece(s0,c-hw,0,fh,shell); piece(c+hw,s1,0,fh,shell); piece(c-hw,c+hw,2.5,fh,shell); continue; }
          const m=b.kind==='glass'?0.12:b.kind==='shed'?bay*0.3:bay*0.22, sill=b.kind==='glass'?0.35:b.kind==='shed'?2.4:0.95, head=Math.min(fh-0.35,b.kind==='shed'?fh-0.6:2.5);
          piece(s0,s0+m,0,fh,shell); piece(s1-m,s1,0,fh,shell); piece(s0+m,s1-m,0,Math.min(sill,head),shell); piece(s0+m,s1-m,head,fh,shell);
          if(head>sill) piece(s0+m,s1-m,sill,head,PALETTE.glass,T/2,0.05,solidHere,glass); } }
    }
    // roof
    box(walls,0,b.top,0,b.w+0.3,0.25,b.d+0.3,col('#8d8f93'),false);
    if(b.kind==='house'){ const [x0,z0]=world(b,-a*0.45,0),[x1,z1]=world(b,a*0.45,0), c=[[-a-0.4,d+0.4],[a+0.4,d+0.4],[a+0.4,-d-0.4],[-a-0.4,-d-0.4]].map(([u,v])=>{ const [x,z]=world(b,u,v); return [x,b.top+0.2,z]; }), R0=[x0,b.top+2.2,z0], R1=[x1,b.top+2.2,z1], rc=col('#b5563f'); walls.quad(c[0],c[1],R1,R0,rc); walls.quad(c[2],c[3],R0,R1,rc); walls.quad(c[1],c[2],R1,R1,rc); walls.quad(c[3],c[0],R0,R0,rc); }
    // the storey the player is on
    const y=b.base+floor*fh, p=plan(b.kind,floor,b.w,b.d,rng(b.seed+floor*97),fh);
    box(room,0,y-0.2,0,b.w-T,0.21,b.d-T,p.floorColour,true);
    box(room,0,y+fh-0.12,0,b.w-T*2,0.1,b.d-T*2,PALETTE.ceil,false);
    for(const [x1,z1,x2,z2] of p.walls){ const L=Math.hypot(x2-x1,z2-z1); if(L<0.1) continue; box(room,(x1+x2)/2,y,(z1+z2)/2,x1!==x2?L:0.14,fh-0.14,x1!==x2?0.14:L,PALETTE.wall,true); }
    const [dx]=b.doorLocal();
    for(const q of p.props){ if(floor===0&&Math.abs(q.x-dx)<1.4+q.w/2&&q.z+q.d/2>d-3) continue; box(room,q.x,y+q.lift,q.z,q.w,q.h,q.d,q.c,q.lift<0.3&&q.h>0.35&&q.w*q.d>0.3); }
    for(let lx=-a+2.5;lx<a-1.5;lx+=5) for(let lz=-d+2.5;lz<d-1.5;lz+=5) box(room,lx,y+fh-0.17,lz,1.2,0.05,0.35,col('#ffffff'),false);
    if(F>1){ box(room,b.lift[0],y,b.lift[1]-0.9,1.8,fh-0.14,0.15,PALETTE.steel,false); box(room,b.lift[0],y+0.01,b.lift[1],1.6,0.03,1.4,col('#e8b71f'),false); }
    // a ramp up to the doorway
    { const ground=g.world2.ground(...world(b,dx,d+1.6)), rise=b.base-ground; if(rise>0.05){ const run=Math.max(1.6,rise*3), [x,z]=world(b,dx,d+run/2), body=new CANNON.Body({mass:0,shape:new CANNON.Box(new CANNON.Vec3(1.2,0.08,Math.hypot(run,rise)/2))}); body.position.set(x,(b.base+ground)/2-0.06,z); body.quaternion.setFromEuler(Math.atan2(rise,run),b.yaw,0,'YXZ'); g.world.addBody(body); bodies.push(body); box(room,dx,ground-0.3,d+run/2,2.4,rise/2+0.3,run,PALETTE.floorTile,false); } }
    for(const [batch,mat,cast] of [[walls,solid,true],[glass,glassMat,false],[room,inside,false]]){ const m=batch.mesh(mat,cast); if(m){ if(!cast) m.receiveShadow=false; group.add(m); } }
    g.scene.add(group); return { group, bodies, floor, label:p.labels[0]||'' };
  }

  const dispose=o=>{ o.group.removeFromParent(); o.group.traverse(m=>m.geometry?.dispose()); o.bodies.forEach(x=>g.world.removeBody(x)); };
  const close=b=>{ const o=open.get(b); if(!o) return; dispose(o); open.delete(b); hide(b,false); if(b.body&&b.alive) g.world.addBody(b.body); };
  const enter=(b,floor)=>{ const o=open.get(b); if(o) dispose(o); else { hide(b,true); if(b.body) g.world.removeBody(b.body); } open.set(b,construct(b,floor)); };

  return {
    // a chunk hands over its buildings; `forget` is called when it unloads
    add(b){ b.alive=true; const front=b.d/2;
      b.floors=Math.max(1,Math.round((b.top-b.base)/3.2));
      b.doorBay=n=>Math.floor(n/2);
      b.doorLocal=()=>{ const n=Math.max(1,Math.round(b.w/3.2)); return [-b.w/2+(b.doorBay(n)+0.5)*b.w/n, front]; };
      b.lift=[b.w/2-1.6,-b.d/2+Math.min(b.d/2,6.6)]; near.push(b); return b; },
    forget(list){ for(const b of list){ b.alive=false; close(b); const i=near.indexOf(b); if(i>=0) near.splice(i,1); } },
    door(b,out=1.2){ const [u,v]=b.doorLocal(); return world(b,u,v+out); },
    open, list:near,
    update(pos,wantLift){
      let current=null; const close_=[];
      const storey=(b,isIn)=>isIn?Math.max(0,Math.min(b.floors-1,Math.floor((pos.y-b.base)/((b.top-b.base)/b.floors)))):0;
      for(const b of near){ const [u,v]=local(b,pos.x,pos.z), gap=Math.max(Math.abs(u)-b.w/2,Math.abs(v)-b.d/2);
        const isIn=gap<-T&&pos.y>b.base-1&&pos.y<b.top+1; if(isIn) current=b;
        if(gap<14||(open.has(b)&&gap<=22)) close_.push({b,gap,isIn}); else if(open.has(b)) close(b);
      }
      // only the nearest few are built in full, so the one being walked up to is always among them
      close_.sort((a,b)=>a.gap-b.gap);
      close_.forEach(({b,isIn},i)=>{ const o=open.get(b); if(i>=6){ if(o) close(b); return; } const f=storey(b,isIn); if(!o||o.floor!==f) enter(b,f); });
      if(!current) return null;
      const o=open.get(current), [u,v]=local(current,pos.x,pos.z), atLift=current.floors>1&&Math.hypot(u-current.lift[0],v-current.lift[1])<1.8;
      let moveTo=null;
      if(atLift&&wantLift){ const f=Math.max(0,Math.min(current.floors-1,o.floor+wantLift)); if(f!==o.floor){ enter(current,f); const [x,z]=world(current,...current.lift); moveTo=[x,current.base+f*(current.top-current.base)/current.floors+1,z]; } }
      return { b:current, floor:open.get(current).floor, floors:current.floors, atLift, moveTo, label:open.get(current).label };
    },
  };
}
