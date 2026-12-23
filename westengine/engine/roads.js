// Draws the road network (surfaces, markings, sidewalks, bridges), gives it collision and runs lane traffic.
import { THREE, CANNON } from '../vendor/vendor.js';
import { buildNetwork } from './roadmath.js';
import { material, rng } from './assets.js';

const sum=a=>a.reduce((x,y)=>x+y,0);
class Mesher {
  constructor(){ this.v=[]; this.uv=[]; this.i=[]; }
  point(p){ this.v.push(...p); this.uv.push(p[0]/6,p[2]/6); return this.v.length/3-1; }
  quad(a,b,c,d){ const k=[a,b,c,d].map(p=>this.point(p)); this.tri(k[0],k[1],k[2]); this.tri(k[0],k[2],k[3]); }
  tri(a,b,c){ const v=this.v, up=(v[b*3+2]-v[a*3+2])*(v[c*3]-v[a*3])-(v[b*3]-v[a*3])*(v[c*3+2]-v[a*3+2]); up>=0?this.i.push(a,b,c):this.i.push(a,c,b); }
  mesh(scene,mat,name){ if(!this.i.length) return; const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(this.v,3)); g.setAttribute('uv',new THREE.Float32BufferAttribute(this.uv,2)); g.setIndex(this.i); g.computeVertexNormals(); const m=new THREE.Mesh(g,mat); m.receiveShadow=true; m.name=name; scene.add(m); return m; }
}

