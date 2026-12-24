// Streaming open world built from a compact map file (zones + roads + airports + landmarks).
// Only the chunks around the player exist in detail; a coarse copy of the whole map is always visible.
import { THREE, CANNON, mergeGeometries } from '../vendor/vendor.js';
import { material, rng } from './assets.js';
import { cleanRoads, ROAD_W } from './worldroads.js';
import { kit, lampGlow } from './roadkit.js';
import { interiors } from './interiors.js';
import { carModel } from './models.js';

export const Z={ SEA:0,FRESH:1,GRASS:2,SAWGRASS:3,CYPRESS:4,MANGROVE:5,LOW:6,MID:7,DENSE:8,CORE:9,INDUSTRIAL:10,BEACH:11,AIRFIELD:12,FARM:13 };
const HEIGHT=[-5,-2,1.4,0.55,0.45,0.5,1.4,1.4,1.4,1.4,1.4,1.2,1.4,1.4];
const COLOUR=['#8a7f62','#6d6a50','#5f8a3e','#8b9a45','#47683a','#2f5b36','#719150','#8d9083','#8f908c','#96968f','#9a948a','#e6d49c','#77946a','#9a8a4a'];
const WATER=0.3, CH=384;
const URBAN=z=>z>=Z.LOW&&z<=Z.INDUSTRIAL;
const hash=(a,b)=>{ let h=Math.imul(a|0,374761393)^Math.imul(b|0,668265263); h=Math.imul(h^h>>>13,1274126177); return ((h^h>>>16)>>>0)/4294967296; };

// ---- geometry batching: everything in a chunk with one material becomes one mesh ----
class Batch {
  constructor(){ this.p=[]; this.uv=[]; this.c=[]; this.i=[]; }
  quad(a,b,c,d,col,uv){ const n=this.p.length/3; for(const q of [a,b,c,d]) this.p.push(...q); this.uv.push(...(uv||[0,0,1,0,1,1,0,1])); for(let k=0;k<4;k++) this.c.push(col.r,col.g,col.b); this.i.push(n,n+1,n+2,n,n+2,n+3); }
  // box sitting on y0, turned by yaw; walls get uvs in 16 m tiles so windows stay the right size
  box(x,y0,z,w,h,d,yaw,col,top){ const co=Math.cos(yaw), si=Math.sin(yaw), P=(u,y,v)=>[x+u*co+v*si,y0+y,z-u*si+v*co], a=w/2, b=d/2;
    for(const [u0,v0,u1,v1,len] of [[-a,b,a,b,w],[a,b,a,-b,d],[a,-b,-a,-b,w],[-a,-b,-a,b,d]]){ const U=Math.max(1,Math.round(len/16*4))/4, V=Math.max(1,Math.round(h/16*4))/4; this.quad(P(u0,0,v0),P(u1,0,v1),P(u1,h,v1),P(u0,h,v0),col,[0,0,U,0,U,V,0,V]); }
    (top||this).quad(P(-a,h,b),P(a,h,b),P(a,h,-b),P(-a,h,-b),top?ROOF:col,[0,0,0,0,0,0,0,0]); }
  mesh(mat,shadow){ if(!this.i.length) return null; const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(this.p,3)); g.setAttribute('uv',new THREE.Float32BufferAttribute(this.uv,2)); g.setAttribute('color',new THREE.Float32BufferAttribute(this.c,3)); g.setIndex(this.i); g.computeVertexNormals(); const m=new THREE.Mesh(g,mat); m.receiveShadow=true; m.castShadow=!!shadow; return m; }
}
const C=c=>new THREE.Color(c), ROOF=C('#8d8f93'), WHITE=C('#ffffff');

function facade(kind){ // wall texture plus a matching "lights on at night" texture
  const make=lit=>{ const c=document.createElement('canvas'); c.width=c.height=256; const x=c.getContext('2d'), r=rng(kind.length*31);
    const cfg={ glass:[5,5,0.9,0.82,'#c7d3dc','#3d6382'], office:[5,5,0.62,0.55,'#d8d5cd','#35506a'], flats:[4,5,0.5,0.5,'#f4efe6','#4a6276'], shed:[4,2,0.35,0.3,'#b9bdbf','#56656f'] }[kind];
    const [nx,ny,fw,fh,wall,glass]=cfg; x.fillStyle=lit?'#000':wall; x.fillRect(0,0,256,256);
    for(let j=0;j<ny;j++) for(let i=0;i<nx;i++){ const cw=256/nx, ch=256/ny, on=r()<0.3; x.fillStyle=lit?(on?'#ffd089':'#000'):glass; x.fillRect(i*cw+cw*(1-fw)/2,j*ch+ch*(1-fh)/2,cw*fw,ch*fh); if(!lit&&kind==='flats'){ x.fillStyle='rgba(0,0,0,.18)'; x.fillRect(i*cw,j*ch+ch*0.86,cw,ch*0.08); } }
    const t=new THREE.CanvasTexture(c); t.wrapS=t.wrapT=THREE.RepeatWrapping; t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=8; return t; };
  return new THREE.MeshStandardMaterial({ map:make(false), emissiveMap:make(true), emissive:'#ffffff', emissiveIntensity:0, vertexColors:true, roughness:kind==='glass'?0.25:0.75, metalness:kind==='glass'?0.35:0.05 });
}

function plant(parts){ return mergeGeometries(parts.map(([geo,colour,pos,rot,scale])=>{ const g=geo.clone().toNonIndexed(); if(scale) g.scale(...scale); if(rot) g.rotateZ(rot[2]||0).rotateY(rot[1]||0); g.translate(...pos); const c=C(colour), n=g.attributes.position.count, a=new Float32Array(n*3); for(let i=0;i<n;i++) a.set([c.r,c.g,c.b],i*3); g.setAttribute('color',new THREE.BufferAttribute(a,3)); return g; })); }
function plants(){
  const cyl=(a,b,h)=>new THREE.CylinderGeometry(a,b,h,5), ball=r=>new THREE.IcosahedronGeometry(r,0), cone=(r,h)=>new THREE.ConeGeometry(r,h,6);
  const frond=new THREE.BoxGeometry(3.4,0.08,0.8).translate(1.7,0,0);
  return {
    palm:plant([[cyl(0.18,0.3,8),'#9a8566',[0,4,0]],...[0,1,2,3,4,5,6].map(k=>[frond,k%2?'#4e8f3b':'#3f7d33',[0,8,0],[0,k*0.9,k%2?-0.35:-0.12]]),[ball(0.45),'#6b5a2c',[0,8,0]]]),
    cypress:plant([[cyl(0.2,0.7,7),'#8b7d6c',[0,3.5,0]],[ball(2),'#62804a',[0,7.5,0],null,[1,0.7,1]],[ball(1.3),'#6f8c52',[0.5,9,0]]]),
    mangrove:plant([[cyl(0.1,0.45,1.2),'#5c4a38',[0,0.6,0]],[ball(2.2),'#2f6338',[0,2,0],null,[1,0.65,1]],[ball(1.5),'#3a7041',[1.4,1.6,0.5],null,[1,0.7,1]]]),
    pine:plant([[cyl(0.15,0.3,6),'#6d5238',[0,3,0]],[cone(1.8,4),'#3c6a38',[0,7,0]]]),
    grass:plant([0,1,2,3].map(k=>[cone(0.18,1.3),k%2?'#b3a94f':'#98a047',[Math.cos(k*1.7)*0.7,0.6,Math.sin(k*1.7)*0.7]])),
  };
}

