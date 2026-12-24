// Rough boxes in, finished architecture out. Boxes are unioned on a cell grid, so touching or overlapping
// boxes join, stacked boxes become setbacks with terraces, and only outside faces are ever built.
import { THREE, CANNON } from '../vendor/vendor.js';
import { material, rng } from './assets.js';
import { BUILDING_STYLES } from './schema.js';
import { PRESETS } from './nodedefs.js';
import { evaluate, mergePieces, toGeometry } from './nodes.js';

// boxes that name a node graph are built by that graph instead of a style
function buildGraphs(g,cfg,boxes){
  const merged=new Map(), graphs={ ...PRESETS, ...cfg.graphs }, M=new THREE.Matrix4(), Q=new THREE.Quaternion(), UP=new THREE.Vector3(0,1,0), ONE=new THREE.Vector3(1,1,1);
  const addBody=(w,h,d,at,yaw)=>{ const body=new CANNON.Body({mass:0,shape:new CANNON.Box(new CANNON.Vec3(w/2,h/2,d/2))}); body.position.copy(at); body.quaternion.setFromEuler(0,yaw,0); g.world.addBody(body); };
  boxes.forEach((b,n)=>{
    const graph=graphs[b.graph]; if(!graph){ g.log(`buildings: no node graph "${b.graph}"`); return; }
    const a=(b.rot||0)*Math.PI/180, [W,,D]=b.size, co=Math.cos(a), si=Math.sin(a);
    const base=Math.max(...[[0,0],[1,1],[1,-1],[-1,1],[-1,-1]].map(([u,v])=>g.heightAt(b.pos[0]+(u*W*co+v*D*si)/2,b.pos[1]+(-u*W*si+v*D*co)/2)))+(b.y||0);
    M.compose(new THREE.Vector3(b.pos[0],base,b.pos[1]),Q.setFromAxisAngle(UP,a),ONE);
    const { pieces, problems }=evaluate(graph,b.size,{ floor:cfg.floor, seed:cfg.seed*31+n, params:b.params });
    problems.forEach(p=>g.log(`buildings: graph "${b.graph}": ${p}`));
    const doors=new Set();
    for(const q of pieces){
      if(q.collide){ if(q.vol){ const P=q.vol.poly, A=P[0], B=P[1], L=Math.hypot(A[0]-B[0],A[1]-B[1])||1, u=[(A[0]-B[0])/L,(A[1]-B[1])/L];
            const along=P.map(p=>p[0]*u[0]+p[1]*u[1]), across=P.map(p=>-p[0]*u[1]+p[1]*u[0]), s=(Math.max(...along)+Math.min(...along))/2, t=(Math.max(...across)+Math.min(...across))/2;
            const at=new THREE.Vector3(u[0]*s-u[1]*t,q.vol.y+q.vol.h/2,u[1]*s+u[0]*t).applyMatrix4(M), w=Math.max(...along)-Math.min(...along), d=Math.max(...across)-Math.min(...across);
            addBody(w,q.vol.h,d,at,a-Math.atan2(u[1],u[0]));
            if(q.vol.y<0.5) g.blocks.push([at.x-w/2,at.z-d/2,at.x+w/2,at.z+d/2]); }
          else { q.geo.computeBoundingBox(); const bb=q.geo.boundingBox, size=bb.getSize(new THREE.Vector3()), at=bb.getCenter(new THREE.Vector3()).applyMatrix4(M); if(size.x>0.2&&size.z>0.2&&size.y>0.2) addBody(size.x,size.y,size.z,at,a); } }
      if(q.door&&!doors.has(String(q.door))){ doors.add(String(q.door)); g.doors.push({ pos:new THREE.Vector3(...q.door).applyMatrix4(M), style:b.graph }); }
      q.geo.applyMatrix4(M);
    }
    mergePieces(pieces,merged);
  });
  for(const { def, v } of merged.values()){ const { night, ...look }=def, m=material({ ...look, double:true }), mesh=new THREE.Mesh(toGeometry(v),m); mesh.castShadow=mesh.receiveShadow=true; mesh.name='building'; g.scene.add(mesh);
    if(night){ m.emissive.set('#ffc873'); m.emissiveIntensity=0; g.nightGlow.push({ m, power:0.5 }); } }
}