export function buildRoads(g,cfg){
  const net=buildNetwork(cfg); g.roads=net; net.problems.forEach(p=>g.log('roads: '+p));
  const ground=(x,z)=>g.heightAt(x,z);
  // node heights follow the terrain, plus any bridge elevation
  const base=new Map([...net.nodes.values()].map(n=>[n.id,ground(...n.p)]));
  const baseFor=r=>{ if(r.edge){ const e=r.edge; return (u)=>base.get(e.from)+(base.get(e.to)-base.get(e.from))*u; } const y=base.get(r.joint.id); return ()=>y; };
  for(const r of net.ribbons){ const f=baseFor(r); r.rows.forEach((w,i)=>{ w.y=Math.max(r.edge&&!r.edge.spec.walk?f(i/(r.rows.length-1)):ground(...w.p),w.elev?-1e9:ground(...w.p))+w.e+0.12; if(r.joint) w.y=base.get(r.joint.id)+w.e+0.12; }); }
  for(const j of net.junctions) j.y=base.get(j.node.id)+j.elev+0.12;

  // cut the terrain to meet road level (bridges are left alone)
  if(g.flatten){ const spots=[]; for(const r of net.ribbons) for(const w of r.rows) if(w.e<1.5) spots.push([w.p[0],w.p[1],w.y-0.25,(w.cs.median+sum(w.cs.f)+sum(w.cs.b))/2+w.cs.shoulder+w.cs.sidewalk+1]);
    for(const j of net.junctions) if(j.elev<1.5) spots.push([...j.centre,j.y-0.25,Math.max(...j.arms.map(a=>Math.hypot(a.p[0]-j.centre[0],a.p[1]-j.centre[1])))+3]); g.flatten(spots); }

  const M={ asphalt:new Mesher(), dirt:new Mesher(), tiles:new Mesher(), walk:new Mesher(), white:new Mesher(), yellow:new Mesher(), rail:new Mesher() };
  const P=(w,off,lift=0)=>[w.p[0]+w.r[0]*off,w.y+lift,w.p[1]+w.r[1]*off];
  const band=(mesher,a,b,a0,a1,b0,b1,lift=0)=>mesher.quad(P(a,a0,lift),P(a,a1,lift),P(b,b1,lift),P(b,b0,lift));
  const ext=c=>{ const r=c.median/2+sum(c.f), l=c.median/2+sum(c.b), s=(l-r)/2; return {r:r+s,l:-l+s,s}; };
  const collide=(a,b,width)=>{ if(Math.max(a.y-ground(...a.p),b.y-ground(...b.p))<0.5) return; const d=new THREE.Vector3(b.p[0]-a.p[0],b.y-a.y,b.p[1]-a.p[1]), L=d.length(); if(L<0.05) return;
    const q=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(d,new THREE.Vector3(),new THREE.Vector3(0,1,0)));
    const body=new CANNON.Body({mass:0,shape:new CANNON.Box(new CANNON.Vec3(width,0.3,L/2+0.1))}); body.position.set((a.p[0]+b.p[0])/2,(a.y+b.y)/2-0.3,(a.p[1]+b.p[1])/2); body.quaternion.copy(q); g.world.addBody(body); };
  const under=(x,z,y,self)=>net.ribbons.some(o=>o!==self&&o.rows.some(w=>w.y<y-3&&Math.hypot(w.p[0]-x,w.p[1]-z)<ext(w.cs).r+w.cs.shoulder+2));

  for(const r of net.ribbons){
    const spec=r.spec, surf=M[spec.surface||'asphalt'], marked=!spec.surface; let pier=0;
    for(let i=1;i<r.rows.length;i++){
      const a=r.rows[i-1], b=r.rows[i], A=ext(a.cs), B=ext(b.cs), s=b.cs.shoulder;
      band(surf,a,b,A.l-a.cs.shoulder,A.r+s,B.l-s,B.r+s);
      for(const k of [-1,1]){ const ea=k<0?A.l-a.cs.shoulder:A.r+a.cs.shoulder, eb=k<0?B.l-s:B.r+s;
        if(b.cs.sidewalk>0.2){ band(M.walk,a,b,ea,ea+k*a.cs.sidewalk,eb,eb+k*b.cs.sidewalk,0.14); M.walk.quad(P(a,ea),P(a,ea,0.14),P(b,eb,0.14),P(b,eb)); }
        if(b.y-ground(...b.p)>2.5){ const oa=ea+k*a.cs.sidewalk, ob=eb+k*b.cs.sidewalk; M.rail.quad(P(a,oa,-0.8),P(a,oa,1),P(b,ob,1),P(b,ob,-0.8)); M.rail.quad(P(b,ob,-0.8),P(b,ob,1),P(a,oa,1),P(a,oa,-0.8)); } }
      if(marked){
        band(M.white,a,b,A.r-0.15,A.r,B.r-0.15,B.r,0.02);
        if(b.cs.b.length) band(M.white,a,b,A.l,A.l+0.15,B.l,B.l+0.15,0.02);
        if(!b.cs.f.length||!b.cs.b.length) band(M.yellow,a,b,A.l,A.l+0.15,B.l,B.l+0.15,0.02);
        else if(b.cs.median<0.5) for(const k of [-0.2,0.1]) band(M.yellow,a,b,A.s+k,A.s+k+0.1,B.s+k,B.s+k+0.1,0.02);
        else for(const k of [-1,1]) band(M.yellow,a,b,A.s+k*a.cs.median/2-0.07,A.s+k*a.cs.median/2+0.07,B.s+k*b.cs.median/2-0.07,B.s+k*b.cs.median/2+0.07,0.02);
        if((b.s%9)<4) for(const [dir,sg] of [['f',1],['b',-1]]) for(let k=1;k<b.cs[dir].length;k++){ const oa=A.s+sg*(a.cs.median/2+sum(a.cs[dir].slice(0,k))), ob=B.s+sg*(b.cs.median/2+sum(b.cs[dir].slice(0,k))); if(b.cs[dir][k]>1.5) band(M.white,a,b,oa-0.07,oa+0.07,ob-0.07,ob+0.07,0.02); }
      }
      collide(a,b,(B.r-B.l)/2+s+b.cs.sidewalk);
      pier+=b.s-a.s;
      if(pier>24&&b.y-ground(...b.p)>3&&!under(b.p[0],b.p[1],b.y,r)){ pier=0; const h=b.y-ground(...b.p)-0.4, m=new THREE.Mesh(new THREE.CylinderGeometry(1,1,h,10),material({texture:'concrete'})); m.position.set(b.p[0],ground(...b.p)+h/2,b.p[1]); m.castShadow=true; g.scene.add(m); }
    }
  }
  const lights=[];
  for(const j of net.junctions){
    const c=[j.centre[0],j.y,j.centre[1]], dirt=j.arms.every(a=>a.a.e.spec.surface), surf=dirt?M.dirt:M.asphalt;
    for(let i=0;i<j.surface.length;i++){ const a=j.surface[i], b=j.surface[(i+1)%j.surface.length]; surf.tri(surf.point(c),surf.point([a[0],j.y,a[1]]),surf.point([b[0],j.y,b[1]])); }
    for(const w of j.walks) for(let i=1;i<w.inner.length;i++) M.walk.quad(...[w.inner[i-1],w.inner[i],w.outer[i],w.outer[i-1]].map(p=>[p[0],j.y+0.14,p[1]]));
    if(dirt) continue;
    j.arms.forEach((q,i)=>{
      const o=q.out, r=[-o[1],o[0]], half=(q.cs.median+sum(q.cs.f)+sum(q.cs.b))/2, pt=(along,across)=>[q.p[0]+o[0]*along+r[0]*across,j.y+0.025,q.p[1]+o[1]*along+r[1]*across];
      const paint=(a0,a1,c0,c1)=>M.white.quad(pt(a0,c0),pt(a0,c1),pt(a1,c1),pt(a1,c0));
      if(j.arms.length>2&&q.cs.sidewalk>0.5) for(let x=-half+0.4;x<half-0.4;x+=1.2) paint(0.4,3,x,x+0.55);
      if(j.control!=='yield'){ const toward=net.side; // incoming lanes are on the drive side of traffic heading into the junction
        const incoming=q.a.end==='to'?q.cs.f:q.cs.b; if(incoming.length) paint(3.5,3.9,...[0,-toward*half].sort((a,b)=>a-b)); }
      if(j.control==='lights'){ const px=-net.side*(half+q.cs.shoulder+0.6), pos=pt(1,px); const pole=new THREE.Mesh(new THREE.BoxGeometry(0.18,4.5,0.18),material({color:'#2c2f36'})); pole.position.set(pos[0],j.y+2.25,pos[2]); g.scene.add(pole);
        const lamp=new THREE.Mesh(new THREE.BoxGeometry(0.45,0.9,0.45),new THREE.MeshBasicMaterial({color:'#330000'})); lamp.position.set(pos[0],j.y+4.6,pos[2]); g.scene.add(lamp); lights.push({j,i,lamp}); }
    });
  }
  const paintMat=c=>{ const m=material({color:c,roughness:0.6,double:true}); m.polygonOffset=true; m.polygonOffsetFactor=-3; return m; };
  M.asphalt.mesh(g.scene,material({texture:'asphalt',double:true}),'road'); M.dirt.mesh(g.scene,material({texture:'dirt',double:true}),'road-dirt'); M.tiles.mesh(g.scene,material({texture:'tiles',double:true}),'footpath');
  M.walk.mesh(g.scene,material({texture:'concrete',double:true}),'sidewalk'); M.white.mesh(g.scene,paintMat('#eef0ee'),'paint'); M.yellow.mesh(g.scene,paintMat('#e6b422'),'paint-yellow'); M.rail.mesh(g.scene,material({color:'#8d9096'}),'rail');
  traffic(g,net,cfg,lights);
}