function vehicleParts(){
  const b=(w,h,d,c,p)=>[new THREE.BoxGeometry(w,h,d),c,p];
  return {
    airliner:plant([[new THREE.CylinderGeometry(2,2,30,10).rotateX(Math.PI/2),'#eef0f3',[0,3.4,0]],[new THREE.ConeGeometry(2,5,10).rotateX(Math.PI/2),'#eef0f3',[0,3.4,17.5]],b(30,0.4,5,'#d5d9de',[0,3,0]),b(11,0.3,2.6,'#d5d9de',[0,3.8,-13.5]),b(0.4,6,3.6,'#2f6fb0',[0,7.4,-13.5]),b(1.6,1.6,3,'#8b9097',[-7,2,1]),b(1.6,1.6,3,'#8b9097',[7,2,1]),b(0.4,2,0.4,'#333333',[-2,1,-1]),b(0.4,2,0.4,'#333333',[2,1,-1]),b(0.4,2,0.4,'#333333',[0,1,11])]),
    fighter:plant([[new THREE.CylinderGeometry(0.8,0.9,11,8).rotateX(Math.PI/2),'#8a919a',[0,1.9,0]],[new THREE.ConeGeometry(0.8,3.5,8).rotateX(Math.PI/2),'#5d646d',[0,1.9,7.2]],b(9,0.2,3,'#7d848d',[0,1.8,-1]),b(4.4,0.18,1.6,'#7d848d',[0,1.9,-5]),b(0.2,2.4,2,'#6f7680',[0,3.3,-4.6]),b(0.8,0.6,2,'#1d2733',[0,2.7,2.6]),b(0.25,1.2,0.25,'#222222',[0,0.6,4])]),
    light:plant([[new THREE.CylinderGeometry(0.7,0.35,7,8).rotateX(Math.PI/2),'#f2f2f2',[0,1.6,0]],b(10,0.2,1.5,'#d24a3c',[0,2.4,0.6]),b(3.4,0.15,1,'#d24a3c',[0,1.8,-3]),b(0.15,1.6,1,'#d24a3c',[0,2.6,-3])]),
  };
}

