// Procedural world builders: one short JSON entry -> thousands of objects.
import { THREE, CANNON, mergeGeometries } from '../vendor/vendor.js';
import { GENERATORS } from './schema.js';
import { rng, material, BUILTIN } from './assets.js';
import { buildRoads } from './roads.js';
import { buildBuildings } from './buildings.js';
import { buildPeople } from './people.js';
import { buildWorld } from './world.js';
import { worldLife } from './worldlife.js';

function noise2(seed){
  const r=rng(seed), T=Array.from({length:65536},r), v=(x,y)=>T[(x&255)+(y&255)*256], f=t=>t*t*(3-2*t);
  return (x,y)=>{ const i=Math.floor(x),j=Math.floor(y),a=f(x-i),b=f(y-j); return THREE.MathUtils.lerp(THREE.MathUtils.lerp(v(i,j),v(i+1,j),a),THREE.MathUtils.lerp(v(i,j+1),v(i+1,j+1),a),b); };
}

const make = {
  async world(g,o){ worldLife(g,o,await buildWorld(g,o)); },
  buildings(g,o){ buildBuildings(g,o); },
  npcs(g,o){ buildPeople(g,o); },
  roads(g,o){ buildRoads(g,o); },
  terrain(g,o){
    const n=noise2(o.seed), S=o.size, N=o.segments, e=S/N;
    const h=(x,z)=>{ let v=0,a=1,f=1/o.feature; for(let k=0;k<4;k++){ v+=(n(x*f+50,z*f+50)-0.5)*a; a*=0.45; f*=2.1; } const t=THREE.MathUtils.smoothstep(Math.hypot(x,z),o.flat,o.flat*2.2); return v*o.height*1.6*t; };
    const geo=new THREE.PlaneGeometry(S,S,N,N).rotateX(-Math.PI/2), p=geo.attributes.position, col=[];
    for(let i=0;i<p.count;i++){ const x=p.getX(i),z=p.getZ(i),y=h(x,z); p.setY(i,y);
      const c=new THREE.Color(y<o.water+1.2?'#e3d29a':y>o.height*0.45?'#a39c92':'#ffffff'); col.push(c.r,c.g,c.b); }
    geo.setAttribute('color',new THREE.Float32BufferAttribute(col,3)); geo.computeVertexNormals();
    const m=material(o.material,g.doc.materials); m.vertexColors=true; if(m.map) m.map.repeat.set(S/8,S/8);
    const mesh=new THREE.Mesh(geo,m); mesh.receiveShadow=true; mesh.name='terrain'; g.scene.add(mesh);
    let body; const collider=()=>{ if(body) g.world.removeBody(body);
      const data=[]; for(let i=0;i<=N;i++){ data.push([]); for(let j=0;j<=N;j++) data[i].push(p.getY((N-j)*(N+1)+i)); }
      body=new CANNON.Body({mass:0,shape:new CANNON.Heightfield(data,{elementSize:e})}); body.quaternion.setFromEuler(-Math.PI/2,0,0); body.position.set(-S/2,0,S/2); g.world.addBody(body); };
    collider();
    // roads cut and fill the ground to their own level: spots are [x, z, height, radius]
    g.flatten=spots=>{ const best=new Map();
      for(const [x,z,y,rad] of spots){ const reach=rad+e*1.5+8;
        for(let i=Math.max(0,Math.floor((x-reach+S/2)/e));i<=Math.min(N,Math.ceil((x+reach+S/2)/e));i++) for(let j=Math.max(0,Math.floor((z-reach+S/2)/e));j<=Math.min(N,Math.ceil((z+reach+S/2)/e));j++){
          const k=j*(N+1)+i, d=Math.max(0,Math.hypot(p.getX(k)-x,p.getZ(k)-z)-rad-e); if(d>8) continue; const w=1-d/8, old=best.get(k);
          if(!old||w>old.w||(w===old.w&&y<old.y)) best.set(k,{w,y}); } }
      for(const [k,{w,y}] of best) p.setY(k,p.getY(k)+(y-p.getY(k))*w);
      p.needsUpdate=true; geo.computeVertexNormals(); collider(); };
    // height on the rendered triangles
    g.heightAt=(x,z)=>{ const gx=THREE.MathUtils.clamp((x+S/2)/e,0,N-1e-6), gz=THREE.MathUtils.clamp((z+S/2)/e,0,N-1e-6), i=Math.floor(gx), j=Math.floor(gz), a=gx-i, b=gz-j, Y=(u,w)=>p.getY(w*(N+1)+u);
      return a+b<=1 ? Y(i,j)+(Y(i+1,j)-Y(i,j))*a+(Y(i,j+1)-Y(i,j))*b : Y(i+1,j+1)+(Y(i,j+1)-Y(i+1,j+1))*(1-a)+(Y(i+1,j)-Y(i+1,j+1))*(1-b); };
    if(o.water!==null&&o.water!==false){ const w=new THREE.Mesh(new THREE.PlaneGeometry(S*3,S*3).rotateX(-Math.PI/2),material({color:'#2f7fb5',opacity:0.82,roughness:0.15,metalness:0.2})); w.position.y=o.water; g.scene.add(w); }
  },
  city(g,o){
    const r=rng(o.seed), [cx,cz]=o.center, clearOfRoads=(x,z,rad)=>!g.roads?.ribbons.some(rb=>rb.rows.some(w=>Math.hypot(w.p[0]-x,w.p[1]-z)<rad+12)), step=o.block+o.road, n=Math.ceil(o.radius/step);
    const walls=[], roads=[], walks=[];
    const slab=(list,w,d,x,z,lift)=>{ const q=new THREE.PlaneGeometry(w,d,Math.ceil(w/6),Math.ceil(d/6)).rotateX(-Math.PI/2).translate(x,0,z), p=q.attributes.position, uv=q.attributes.uv;
      for(let i=0;i<p.count;i++){ p.setY(i,g.heightAt(p.getX(i),p.getZ(i))+lift); uv.setXY(i,p.getX(i)/6,p.getZ(i)/6); } list.push(q); };
    for(let i=-n;i<=n;i++) for(let j=-n;j<=n;j++){
      const x=cx+i*step, z=cz+j*step, t=Math.hypot(i*step,j*step)/o.radius; if(t>1) continue;
      if(o.road>0){ slab(roads,o.road,step,x+step/2,z,0.08); slab(roads,step,o.road,x,z+step/2,0.09); }
      if(Math.hypot(x,z)<o.clear) continue;
      if(o.road>0) slab(walks,o.block,o.block,x,z,0.12);
      const split=t<0.3?1:2, cell=(o.block-6)/split;
      for(let a=0;a<split;a++) for(let b=0;b<split;b++){
        if(r()>o.density) continue;
        const w=cell*(0.6+r()*0.3), d=cell*(0.6+r()*0.3), bx=x-(o.block-6)/2+cell*(a+0.5), bz=z-(o.block-6)/2+cell*(b+0.5);
        const hh=Math.max(5,o.maxHeight*(t<0.3?0.45+r()*0.55:t<0.65?0.12+r()*0.2:0.06+r()*0.08)), y=g.heightAt(bx,bz);
        if(!clearOfRoads(bx,bz,Math.max(w,d)/2)) continue;
        (g.blocks??=[]).push([bx-w/2,bz-d/2,bx+w/2,bz+d/2]);
        const q=new THREE.BoxGeometry(w,hh+2,d), uv=q.attributes.uv, nr=q.attributes.normal, tint=new THREE.Color().setHSL(r(),0.15+r()*0.2,0.55+r()*0.25), col=[];
        for(let k=0;k<uv.count;k++){ const top=Math.abs(nr.getY(k))>0.5, span=Math.abs(nr.getX(k))>0.5?d:w; uv.setXY(k,top?0.01:uv.getX(k)*Math.max(1,Math.round(span/12)),top?0.01:uv.getY(k)*Math.max(1,Math.round(hh/13))); col.push(tint.r,tint.g,tint.b); }
        q.setAttribute('color',new THREE.Float32BufferAttribute(col,3)); walls.push(q.translate(bx,y+hh/2-1,bz));
        const body=new CANNON.Body({mass:0,shape:new CANNON.Box(new CANNON.Vec3(w/2,hh/2+1,d/2))}); body.position.set(bx,y+hh/2-1,bz); g.world.addBody(body);
      }
    }
    const add=(list,def,shadow,vc)=>{ if(!list.length) return; const m=material(def); m.vertexColors=!!vc; const mesh=new THREE.Mesh(mergeGeometries(list),m); mesh.receiveShadow=true; mesh.castShadow=shadow; mesh.name='city'; g.scene.add(mesh); };
    add(walls,{texture:'windows',roughness:0.45,metalness:0.15},true,true); add(roads,{texture:'asphalt'}); add(walks,{texture:'tiles'});
  },
  path(g,o){
    let pts=o.points.map(([x,z])=>new THREE.Vector3(x,0,z));
    const curve=o.smooth?new THREE.CatmullRomCurve3(pts,false,'centripetal'):pts.slice(1).reduce((c,p,i)=>(c.add(new THREE.LineCurve3(pts[i],p)),c),new THREE.CurvePath());
    const n=Math.ceil(curve.getLength()/2), v=[], uv=[], idx=[]; let dist=0, prev=null;
    for(let i=0;i<=n;i++){ const p=curve.getPointAt(i/n), t=curve.getTangentAt(i/n), side=new THREE.Vector3(-t.z,0,t.x).normalize(); if(prev) dist+=p.distanceTo(prev); prev=p;
      for(let k=0;k<=4;k++){ const q=p.clone().addScaledVector(side,(k/4-0.5)*o.width); v.push(q.x,g.heightAt(q.x,q.z)+0.14,q.z); uv.push(k/4*o.width/6,dist/6); }
      if(i) for(let k=0;k<4;k++){ const a=(i-1)*5+k, b=i*5+k; idx.push(a,a+1,b, a+1,b+1,b); } }
    const geo=new THREE.BufferGeometry(); geo.setAttribute('position',new THREE.Float32BufferAttribute(v,3)); geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2)); geo.setIndex(idx); geo.computeVertexNormals();
    const m=material(o.material,g.doc.materials); m.polygonOffset=true; m.polygonOffsetFactor=-2; m.side=THREE.DoubleSide; const mesh=new THREE.Mesh(geo,m); mesh.receiveShadow=true; mesh.name='path'; g.scene.add(mesh);
  },
  scatter(g,o){
    // All copies of one part share a single instanced mesh, so thousands stay cheap.
    const def=g.doc.prefabs?.[o.prefab]||BUILTIN[o.prefab]; if(!def) throw new Error(`no prefab "${o.prefab}"`);
    const r=rng(o.seed), spots=[], [cx,cz]=o.center;
    for(let tries=0;spots.length<o.count&&tries<o.count*20;tries++){
      const a=r()*6.283, d=Math.sqrt(r())*o.radius, x=cx+Math.cos(a)*d, z=cz+Math.sin(a)*d, y=g.heightAt(x,z);
      if(g.roads?.ribbons.some(rb=>rb.rows.some(w=>Math.hypot(w.p[0]-x,w.p[1]-z)<14))||g.blocks?.some(([a,b,c,d])=>x>a-2&&x<c+2&&z>b-2&&z<d+2)) continue;
      if(Math.hypot(x,z)<o.avoid||y<-2.5||spots.some(s=>Math.hypot(s.x-x,s.z-z)<o.minDist)) continue;
      spots.push({x,y,z,s:o.scale[0]+r()*(o.scale[1]-o.scale[0]),yaw:r()*6.283});
    }
    if(def.behaviors?.length){ for(const s of spots) g.spawn({use:o.prefab,pos:[s.x,s.y,s.z]}); return; }
    const parts=[]; const walk=(d,m)=>{ const local=new THREE.Matrix4().compose(new THREE.Vector3(...(d.pos||[0,0,0])),new THREE.Quaternion().setFromEuler(new THREE.Euler(...(d.rot||[0,0,0]).map(v=>v*Math.PI/180))),new THREE.Vector3(...(d.scale||[1,1,1]))); const full=m.clone().multiply(local); if(d.shape) parts.push({d,full}); (d.children||[]).forEach(c=>walk(c,full)); };
    walk({...def,pos:[0,0,0]},new THREE.Matrix4());
    import_(g,parts,spots);
  },
  grid(g,o){
    const [nx,ny,nz]=o.count,[sx,sy,sz]=o.spacing,[ox,oy,oz]=o.origin;
    for(let i=0;i<nx;i++) for(let j=0;j<ny;j++) for(let k=0;k<nz;k++) g.spawn({use:o.prefab,pos:[ox+i*sx,oy+j*sy,oz+k*sz]});
  },
};
import { geometry } from './assets.js';
function import_(g,parts,spots){
  const m=new THREE.Matrix4(), base=new THREE.Matrix4();
  for(const {d,full} of parts){
    const size=d.size||[1,1,1], mesh=new THREE.InstancedMesh(geometry(d.shape,size),material(d.material??{color:d.color},g.doc.materials),spots.length);
    spots.forEach((s,i)=>{ base.compose(new THREE.Vector3(s.x,s.y,s.z),new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),s.yaw),new THREE.Vector3(s.s,s.s,s.s)); mesh.setMatrixAt(i,m.multiplyMatrices(base,full));
      if(d.physics==='static'){ const p=new THREE.Vector3(), q=new THREE.Quaternion(); m.decompose(p,q,new THREE.Vector3()); const b=new CANNON.Body({mass:0,shape:new CANNON.Box(new CANNON.Vec3(size[0]*s.s/2,size[1]*s.s/2,size[2]*s.s/2))}); b.position.copy(p); b.quaternion.copy(q); g.world.addBody(b); } });
    mesh.castShadow=mesh.receiveShadow=true; mesh.name='scatter'; g.scene.add(mesh);
  }
}
export function generate(game,cfg){ return make[cfg.type]?.(game,{...GENERATORS[cfg.type],...cfg}); }