// signal phase: opposite arms share green
function green(j,i,time){
  const o=j.arms[i].out, first=j.arms[0].out, group=Math.abs(o[0]*first[0]+o[1]*first[1])>0.7?0:1, t=time%24;
  return group===0?t<10:t>=12&&t<22;
}

function traffic(g,net,cfg,lights){
  const r=rng(cfg.seed||1), drivable=net.lanes.map((l,i)=>i).filter(i=>{ const l=net.lanes[i]; return !l.walk&&!l.junction&&l.full&&l.next.length; });
  const measure=l=>l.s??=l.pts.reduce((s,p,i)=>(i&&s.push(s[i-1]+Math.hypot(p[0]-l.pts[i-1][0],p[1]-l.pts[i-1][1])),s),[0]);
  const height=l=>l.ys??=l.pts.map((p,i)=>{ // lane height from the nearest road row or junction
    let best=1e18,y=g.heightAt(p[0],p[1]); for(const rb of net.ribbons) for(const w of rb.rows){ const d=(w.p[0]-p[0])**2+(w.p[1]-p[1])**2; if(d<best&&Math.abs(w.e-l.elev[i])<2){ best=d; y=w.y; } } return l.junction?l.junction.y:y; });
  const cars=[];
  const n=Math.min(cfg.traffic||0,drivable.length);
  for(let k=0;k<n;k++){
    const id=drivable.splice(Math.floor(r()*drivable.length),1)[0], car=new THREE.Group(), col=new THREE.Color().setHSL(r(),0.6,0.45);
    const body=new THREE.Mesh(new THREE.BoxGeometry(1.8,0.8,4),material({color:'#'+col.getHexString(),metalness:0.4,roughness:0.35})); body.position.y=0.75;
    const top=new THREE.Mesh(new THREE.BoxGeometry(1.6,0.6,2),material({color:'#20262f',roughness:0.2})); top.position.set(0,1.4,-0.2); car.add(body,top); car.traverse(o=>o.castShadow=true); g.scene.add(car);
    cars.push({lane:id,next:null,d:0,v:0,mesh:car});
  }
  const pick=l=>l.next.length?l.next[Math.floor(r()*l.next.length)]:null;
  const place=c=>{ const l=net.lanes[c.lane], s=measure(l), ys=height(l); let i=1; while(i<s.length-1&&s[i]<c.d) i++; const t=Math.min(1,(c.d-s[i-1])/((s[i]-s[i-1])||1)), a=l.pts[i-1], b=l.pts[i];
    c.mesh.position.set(a[0]+(b[0]-a[0])*t,ys[i-1]+(ys[i]-ys[i-1])*t,a[1]+(b[1]-a[1])*t); c.mesh.rotation.y=Math.atan2(b[0]-a[0],b[1]-a[1]); };
  cars.forEach(place);
  let time=0;
  g.on('update',dt=>{
    time+=dt;
    for(const {j,i,lamp} of lights) lamp.material.color.set(green(j,i,time)?'#22dd55':'#dd2222');
    for(const c of cars){
      const l=net.lanes[c.lane], end=measure(l)[l.pts.length-1]; c.next??=pick(l);
      const dir=[Math.sin(c.mesh.rotation.y),Math.cos(c.mesh.rotation.y)], p=c.mesh.position; let room=1e9;
      const obstacle=o=>{ const x=o.x-p.x,z=o.z-p.z, ahead=x*dir[0]+z*dir[1]; if(ahead>0.5&&ahead<30&&Math.abs(x*dir[1]-z*dir[0])<2&&Math.abs(o.y-p.y)<3) room=Math.min(room,ahead-6); };
      cars.forEach(o=>o!==c&&obstacle(o.mesh.position)); if(g.player) obstacle(g.player.obj.position); g.people?.forEach(q=>obstacle(q.obj.position));
      const nx=c.next===null?null:net.lanes[c.next];
      if(nx?.junction&&end-c.d<12){ const j=nx.junction, left=end-c.d;
        if(j.control==='lights'){ if(!green(j,nx.from,time)) room=Math.min(room,left-1); }
        else { j.holder??=null; const h=j.holder; if(h&&h!==c&&cars.includes(h)) room=Math.min(room,left-1); else j.holder=c; } }
      const want=Math.max(0,Math.min(l.speed,room*1.2)); c.v+=Math.max(-18*dt,Math.min(5*dt,want-c.v)); c.d+=c.v*dt;
      if(c.d>=end){ if(c.next===null){ c.lane=drivable.length?drivable[Math.floor(r()*drivable.length)]:c.lane; c.d=0; }
        else { if(l.junction?.holder===c) l.junction.holder=null; c.lane=c.next; c.d-=end; } c.next=null; }
      place(c);
    }
  });
}