export async function buildWorld(g,o){
  const res=await fetch(o.data,{cache:'no-cache'}); if(!res.ok) throw new Error(`cannot load map ${o.data}`);
  const map=await res.json(), {cell,x0,z0,nx,nz}=map;
  const zones=new Uint8Array(nx*nz); for(let i=0,k=0;i<map.zones.length;i+=2){ zones.fill(map.zones[i+1],k,k+map.zones[i]); k+=map.zones[i]; }
  const zoneAt=(x,z)=>{ const i=Math.floor((x-x0)/cell), j=Math.floor((z-z0)/cell); return i<0||j<0||i>=nx||j>=nz?Z.SEA:zones[j*nx+i]; };
  const node=(i,j)=>i<0||j<0||i>=nx||j>=nz?HEIGHT[0]:HEIGHT[zones[j*nx+i]];
  // ground heights live on grid corners, so the drawn mesh and the collider agree exactly
  const base=(i,j)=>(node(i-1,j-1)+node(i,j-1)+node(i-1,j)+node(i,j))/4;
  // Relief: a measured height grid if the map file has one, otherwise a model of the low limestone ridge
  // that runs behind the south-east coast (heights exaggerated a little so they read at this scale).
  const RIDGE=[[-1700,2420],[-1330,1960],[-800,900],[-370,340],[-120,120],[-60,-220],[0,-760],[60,-1500],[20,-2160],[90,-3400],[180,-3760]];
  const flat=map.airports.map(a=>a.area);
  const relief=(x,z)=>{
    let h=0;
    if(map.elevation){ const e=map.elevation, u=Math.max(0,Math.min(e.nx-1.001,(x-x0)/e.cell)), v=Math.max(0,Math.min(e.nz-1.001,(z-z0)/e.cell)), i=u|0, j=v|0, a=u-i, b=v-j, at=(p,q)=>e.data[q*e.nx+p]; h=(at(i,j)*(1-a)+at(i+1,j)*a)*(1-b)+(at(i,j+1)*(1-a)+at(i+1,j+1)*a)*b; }
    else { let d=1e9; for(let k=1;k<RIDGE.length;k++){ const [ax,az]=RIDGE[k-1],[bx,bz]=RIDGE[k], dx=bx-ax, dz=bz-az, t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz))); d=Math.min(d,Math.hypot(x-ax-dx*t,z-az-dz*t)); }
      h=7*Math.exp(-(d*d)/(190*190))+Math.sin(x*0.011+Math.sin(z*0.007))*Math.sin(z*0.013)*0.9+Math.sin(x*0.037)*Math.sin(z*0.031)*0.35; }
    for(const [a,b,c,e] of flat){ const d=Math.hypot(Math.max(a-x,0,x-c),Math.max(b-z,0,z-e)); if(d<120) h*=d/120; }
    return h; };
  const heights=new Map();
  const corner=(i,j)=>{ const k=j*100000+i; let y=heights.get(k); if(y===undefined){ const b=base(i,j); y=b>0.2?Math.max(b+relief(x0+i*cell,z0+j*cell),b*0.6):b; heights.set(k,y); } return y; };
  const ground=(x,z)=>{ const gx=(x-x0)/cell, gz=(z-z0)/cell, i=Math.floor(gx), j=Math.floor(gz), a=gx-i, b=gz-j; return a+b<=1?corner(i,j)*(1-a-b)+corner(i+1,j)*a+corner(i,j+1)*b:corner(i+1,j+1)*(a+b-1)+corner(i+1,j)*(1-b)+corner(i,j+1)*(1-a); };

  // ---- roads: sample every 12 m, lift over water, index by chunk and by 32 m bucket ----
  const chunkKey=(cx,cz)=>cx+','+cz, chunkOf=(x,z)=>chunkKey(Math.floor(x/CH),Math.floor(z/CH));
  const segments=new Map(), near=new Map(), lines=[];
  const bucket=(x,z)=>Math.floor(x/32)+','+Math.floor(z/32);
  const push=(m,k,v)=>{ let a=m.get(k); if(!a) m.set(k,a=[]); a.push(v); };
  // public roads never cross a runway
  const strips=map.airports.flatMap(a=>a.runways);
  const onRunway=([x,z])=>strips.some(([p,q,w])=>{ const dx=q[0]-p[0], dz=q[1]-p[1], t=Math.max(0,Math.min(1,((x-p[0])*dx+(z-p[1])*dz)/(dx*dx+dz*dz))); return Math.hypot(x-p[0]-dx*t,z-p[1]-dz*t)<w/2+34; });
  const net=cleanRoads(map.roads,onRunway);
  const levelAt=(x,z)=>{ const zn=zoneAt(x,z); return zn===Z.SEA||zn===Z.FRESH?3.4:Math.max(ground(x,z),0.9); };
  // junctions are level: every road through one is brought to the same height
  for(const j of net.junctions) j.y=levelAt(j.x,j.z)+0.2;
  for(const road of net.lines){
    const s=road.pts, raw=s.map(([x,z])=>levelAt(x,z));
    let y=raw.map((_,i)=>{ let t=0,n=0; for(let k=-8;k<=8;k++){ t+=raw[Math.max(0,Math.min(raw.length-1,i+k))]; n++; } return Math.max(Math.min(raw[i],3.4)<2?raw[i]:t/n,t/n)+0.2; });
    for(const j of net.junctions) if(j.lines.has(road)) for(let i=0;i<s.length;i++){ const d=Math.hypot(s[i][0]-j.x,s[i][1]-j.z); if(d<j.r+56){ const w=Math.min(1,Math.max(0,(j.r+56-d)/56)); y[i]+=(j.y-y[i])*w*w*(3-2*w); } }
    const pts=s.map(([x,z],i)=>[x,y[i],z]);
    // one sideways direction per point, so neighbouring quads share edges and bends have no gaps
    const side=pts.map((p,i)=>{ const a=pts[Math.max(0,i-1)], b=pts[Math.min(pts.length-1,i+1)], L=Math.hypot(b[0]-a[0],b[2]-a[2])||1; return [-(b[2]-a[2])/L,(b[0]-a[0])/L]; });
    const line={name:road.name,type:road.type,w:road.w,pts,side}; road.built=line; lines.push(line);
    for(let i=1;i<pts.length;i++){ const seg={line,a:pts[i-1],b:pts[i],ra:side[i-1],rb:side[i],i}; const mx=(seg.a[0]+seg.b[0])/2, mz=(seg.a[2]+seg.b[2])/2; push(segments,chunkOf(mx,mz),seg); push(near,bucket(mx,mz),seg); }
  }
  const junctions=net.junctions.map(j=>({...j,lines:[...j.lines].map(l=>l.built)}));
  const inJunction=(x,z,pad=0)=>junctions.some(j=>Math.abs(j.x-x)<j.r+pad&&Math.abs(j.z-z)<j.r+pad&&Math.hypot(j.x-x,j.z-z)<j.r+pad);
  const roadNear=(x,z,pad)=>{ const bx=Math.floor(x/32), bz=Math.floor(z/32); let best=null; for(let i=-1;i<=1;i++) for(let j=-1;j<=1;j++) for(const s of near.get((bx+i)+','+(bz+j))||[]){ const dx=s.b[0]-s.a[0], dz=s.b[2]-s.a[2], t=Math.max(0,Math.min(1,((x-s.a[0])*dx+(z-s.a[2])*dz)/(dx*dx+dz*dz||1))), d=Math.hypot(x-s.a[0]-dx*t,z-s.a[2]-dz*t)-s.line.w/2; if(d<pad&&(!best||d<best.d)) best={d,y:s.a[1]+(s.b[1]-s.a[1])*t,line:s.line}; } return best; };
  g.heightAt=(x,z)=>{ const r=roadNear(x,z,0); return r?Math.max(r.y,ground(x,z)):ground(x,z); };

  const fields=map.airports.map(a=>a.area);
  const solids=[]; // footprints of airport and landmark buildings
  const overlaps=(x,z,w,d,yaw=0,pad=2)=>{ const corners=(x,z,w,d,yaw)=>{ const c=Math.cos(yaw), s=Math.sin(yaw); return [[-w/2,-d/2],[w/2,-d/2],[w/2,d/2],[-w/2,d/2]].map(([u,v])=>[x+u*c+v*s,z-u*s+v*c]); };
    const A=corners(x,z,w+pad,d+pad,yaw); return solids.some(o=>{ if(Math.hypot(o.x-x,o.z-z)>(Math.hypot(o.w,o.d)+Math.hypot(w,d))/2+pad) return false; const B=corners(o.x,o.z,o.w,o.d,o.yaw);
      return [yaw,o.yaw].every(t=>[[Math.cos(t),-Math.sin(t)],[Math.sin(t),Math.cos(t)]].every(([ax,az])=>{ const a=A.map(p=>p[0]*ax+p[1]*az), b=B.map(p=>p[0]*ax+p[1]*az); return Math.max(...a)>Math.min(...b)&&Math.max(...b)>Math.min(...a); })); }); };
  // does a road pass under any part of this footprint?
  const onRoad=(x,z,w,d,yaw=0)=>{ const c=Math.cos(yaw), s=Math.sin(yaw), nu=Math.ceil(w/4), nv=Math.ceil(d/4); for(let i=0;i<=nu;i++) for(let j=0;j<=nv;j++){ const u=-w/2+i*w/nu, v=-d/2+j*d/nv; if(roadNear(x+u*c+v*s,z-u*s+v*c,1.5)) return true; } return false; };
  const onField=(x,z)=>zoneAt(x,z)===Z.AIRFIELD;
  const landmarks=map.landmarks.map(([name,x,z,h,style])=>({name,x,z,h,style,r:style==='stadium'?90:style==='ship'?80:28}));
  const clear=(x,z,r)=>!roadNear(x,z,r+3)&&!onField(x,z)&&!landmarks.some(l=>Math.hypot(l.x-x,l.z-z)<l.r+r);

  // ---- streets and blocks (Miami is a grid city): deterministic for any chunk ----
  const spacing=zn=>zn===Z.LOW||zn===Z.INDUSTRIAL?128:64;
  const cores=map.districts.filter(d=>d[4]==='core'||d[4]==='dense');
  const PASTEL=['#f7d9c4','#bfe3e0','#f9f1c7','#f4c2d0','#d5e5f7','#ffffff','#e8d5f2'];
  function blocksIn(cx,cz){ // building specs for one chunk
    const out=[];
    for(let bx=0;bx<CH/64;bx++) for(let bz=0;bz<CH/64;bz++){
      const x=cx*CH+bx*64+32, z=cz*CH+bz*64+32, zn=zoneAt(x,z); if(!URBAN(zn)) continue;
      const r=rng((bx+cx*7919)*31+(bz+cz*6007)+17);
      const add=(px,pz,w,d,h,kind,colour,extra)=>{ h=Math.max(3.4,Math.round(h/3.2)*3.2); if([[0,0],[w/2,d/2],[-w/2,d/2],[w/2,-d/2],[-w/2,-d/2]].every(([u,v])=>{ const q=zoneAt(px+u,pz+v); return URBAN(q)&&clear(px+u,pz+v,1); })&&!onRoad(px,pz,w,d)&&!overlaps(px,pz,w,d)) out.push({x:px,z:pz,w,d,h,kind,colour,...extra}); };
      if(zn===Z.CORE){ const d=Math.min(1,Math.min(...cores.map(c=>Math.hypot(x-c[1],z-c[2])/c[3]))); const h=28+(1-d)*90*r()+r()*40;
        add(x+(r()-0.5)*8,z+(r()-0.5)*8,24+r()*14,24+r()*14,h,r()<0.7?'glass':'office',['#ffffff','#cfe4ff','#d8f0ea','#ffe9d0'][r()*4|0],{crown:r()<0.5}); }
      else if(zn===Z.DENSE||zn===Z.MID){ for(const [u,v] of [[-13,-13],[13,-13],[-13,13],[13,13]]) if(r()<0.86){ const h=zn===Z.DENSE?12+r()*r()*48:5+r()*11; add(x+u,z+v,18+r()*5,18+r()*5,h,h>30?'glass':'flats',PASTEL[r()*PASTEL.length|0]); } }
      else if(zn===Z.LOW){ for(const u of [-19,0,19]) for(const v of [-17,17]) if(r()<0.6) add(x+u+(r()-0.5)*3,z+v,9+r()*4,8+r()*3,3.4+r()*2.4,'house',PASTEL[r()*PASTEL.length|0]); }
      else if(zn===Z.INDUSTRIAL&&r()<0.8) add(x,z,32+r()*16,24+r()*18,7+r()*5,'shed',['#c9ced1','#e2ddd2','#b7c4cc'][r()*3|0]);
    }
    return out;
  }

  // ---- shared resources ----
  const mats={ glass:facade('glass'), office:facade('office'), flats:facade('flats'), shed:facade('shed'),
    house:facade('flats'), solid:new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.85,side:THREE.DoubleSide}),
    land:new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.95}), tar:material({texture:'asphalt',roughness:0.9,double:true}),
    walk:material({texture:'concrete',double:true}), leaf:new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.9,flatShading:true}) };
  for(const m of [mats.tar,mats.walk]) m.vertexColors=true; mats.tar.polygonOffset=true; mats.tar.polygonOffsetFactor=-1;
  const paint=new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.6,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-3});
  for(const k of ['glass','office','flats','shed','house']) g.nightGlow.push({m:mats[k],power:0.95});
  g.nightGlow.push({m:lampGlow,power:3});
  const flora=plants(), craft=vehicleParts();
  const rooms=interiors(g,{Batch,solid:mats.solid});
  const staticBox=(x,y,z,w,h,d,yaw,bodies)=>{ const b=new CANNON.Body({mass:0,shape:new CANNON.Box(new CANNON.Vec3(w/2,h/2,d/2))}); b.position.set(x,y+h/2,z); b.quaternion.setFromEuler(0,yaw,0); g.world.addBody(b); bodies.push(b); };

  // flat strip along a segment, offset sideways: a0..a1 metres from the centre line
  const strip=(batch,a,b,a0,a1,lift,col,v0=0,ra,rb)=>{ const dx=b[0]-a[0], dz=b[2]-a[2], L=Math.hypot(dx,dz)||1, n=[-dz/L,dx/L], P=(p,r,o)=>[p[0]+r[0]*o,p[1]+lift,p[2]+r[1]*o]; batch.quad(P(a,ra||n,a0),P(a,ra||n,a1),P(b,rb||n,a1),P(b,rb||n,a0),col,[a0/6,v0,a1/6,v0,a1/6,v0+L/6,a0/6,v0+L/6]); };
  const STEPV=8/6, YELLOW=C('#e8b71f'), PAINT=C('#eceee9'), CURB=C('#cfccc4');

  const broken=new Set(); // furniture already knocked down stays down
  function build(cx,cz){
    const group=new THREE.Group(), bodies=[], ox=cx*CH, oz=cz*CH, n=CH/cell, i0=Math.round((ox-x0)/cell), j0=Math.round((oz-z0)/cell);
    const B={ glass:new Batch(), office:new Batch(), flats:new Batch(), shed:new Batch(), house:new Batch(), solid:new Batch(), tar:new Batch(), walk:new Batch(), paint:new Batch(), land:new Batch() };
    // terrain: skip chunks that are entirely open sea
    let dry=false; for(let j=0;j<n&&!dry;j++) for(let i=0;i<n;i++) if(node(i0+i,j0+j)>-3){ dry=true; break; }
    if(dry){
      const X=i=>x0+(i0+i)*cell, ZZ=j=>z0+(j0+j)*cell;
      for(let j=0;j<n;j++) for(let i=0;i<n;i++){ const zn=zoneAt(X(i)+1,ZZ(j)+1), c=C(COLOUR[zn]).offsetHSL(0,0,(hash(i0+i,j0+j)-0.5)*0.05);
        B.land.quad([X(i),corner(i0+i,j0+j+1),ZZ(j+1)].map((v,k)=>k===1?v:v),[X(i+1),corner(i0+i+1,j0+j+1),ZZ(j+1)],[X(i+1),corner(i0+i+1,j0+j),ZZ(j)],[X(i),corner(i0+i,j0+j),ZZ(j)],c);
        B.land.p.splice(-12,3,X(i),corner(i0+i,j0+j+1),ZZ(j+1)); }
      const data=[]; for(let i=0;i<=n;i++){ data.push([]); for(let j=0;j<=n;j++) data[i].push(corner(i0+i,j0+n-j)); }
      const hf=new CANNON.Body({mass:0,shape:new CANNON.Heightfield(data,{elementSize:cell})}); hf.quaternion.setFromEuler(-Math.PI/2,0,0); hf.position.set(X(0),0,ZZ(n)); g.world.addBody(hf); bodies.push(hf);
    }
    const kitx=kit({B,group,colours:{KERB:CURB,CONCRETE:C('#b9bab6'),STONE:C('#8f8676')}});
    // main roads
    for(const s of segments.get(chunkKey(cx,cz))||[]){ const {a,b,line,i,ra,rb}=s, h=line.w/2, major=line.type==='highway2'||line.type==='avenue', v=i*STEPV;
      const put=(batch,a0,a1,lift,col)=>strip(batch,a,b,a0,a1,lift,col,v,ra,rb);
      put(B.tar,-h,h,0,WHITE);
      const mx=(a[0]+b[0])/2, mz=(a[2]+b[2])/2;
      if(!inJunction(mx,mz,1)){
        for(const k of [-1,1]){ put(B.paint,k*(h-0.55),k*(h-0.35),0.03,PAINT); if(major&&i%2) put(B.paint,k*(h/2),k*(h/2)+0.16,0.03,PAINT); }
        if(major) for(const o of [-0.35,0.2]) put(B.paint,o,o+0.15,0.03,YELLOW); else put(B.paint,-0.08,0.08,0.03,YELLOW);
      }
      const up=Math.max(a[1]-ground(a[0],a[2]),b[1]-ground(b[0],b[2]));
      // edges and medians: what stands there depends on the kind of road and where it runs
      if(!inJunction(mx,mz,3)){
        const zn=zoneAt(mx,mz), town=URBAN(zn), yaw=Math.atan2(b[0]-a[0],b[2]-a[2]);
        if(line.type==='highway2') kitx.jersey(a,b,ra,rb,0);
        if(line.type==='avenue'&&town) kitx.kerb(a,b,ra,rb,0);
        if(up<=0.9) for(const k of [-1,1]){ const rx=(ra[0]+rb[0])/2*k, rz=(ra[1]+rb[1])/2*k;
          if(town&&line.type!=='highway2'){ kitx.kerb(a,b,ra,rb,k*(h+0.2)); strip(B.walk,a,b,k*(h+0.4),k*(h+2.6),0.2,WHITE,v,ra,rb); }
          else if(line.type==='highway2') kitx.guardrail(mx+rx*(h+0.9),(a[1]+b[1])/2-0.1,mz+rz*(h+0.9),yaw);
          else if(zn>=Z.SAWGRASS&&zn<=Z.MANGROVE) kitx.guardrail(mx+rx*(h+0.7),(a[1]+b[1])/2-0.1,mz+rz*(h+0.7),yaw);
          else if(zn===Z.BEACH) kitx.stone(a,b,ra,rb,k*(h+0.8)); }
        // route markers along the open road
        if(i%40===20&&up<=0.9&&line.name) kitx.sign(mx-(rb[0])*(h+2.2),(a[1]+b[1])/2,mz-(rb[1])*(h+2.2),yaw+Math.PI,line.name,line.name.startsWith('Route')?'#1d4f91':'#146b3a');
      }
      if(up>0.9){ const L=Math.hypot(b[0]-a[0],b[2]-a[2]), yaw=Math.atan2(b[0]-a[0],b[2]-a[2]), my=(a[1]+b[1])/2;
        staticBox(mx,my-0.7,mz,line.w+1.4,0.7,L+0.6,yaw,bodies);
        // continuous fascia and parapet, following the curve
        for(const k of [-1,1]){ const o=k*(h+0.3), P=(p,r,y)=>[p[0]+r[0]*o,p[1]+y,p[2]+r[1]*o]; B.solid.quad(P(a,ra,-1.1),P(b,rb,-1.1),P(b,rb,0.8),P(a,ra,0.8),CURB); staticBox(mx+Math.cos(yaw)*o,my,mz-Math.sin(yaw)*o,0.4,0.8,L+0.2,yaw,bodies); }
        if(i%5===0&&up>2) B.solid.box(mx,ground(mx,mz)-1,mz,3,my-ground(mx,mz)+0.4,1.6,yaw,CURB);
      }
    }
    // level junctions: one clean square of tarmac with stop lines and crossings on each approach
    for(const j of junctions){ if(chunkOf(j.x,j.z)!==chunkKey(cx,cz)) continue;
      const n=20, y=j.y+0.05, ring=k=>[j.x+Math.cos(k/n*Math.PI*2)*(j.r+1),y,j.z+Math.sin(k/n*Math.PI*2)*(j.r+1)];
      for(let k=0;k<n;k+=2) B.tar.quad([j.x,y,j.z],ring(k+2),ring(k+1),ring(k),WHITE,[j.x/6,j.z/6,ring(k+2)[0]/6,ring(k+2)[2]/6,ring(k+1)[0]/6,ring(k+1)[2]/6,ring(k)[0]/6,ring(k)[2]/6]);
      for(const line of j.lines){ for(let i=1;i<line.pts.length;i++){ const p=line.pts[i-1], q=line.pts[i], da=Math.hypot(p[0]-j.x,p[2]-j.z), db=Math.hypot(q[0]-j.x,q[2]-j.z), edge=j.r+2.5;
          if((da-edge)*(db-edge)>0) continue; const t=(edge-da)/(db-da||1), c=[p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t,p[2]+(q[2]-p[2])*t], L=Math.hypot(q[0]-p[0],q[2]-p[2])||1, out=db>da?1:-1, ux=(q[0]-p[0])/L*out, uz=(q[2]-p[2])/L*out, at=d=>[c[0]+ux*d,c[1],c[2]+uz*d];
          for(let x=-line.w/2+0.8;x<line.w/2-1;x+=1.4) strip(B.paint,at(0),at(2.4),x,x+0.65,0.05,PAINT);
          strip(B.paint,at(3),at(3.45),out>0?-line.w/2+0.4:0,out>0?0:line.w/2-0.4,0.05,PAINT);
          // street-name sign on the right of each approach
          if(line.name&&!line.name.startsWith('Route')){ const s=c[0]+ux*5-uz*out*(line.w/2+1.6), t=c[2]+uz*5+ux*out*(line.w/2+1.6); kitx.sign(s,c[1],t,Math.atan2(ux,uz),line.name,'#1c5c38'); } } } }
    // neighbourhood streets on the grid
    for(let k=0;k<CH/64;k++) for(let m=0;m<CH/64;m++){
      const gx=ox+k*64, gz=oz+m*64;
      for(const [dx,dz] of [[1,0],[0,1]]){
        const mx=gx+dx*32, mz=gz+dz*32, zn=zoneAt(mx,mz), sp=spacing(zn);
        if(!URBAN(zn)||(dx?gz:gx)%sp!==0) continue;
        for(let q=0;q<64;q+=4){ const a=[gx+dx*q,0,gz+dz*q], b=[gx+dx*(q+4),0,gz+dz*(q+4)]; const za=zoneAt(a[0],a[2]), zb=zoneAt(b[0],b[2]); if(!URBAN(za)||!URBAN(zb)||onField(a[0],a[2])||roadNear((a[0]+b[0])/2,(a[2]+b[2])/2,-1)) continue;
          a[1]=ground(a[0],a[2])+(dx?0.07:0.09); b[1]=ground(b[0],b[2])+(dx?0.07:0.09);
          strip(B.tar,a,b,-4,4,0,WHITE,q/6); const inner=q>=8&&q<56, busy=roadNear((a[0]+b[0])/2,(a[2]+b[2])/2,4);
          if(inner&&!busy&&q%8===0) strip(B.paint,a,b,-0.08,0.08,0.03,YELLOW);
          if(inner&&!busy){ const rn=dx?[0,1]:[-1,0]; for(const s of [-1,1]){ kitx.kerb(a,b,rn,rn,s*4.1); strip(B.walk,a,b,s*4.3,s*6.4,0.2,WHITE); } }
          if(q===8&&!busy) for(let t=-3.4;t<3;t+=1.3){ const c=[a[0]-dx*1.5,a[1],a[2]-dz*1.5], d=[a[0]+dx*0.9,a[1],a[2]+dz*0.9]; strip(B.paint,c,d,t,t+0.6,0.03,PAINT); }
        }
      }
    }
    // buildings
    const specs=blocksIn(cx,cz), records=[];
    for(const s of specs){ const marks={}; for(const k of ['glass','office','flats','shed','house','solid']) marks[k]=B[k].p.length/3; const y=ground(s.x,s.z)-0.8, col=C(s.colour);
      if(s.kind==='house'){ B.house.box(s.x,y,s.z,s.w,s.h,s.d,0,col); const top=y+s.h, a=s.w/2+0.5, b=s.d/2+0.5, rr=C(hash(s.x|0,s.z|0)<0.6?'#b5563f':'#d9d5cc'), ridge=[[s.x-a*0.45,top+2.2,s.z],[s.x+a*0.45,top+2.2,s.z]], c=[[s.x-a,top,s.z+b],[s.x+a,top,s.z+b],[s.x+a,top,s.z-b],[s.x-a,top,s.z-b]];
        B.solid.quad(c[0],c[1],ridge[1],ridge[0],rr); B.solid.quad(c[2],c[3],ridge[0],ridge[1],rr); B.solid.quad(c[1],c[2],ridge[1],ridge[1],rr); B.solid.quad(c[3],c[0],ridge[0],ridge[0],rr); }
      else { B[s.kind].box(s.x,y,s.z,s.w,s.h,s.d,0,col,B.solid); if(s.crown) B.solid.box(s.x,y+s.h,s.z,s.w*0.5,5,s.d*0.5,0,C('#cfd6dd'));
        if(s.h>9&&s.kind==='flats') B.solid.box(s.x,y+s.h,s.z,s.w*0.3,2,s.d*0.3,0,col); }
      staticBox(s.x,y,s.z,s.w,s.h,s.d,0,bodies);
      // door faces the nearest street of the grid
      const floorY=Math.max(ground(s.x,s.z),ground(s.x-s.w/2,s.z+s.d/2),ground(s.x+s.w/2,s.z+s.d/2),ground(s.x-s.w/2,s.z-s.d/2),ground(s.x+s.w/2,s.z-s.d/2))+0.06;
      const rz=((s.z%64)+64)%64, yaw=rz<32?Math.PI:0;
      const ranges=[]; for(const k in marks){ const to=B[k].p.length/3; if(to>marks[k]) ranges.push({key:k,from:marks[k],to}); }
      const rec=rooms.add({x:s.x,z:s.z,w:s.w,d:s.d,yaw,kind:s.kind,colour:s.colour,base:floorY,top:Math.max(floorY+3.1,y+s.h),seed:(s.x*31+s.z)|0,body:bodies[bodies.length-1],ranges});
      records.push(rec);
      // doorway, step and awning, visible from the street
      const [ex,ez]=rooms.door(rec,0.06), dm=B.solid.p.length/3;
      B.solid.box(ex,floorY,ez,2.1,2.4,0.08,yaw,C('#232a33')); B.solid.box(ex,floorY+2.5,ez,3,0.18,1.3,yaw,C(s.kind==='house'?'#8f4534':'#37505f'));
      ranges.push({key:'solid',from:dm,to:B.solid.p.length/3});
    }
    // vegetation
    const spots={ palm:[], cypress:[], mangrove:[], pine:[], grass:[] };
    for(let j=0;j<n;j++) for(let i=0;i<n;i++){
      const r=hash(i0+i+911,j0+j-377), x=ox+(i+hash(i0+i,j0+j+5))*cell, z=oz+(j+hash(i0+i+5,j0+j))*cell, zn=zoneAt(x,z);
      const kind=zn===Z.CYPRESS?(r<0.3?'cypress':r<0.42?'grass':null):zn===Z.MANGROVE?(r<0.55?'mangrove':null):zn===Z.SAWGRASS?(r<0.3?'grass':r<0.305?'cypress':null):zn===Z.GRASS?(r<0.012?'palm':r<0.035?'pine':null):zn===Z.BEACH?(r<0.05?'palm':null):URBAN(zn)?(r<({[Z.LOW]:0.14,[Z.MID]:0.07,[Z.DENSE]:0.05,[Z.CORE]:0.03,[Z.INDUSTRIAL]:0.015})[zn]?(r<0.02?'pine':'palm'):null):zn===Z.FARM?(r<0.01?'palm':null):null;
      if(!kind||(URBAN(zn)&&(((x%64)+64)%64<8||((x%64)+64)%64>56||((z%64)+64)%64<8||((z%64)+64)%64>56))) continue;
      if(!clear(x,z,1.5)||specs.some(s=>Math.abs(s.x-x)<s.w/2+2&&Math.abs(s.z-z)<s.d/2+2)) continue;
      spots[kind].push([x,ground(x,z),z,0.75+hash(i0+i-3,j0+j+9)*0.6,r*97]);
    }
    for(const rec of records){ if(rec.kind!=='house'||hash(rec.seed,7)>0.45) continue; const [px,pz]=rooms.door(rec,3.2), sx=px+(hash(rec.seed,9)<0.5?-3:3); if(roadNear(sx,pz,1.5)) continue;
      const car=carModel(['#d8d8d8','#22262c','#b3261e','#2457a6','#2f7d5b'][hash(rec.seed,3)*5|0]); car.position.set(sx,ground(sx,pz),pz); car.rotation.y=rec.yaw; group.add(car); staticBox(sx,ground(sx,pz),pz,1.9,1.4,4.4,rec.yaw,bodies); }
    for(let k=0;k<CH/64;k++) for(let m=0;m<CH/64;m++){ const x=ox+k*64+5.4, z=oz+m*64+22; if(URBAN(zoneAt(x,z))&&!roadNear(x,z,2)) kitx.lamp(x,ground(x,z),z,-Math.PI/2); }
    for(const j of junctions) if(chunkOf(j.x,j.z)===chunkKey(cx,cz)&&URBAN(zoneAt(j.x,j.z))) for(let k=0;k<4;k++){ const a=k*Math.PI/2+Math.PI/4, x=j.x+Math.cos(a)*(j.r+3), z=j.z+Math.sin(a)*(j.r+3); if(!roadNear(x,z,0.4)) kitx.signal(x,j.y,z,a); }
    const m4=new THREE.Matrix4(), q=new THREE.Quaternion(), up=new THREE.Vector3(0,1,0);
    for(const k in spots){ if(!spots[k].length) continue; const mesh=new THREE.InstancedMesh(flora[k],mats.leaf,spots[k].length); spots[k].forEach(([x,y,z,s,a],i)=>mesh.setMatrixAt(i,m4.compose(new THREE.Vector3(x,y,z),q.setFromAxisAngle(up,a),new THREE.Vector3(s,s,s)))); mesh.computeBoundingSphere(); mesh.castShadow=k!=='grass'; group.add(mesh); }
    for(const k of ['glass','office','flats','shed','house','solid','tar','walk','paint','land']){ const mesh=B[k].mesh(k==='paint'?paint:mats[k],!['tar','walk','paint','land'].includes(k)); if(mesh){ group.add(mesh); for(const rec of records) for(const r of rec.ranges) if(r.key===k) r.mesh=mesh; } }
    const props=kitx.finish(broken);
    g.scene.add(group); return { group, bodies, props, records };
  }

  // ---- always present: whole-island ground, sea, skyline, airports, landmarks ----
  { const step=5, w=Math.floor(nx/step), h=Math.floor(nz/step), pos=[], col=[], idx=[];
    for(let j=0;j<=h;j++) for(let i=0;i<=w;i++){ const ci=Math.min(nx-1,i*step), cj=Math.min(nz-1,j*step), zn=zones[cj*nx+ci], c=C(COLOUR[zn]); pos.push(x0+i*step*cell,zn<=1?-5:corner(ci,cj)-1.2,z0+j*step*cell); col.push(c.r,c.g,c.b); }
    for(let j=0;j<h;j++) for(let i=0;i<w;i++){ const a=j*(w+1)+i, b=a+w+1; idx.push(a,b,a+1,a+1,b,b+1); }
    const geo=new THREE.BufferGeometry(); geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3)); geo.setAttribute('color',new THREE.Float32BufferAttribute(col,3)); geo.setIndex(idx); geo.computeVertexNormals();
    const far=new THREE.Mesh(geo,mats.land); far.name='far'; g.scene.add(far);
    const sea=new THREE.Mesh(new THREE.PlaneGeometry(60000,60000).rotateX(-Math.PI/2),material({color:'#2585a8',opacity:0.86,roughness:0.12,metalness:0.25})); sea.position.y=WATER; sea.name='sea'; g.scene.add(sea);
    const major=new Batch(), tone=C('#55575c'); for(const l of lines) for(let i=1;i<l.pts.length;i++) strip(major,l.pts[i-1],l.pts[i],-l.w/2,l.w/2,-0.35,tone,0,l.side[i-1],l.side[i]); g.scene.add(major.mesh(mats.solid)); }
  const fixed={ glass:new Batch(), office:new Batch(), flats:new Batch(), shed:new Batch(), solid:new Batch(), tar:new Batch(), paint:new Batch() }, parked={ airliner:[], fighter:[], light:[] }, fixedBodies=[];
  const hall=[];
  const solidBox=(kind,x,z,w,h,d,yaw,colour,use)=>{ if(w>=5&&d>=5){ if(overlaps(x,z,w,d,yaw,1)) return; solids.push({x,z,w,d,yaw}); }
    const y=ground(x,z)-0.2, marks={[kind]:fixed[kind].p.length/3, solid:fixed.solid.p.length/3}; fixed[kind].box(x,y,z,w,h,d,yaw,C(colour),kind==='solid'?undefined:fixed.solid); staticBox(x,y,z,w,h,d,yaw,fixedBodies);
    if(w<5||d<5||h<3.2) return;
    const ranges=Object.entries(marks).map(([key,from])=>({key,from,to:fixed[key].p.length/3})).filter(r=>r.to>r.from);
    hall.push(rooms.add({x,z,w,d,yaw,colour,kind:use||(kind==='shed'||kind==='solid'?'shed':kind),base:ground(x,z)+0.1,top:y+h,seed:(x*13+z)|0,body:fixedBodies[fixedBodies.length-1],ranges})); };
  for(const a of map.airports){
    const military=a.kind==='military', runs=a.runways.map(([p,q,w,n1,n2])=>({p,q,w,L:Math.hypot(q[0]-p[0],q[1]-p[1])})).sort((u,v)=>v.L-u.L);
    const Y=(x,z,l)=>[x,ground(x,z)+l,z];
    const lay=(batch,p,q,w,lift,colour)=>{ const n=Math.ceil(Math.hypot(q[0]-p[0],q[1]-p[1])/24); for(let i=0;i<n;i++){ const at=t=>Y(p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t,lift); strip(batch,at(i/n),at((i+1)/n),-w/2,w/2,0,colour,i*4); } };
    const gray=C('#b9bcc0'), dark=C('#8f9296');
    runs.forEach((r,k)=>{ const dx=(r.q[0]-r.p[0])/r.L, dz=(r.q[1]-r.p[1])/r.L, at=(d,off)=>[r.p[0]+dx*d-dz*off,r.p[1]+dz*d+dx*off];
      lay(fixed.tar,r.p,r.q,r.w,0.1+k*0.004,dark);
      for(let d=30;d<r.L-30;d+=30) lay(fixed.paint,at(d,0),at(d+16,0),0.8,0.16,PAINT);
      for(const s of [-1,1]){ lay(fixed.paint,at(2,s*(r.w/2-1)),at(r.L-2,s*(r.w/2-1)),0.5,0.16,PAINT); for(let t=1;t<=4;t++){ lay(fixed.paint,at(6,s*t*r.w/11),at(22,s*t*r.w/11),1.1,0.17,PAINT); lay(fixed.paint,at(r.L-22,s*t*r.w/11),at(r.L-6,s*t*r.w/11),1.1,0.17,PAINT); } } });
    // taxiway beside the longest runway, on whichever side is clearer, then buildings beyond it
    const main=runs[0], dx=(main.q[0]-main.p[0])/main.L, dz=(main.q[1]-main.p[1])/main.L, yaw=Math.atan2(dx,dz);
    const onStrip=(x,z,pad)=>runs.some(r=>{ const ex=r.q[0]-r.p[0], ez=r.q[1]-r.p[1], t=Math.max(0,Math.min(1,((x-r.p[0])*ex+(z-r.p[1])*ez)/(r.L*r.L))); return Math.hypot(x-r.p[0]-ex*t,z-r.p[1]-ez*t)<r.w/2+pad; });
    const at=(d,off)=>[main.p[0]+dx*d-dz*off,main.p[1]+dz*d+dx*off];
    const clash=off=>[0.25,0.4,0.5,0.6,0.75].filter(t=>onStrip(...at(main.L*t,off),34)).length;
    let off=70, side=1; for(;off<400;off+=25){ if(!clash(off)){ side=1; break; } if(!clash(-off)){ side=-1; break; } }
    const taxi=side*40; lay(fixed.tar,at(main.L*0.04,taxi),at(main.L*0.96,taxi),12,0.12,gray);
    lay(fixed.paint,at(main.L*0.04,taxi),at(main.L*0.96,taxi),0.35,0.18,YELLOW);
    for(const t of [0.04,0.5,0.96]) lay(fixed.tar,at(main.L*t,0),at(main.L*t,side*off),12,0.13,gray);
    const apron=Math.min(260,main.L*0.6); lay(fixed.tar,at(main.L/2-apron/2,side*off),at(main.L/2+apron/2,side*off),64,0.115,gray);
    const put=(d,o2,fn)=>{ const [x,z]=at(d,side*o2); if(!onStrip(x,z,18)) fn(x,z); };
    const mid=main.L/2;
    if(a.kind==='international'){ put(mid,off+52,(x,z)=>solidBox('glass',x,z,26,13,apron*0.8,yaw,'#e8f1f7','terminal'));
      for(let d=-apron*0.35;d<=apron*0.36;d+=40){ put(mid+d,off+30,(x,z)=>solidBox('office',x,z,20,6,10,yaw,'#e6e2da')); put(mid+d+14,off+4,(x,z)=>parked.airliner.push([x,z,yaw+side*Math.PI/2])); } }
    else if(military){ for(let d=-apron*0.45;d<=apron*0.46;d+=34){ put(mid+d,off+48,(x,z)=>solidBox('solid',x,z,28,9,24,yaw,'#79806c')); for(const o2 of [-12,14]) put(mid+d,off+o2,(x,z)=>parked.fighter.push([x,z,yaw-side*Math.PI/2])); }
      put(mid-apron*0.7,off+40,(x,z)=>solidBox('shed',x,z,30,14,40,yaw,'#a9ad9c')); put(mid+apron*0.72,off+60,(x,z)=>{ for(const u of [-12,0,12]) solidBox('solid',x+u,z,9,7,9,0,'#cfd1c8'); }); }
    else { for(let d=-apron*0.4;d<=apron*0.41;d+=30){ put(mid+d,off+44,(x,z)=>solidBox('shed',x,z,18,7,22,yaw,'#d4d9dc')); put(mid+d,off,(x,z)=>parked.light.push([x,z,yaw-side*Math.PI/2])); } }
    put(mid+apron*0.55,off+34,(x,z)=>{ solidBox('solid',x,z,6,30,6,yaw,'#d9d7d0'); solidBox('glass',x,z,0.1,0.1,0.1,yaw,'#ffffff'); fixed.glass.box(x,ground(x,z)+29.8,z,11,4.5,11,yaw,C('#bfe0ee'),fixed.solid); });
    if(military){ const [x1,z1,x2,z2]=a.area; for(const [p,q] of [[[x1,z1],[x2,z1]],[[x2,z1],[x2,z2]],[[x2,z2],[x1,z2]],[[x1,z2],[x1,z1]]]){ const L=Math.hypot(q[0]-p[0],q[1]-p[1]); for(let d=0;d<L;d+=8){ const x=p[0]+(q[0]-p[0])*d/L, z=p[1]+(q[1]-p[1])*d/L; if(zoneAt(x,z)!==Z.SEA&&!roadNear(x,z,4)) fixed.solid.box(x,ground(x,z),z,0.2,2.6,0.2,0,C('#5c6063')); } } }
  }
  for(const l of landmarks){
    // stand a landmark tower in the middle of a city block, clear of the street grid and named roads
    if(!['stadium','ship'].includes(l.style)){ const fw=l.style==='warehouse'?62:36, fd=l.style==='warehouse'?52:l.style==='brick'?40:32, dz=l.style==='brick'?12:0, at=v=>Math.floor(v/64)*64+32;
      search: for(let ring=0;ring<=4;ring++) for(let i=-ring;i<=ring;i++) for(let j=-ring;j<=ring;j++){ if(Math.max(Math.abs(i),Math.abs(j))!==ring) continue; const x=at(l.x)+i*64, z=at(l.z+dz)+j*64; if(ground(x,z)>0.4&&!onRoad(x,z,fw,fd)&&!overlaps(x,z,fw,fd)){ l.x=x; l.z=z-dz; break search; } } }
    const y=ground(l.x,l.z);
    if(l.style==='stadium'){ for(let k=0;k<20;k++){ const a=k/20*Math.PI*2, x=l.x+Math.cos(a)*62, z=l.z+Math.sin(a)*48; solidBox('office',x,z,20,16+Math.abs(Math.sin(a))*8,9,-a+Math.PI/2,'#e4e7ea'); } const pitch=new Batch(); fixed.solid.box(l.x,y,l.z,70,0.4,50,0,C('#3f9a45')); }
    else if(l.style==='ship'){ for(const u of [-26,26]){ solidBox('flats',l.x+u,l.z,14,16,100,0,'#ffffff'); } }
    else if(l.style==='brick'){ solidBox('office',l.x,l.z,12,l.h,12,0,'#f0d8b4'); solidBox('office',l.x,l.z+19,30,24,22,0,'#e8c9a0'); }
    else if(l.style==='warehouse') solidBox('glass',l.x,l.z,60,l.h,48,0.3,'#dfe8f0');
    else { solidBox('glass',l.x,l.z,26,l.h*0.82,24,0,'#d5ecff'); fixed.glass.box(l.x,y+l.h*0.82,l.z,16,l.h*0.18,14,0,C('#eaf6ff'),fixed.solid); } }
  for(const k of ['glass','office','flats','shed','solid','tar','paint']){ const m=fixed[k].mesh(k==='paint'?paint:mats[k],k!=='tar'&&k!=='paint'); if(m){ m.name='fixed-'+k; g.scene.add(m); for(const rec of hall) for(const r of rec.ranges) if(r.key===k) r.mesh=m; } }
  for(const k in parked){ if(!parked[k].length) continue; const mesh=new THREE.InstancedMesh(craft[k],mats.leaf,parked[k].length), m=new THREE.Matrix4(); parked[k].forEach(([x,z,yaw],i)=>{ mesh.setMatrixAt(i,m.makeRotationY(yaw).setPosition(x,ground(x,z),z)); staticBox(x,ground(x,z),z,k==='airliner'?5:2,4,k==='airliner'?30:10,yaw,fixedBodies); }); mesh.castShadow=true; mesh.computeBoundingSphere(); mesh.name='parked-'+k; g.scene.add(mesh); }

  // distant copies of tall buildings, hidden where the detailed chunk is loaded
  const skyline=new Map();
  { const done=new Set(); for(const [,x,z,r,kind] of map.districts) if(kind==='core'||kind==='dense') for(let cx=Math.floor((x-r)/CH);cx<=Math.floor((x+r)/CH);cx++) for(let cz=Math.floor((z-r)/CH);cz<=Math.floor((z+r)/CH);cz++){ const k=chunkKey(cx,cz); if(done.has(k)) continue; done.add(k);
      const b=new Batch(); for(const s of blocksIn(cx,cz)) if(s.h>22) b.box(s.x,ground(s.x,s.z),s.z,s.w,s.h,s.d,0,C(s.colour)); const mesh=b.mesh(mats.glass); if(mesh){ g.scene.add(mesh); skyline.set(k,mesh); } } }

  // ---- streaming ----
  const loaded=new Map(); let radius=o.radius;
  const wanted=(x,z)=>{ const cx=Math.floor(x/CH), cz=Math.floor(z/CH), list=[]; for(let i=-radius;i<=radius;i++) for(let j=-radius;j<=radius;j++) if(i*i+j*j<=radius*radius+1) list.push([cx+i,cz+j,i*i+j*j]); return list.sort((a,b)=>a[2]-b[2]); };
  const load=(cx,cz)=>{ const k=chunkKey(cx,cz); loaded.set(k,build(cx,cz)); const s=skyline.get(k); if(s) s.visible=false; };
  const unload=k=>{ const c=loaded.get(k); rooms.forget(c.records); c.group.removeFromParent(); c.group.traverse(m=>{ if(m.isInstancedMesh) m.dispose(); else m.geometry?.dispose(); }); c.bodies.forEach(b=>g.world.removeBody(b)); loaded.delete(k); const s=skyline.get(k); if(s) s.visible=true; };
  const stream=(pos,budget)=>{ const list=wanted(pos.x,pos.z), keep=new Set(list.map(([a,b])=>chunkKey(a,b))); for(const [a,b] of list){ if(budget<=0) break; if(!loaded.has(chunkKey(a,b))){ load(a,b); budget--; } } for(const k of [...loaded.keys()]) if(!keep.has(k)){ const [a,b]=k.split(',').map(Number); if(Math.hypot(a-Math.floor(pos.x/CH),b-Math.floor(pos.z/CH))>radius+1.5) unload(k); } };

  const start=o.start;
  stream(new THREE.Vector3(start[0],0,start[1]),999);

  g.world2={ rooms, map, zoneAt, ground, roadNear, lines, junctions, broken, loaded, stream, landmarks,
    places:[...map.airports.map(a=>[a.name.replace(/ (International |Municipal |Executive )?Airport| Air Reserve Base/,m=>m.includes('Base')?' Air Base':' Airport'),a.x,a.z]),...map.districts.map(d=>[d[0],d[1],d[2]]),['Everglades',...[-1900,-200]]],
    teleport(x,z){ // nearest dry, open spot
      for(let r=0;r<600;r+=8) for(let a=0;a<6.3;a+=0.4){ const px=x+Math.cos(a)*r, pz=z+Math.sin(a)*r; if(ground(px,pz)>0.4&&zoneAt(px,pz)>Z.FRESH&&clear(px,pz,3)&&!blocksIn(Math.floor(px/CH),Math.floor(pz/CH)).some(s=>Math.abs(s.x-px)<s.w/2+4&&Math.abs(s.z-pz)<s.d/2+4)){ stream(new THREE.Vector3(px,0,pz),999); const p=g.player; p?.body?.position.set(px,g.heightAt(px,pz)+2,pz); p?.body?.velocity.setZero(); p?.obj.position.set(px,g.heightAt(px,pz)+2,pz); return [px,pz]; } } return null; } };
  return { zones, COLOUR };
}