export function buildBuildings(g,cfg){
  const CW=cfg.cell, FH=cfg.floor, styles={}; for(const k in {...BUILDING_STYLES,...cfg.styles}) styles[k]={...BUILDING_STYLES.office,...BUILDING_STYLES[k],...cfg.styles[k]};
  const groups=new Map(); // boxes sharing a rotation share a grid
  for(const b of cfg.boxes){ if(b.graph) continue; const rot=(((b.rot||0)%360)+360)%360; (groups.get(rot)||groups.set(rot,[]).get(rot)).push(b); }
  g.doors??=[]; g.blocks??=[];
  const meshes=new Map(); const quad=(key,def,pts,uvs)=>{ let m=meshes.get(key); if(!m) meshes.set(key,m={def,v:[],uv:[],i:[]}); const n=m.v.length/3; pts.forEach(p=>m.v.push(p.x,p.y,p.z)); (uvs||[[0,0],[1,0],[1,1],[0,1]]).forEach(u=>m.uv.push(...u)); m.i.push(n,n+1,n+2,n,n+2,n+3); };
  const r=rng(cfg.seed); g.nightGlow??=[];
  buildGraphs(g,cfg,cfg.boxes.filter(b=>b.graph));
  for(const [rot,boxes] of groups){
    const a=rot*Math.PI/180, co=Math.cos(a), si=Math.sin(a), world=(x,y,z)=>new THREE.Vector3(x*co+z*si,y,-x*si+z*co), local=(x,z)=>[x*co-z*si,x*si+z*co];
    const cells=new Map(), key=(i,y,k)=>i+','+y+','+k;
    const spans=boxes.map(b=>{ const [x,z]=local(...b.pos), [w,h,d]=b.size; const i0=Math.round((x-w/2)/CW), k0=Math.round((z-d/2)/CW); return { b, i0,k0, i1:i0+Math.max(1,Math.round(w/CW)), k1:k0+Math.max(1,Math.round(d/CW)), floors:Math.max(1,Math.round(h/FH)), lift:Math.round((b.y||0)/FH) }; });
    // one ground level per connected cluster, so joined boxes never step
    const parent=spans.map((_,n)=>n), find=n=>parent[n]===n?n:(parent[n]=find(parent[n]));
    spans.forEach((s,n)=>spans.forEach((t,m)=>{ if(m>n&&s.i0<=t.i1&&t.i0<=s.i1&&s.k0<=t.k1&&t.k0<=s.k1) parent[find(n)]=find(m); }));
    const base=new Map(); spans.forEach((s,n)=>{ const c=world((s.i0+s.i1)/2*CW,0,(s.k0+s.k1)/2*CW), y=g.heightAt(c.x,c.z), root=find(n); base.set(root,Math.max(base.get(root)??-1e9,y)); });
    spans.forEach((s,n)=>{ const cluster=find(n), style=s.b.style&&styles[s.b.style]?s.b.style:'office'; if(s.b.style&&!styles[s.b.style]) g.log(`buildings: unknown style "${s.b.style}"`);
      for(let i=s.i0;i<s.i1;i++) for(let k=s.k0;k<s.k1;k++) for(let y=s.lift;y<s.lift+s.floors;y++) cells.set(key(i,y,k),{style,color:s.b.color,cluster,i,y,k}); });
    const has=(i,y,k)=>cells.has(key(i,y,k));
    for(const c of cells.values()){
      const {i,y,k}=c, S=styles[c.style], col=c.color||S.color, y0=base.get(c.cluster)+y*FH, x0=i*CW, z0=k*CW;
      const wall={color:col,texture:S.texture,roughness:S.roughness}, trim={color:S.trim}, glass={color:S.glass,roughness:0.1,metalness:0.7,...(S.lit?{emissive:'#ffcc77',glow:S.lit}:{})}, roof={color:S.roofColor,texture:'concrete'};
      const P=(x,yy,z)=>world(x,yy,z);
      const sides=[[0,1, x0,z0+CW, 1,0],[1,0, x0+CW,z0+CW, 0,-1],[0,-1, x0+CW,z0, -1,0],[-1,0, x0,z0, 0,1]]; // [ni,nk, start corner, along]
      for(const [ni,nk,sx,sz,ax,az] of sides){
        if(has(i+ni,y,k+nk)) continue;
        // a rectangle on this wall: u along 0..1, v up 0..1, out = metres proud of the wall
        const face=(key,def,u0,u1,v0,v1,out)=>{ const q=(u,v)=>P(sx+ax*u*CW+ni*out,y0+v*FH,sz+az*u*CW+nk*out); quad(key,def,[q(u0,v0),q(u1,v0),q(u1,v1),q(u0,v1)],[[u0*CW/4,v0*FH/4],[u1*CW/4,v0*FH/4],[u1*CW/4,v1*FH/4],[u0*CW/4,v1*FH/4]]); };
        face('w'+c.style+col,wall,0,1,0,1,0);
        const ground=y===0, shop=ground&&S.shopfront, door=ground&&((i*7+k*13+ni*3+nk*5)%S.doorEvery+S.doorEvery)%S.doorEvery===0;
        if(door){ face('door'+c.style,{color:S.door},0.33,0.67,0,0.72,0.06); face('t'+c.style,trim,0.28,0.72,0.72,0.78,0.12); g.doors.push({pos:P(sx+ax*0.5*CW+ni*1.2,y0,sz+az*0.5*CW+nk*1.2),style:c.style}); }
        else if(shop){ face('g'+c.style,glass,0.08,0.92,0.08,0.74,0.04); face('a'+((i+k)&3),{color:['#b8403a','#2f6f8f','#3d7a4a','#c58a2b'][(i+k)&3],double:true},0.02,0.98,0.78,0.92,0.25); }
        else for(let w=0;w<S.windows;w++){ const u=(w+0.5)/S.windows, half=S.windowWidth/S.windows/2, lit=((i*31+k*17+y*7+w*3+ni*5+nk*11)%7+7)%7<2; face((lit?'n':'g')+c.style,lit?{...glass,night:true}:glass,u-half,u+half,S.sill,S.sill+S.windowHeight,0.03); if(S.frames) face('t'+c.style,trim,u-half-0.03,u+half+0.03,S.sill-0.05,S.sill,0.1); }
        if(S.bands) face('t'+c.style,trim,0,1,0.96,1,0.08);
        if(!has(i+(az?0:-ax),y,k+(ax?0:-az))) face('t'+c.style,trim,0,0.05,0,1,0.07); // corner post
      }
      if(!has(i,y+1,k)){ const top=y0+FH;
        if(S.roof==='gable'){ const ridge=top+CW*0.35, P0=P(x0,top,z0),P1=P(x0+CW,top,z0),P2=P(x0+CW,top,z0+CW),P3=P(x0,top,z0+CW);
          // pitch follows the longer direction of the wing this cell belongs to
          let lx=1,lz=1; for(let s=1;has(i+s,y,k);s++) lx++; for(let s=1;has(i-s,y,k);s++) lx++; for(let s=1;has(i,y,k+s);s++) lz++; for(let s=1;has(i,y,k-s);s++) lz++;
          const alongX=lx>=lz; let lo=0,span=1; const step=alongX?[0,1]:[1,0]; while(has(i-step[0]*(lo+1),y,k-step[1]*(lo+1))) lo++; let hi=0; while(has(i+step[0]*(hi+1),y,k+step[1]*(hi+1))) hi++; span=lo+hi+1;
          const rise=Math.min(span*CW*0.3,FH*1.4), h=t=>top+rise*(1-Math.abs(2*t/span-1)), mats={color:S.roofColor,texture:'tiles',double:true};
          const slice=(t0,t1)=>{ const f0=t0-lo, f1=t1-lo; const q=alongX?[P(x0,h(t0),z0+f0*CW),P(x0+CW,h(t0),z0+f0*CW),P(x0+CW,h(t1),z0+f1*CW),P(x0,h(t1),z0+f1*CW)]:[P(x0+f0*CW,h(t0),z0),P(x0+f0*CW,h(t0),z0+CW),P(x0+f1*CW,h(t1),z0+CW),P(x0+f1*CW,h(t1),z0)]; quad('rf'+c.style,mats,q);
            for(const e of [0,1]) if(!(alongX?has(i+(e?1:-1),y,k):has(i,y,k+(e?1:-1)))){ const at=(tt,yy)=>alongX?P(x0+e*CW,yy,z0+(tt-lo)*CW):P(x0+(tt-lo)*CW,yy,z0+e*CW); quad('w'+c.style+col,{...wall,double:true},[at(t0,top),at(t1,top),at(t1,h(t1)),at(t0,h(t0))]); } };
          if(lo<span/2&&lo+1>span/2){ slice(lo,span/2); slice(span/2,lo+1); } else slice(lo,lo+1);
        } else {
          quad('r'+c.style,roof,[P(x0,top,z0+CW),P(x0+CW,top,z0+CW),P(x0+CW,top,z0),P(x0,top,z0)]);
          for(const [ni,nk,sx,sz,ax,az] of sides) if(!has(i+ni,y,k+nk)){ const q=(u,h,inset)=>P(sx+ax*u*CW-ni*inset,top+h,sz+az*u*CW-nk*inset);
            quad('t'+c.style,{...trim,double:true},[q(0,0,0),q(1,0,0),q(1,0.7,0),q(0,0.7,0)]); quad('t'+c.style,{...trim,double:true},[q(0,0.7,0),q(1,0.7,0),q(1,0.7,0.25),q(0,0.7,0.25)]); }
          if(S.clutter&&r()<S.clutter){ const box=new THREE.Mesh(new THREE.BoxGeometry(CW*0.45,1,CW*0.4),material({color:'#8b9097',metalness:0.3})); box.position.copy(P(x0+CW/2,top+0.5,z0+CW/2)); box.rotation.y=a; box.castShadow=true; g.scene.add(box); }
        }
      }
      if(y>0&&!has(i,y-1,k)){ quad('r'+c.style,roof,[P(x0,y0,z0),P(x0+CW,y0,z0),P(x0+CW,y0,z0+CW),P(x0,y0,z0+CW)]);
        let col0=y-1; while(col0>=0&&!has(i,col0,k)) col0--; if(col0<0&&(i+k)%2===0){ const h=y*FH, m=new THREE.Mesh(new THREE.BoxGeometry(0.5,h,0.5),material({color:S.trim})); m.position.copy(P(x0+CW/2,base.get(c.cluster)+h/2,z0+CW/2)); g.scene.add(m); } }
      if(y===0){ const deep={...wall}; for(const [ni,nk,sx,sz,ax,az] of sides) if(!has(i+ni,0,k+nk)) quad('f'+c.style,deep,[P(sx,y0-4,sz),P(sx+ax*CW,y0-4,sz+az*CW),P(sx+ax*CW,y0,sz+az*CW),P(sx,y0,sz)]); }
    }
    // collision: merge cells into as few boxes as possible
    const left=new Set(cells.keys());
    for(const c of [...cells.values()].sort((p,q)=>p.y-q.y||p.k-q.k||p.i-q.i)){
      if(!left.has(key(c.i,c.y,c.k))) continue;
      let w=1,d=1,h=1; const free=(i,y,k)=>left.has(key(i,y,k))&&cells.get(key(i,y,k)).cluster===c.cluster;
      const all=(W,D,H)=>{ for(let x=0;x<W;x++) for(let z=0;z<D;z++) for(let y=0;y<H;y++) if(!free(c.i+x,c.y+y,c.k+z)) return false; return true; };
      while(all(w+1,d,h)) w++; while(all(w,d+1,h)) d++; while(all(w,d,h+1)) h++;
      for(let x=0;x<w;x++) for(let z=0;z<d;z++) for(let y=0;y<h;y++) left.delete(key(c.i+x,c.y+y,c.k+z));
      const body=new CANNON.Body({mass:0,shape:new CANNON.Box(new CANNON.Vec3(w*CW/2,h*FH/2,d*CW/2))}); body.position.copy(world((c.i+w/2)*CW,base.get(c.cluster)+(c.y+h/2)*FH,(c.k+d/2)*CW)); body.quaternion.setFromEuler(0,a,0); g.world.addBody(body);
      if(c.y===0){ const p=body.position, hw=(Math.abs(co)*w+Math.abs(si)*d)*CW/2, hd=(Math.abs(si)*w+Math.abs(co)*d)*CW/2; g.blocks.push([p.x-hw,p.z-hd,p.x+hw,p.z+hd]); }
    }
  }
  for(const m of meshes.values()){ const geo=new THREE.BufferGeometry(); geo.setAttribute('position',new THREE.Float32BufferAttribute(m.v,3)); geo.setAttribute('uv',new THREE.Float32BufferAttribute(m.uv,2)); geo.setIndex(m.i); geo.computeVertexNormals(); const mesh=new THREE.Mesh(geo,material(m.def)); mesh.castShadow=mesh.receiveShadow=true; mesh.name='building'; g.scene.add(mesh); if(m.def.night){ mesh.material.emissive.set('#ffc873'); mesh.material.emissiveIntensity=0; g.nightGlow.push({m:mesh.material,power:0.9}); } }
}
