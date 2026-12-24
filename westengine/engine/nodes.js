// Evaluates a building node graph into geometry, in local metres: origin at the middle of the
// footprint on the ground, +y up, +z the front.
import { THREE } from '../vendor/vendor.js';
import { compile, NODES } from './nodedefs.js';
import { rng } from './assets.js';

const MAX_PIECES=20000, BASE={ color:'#d9d4cc' };
const V=(x,y,z)=>new THREE.Vector3(x,y,z);
const geo=tris=>{ const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(tris,3)); return g; };

// a volume is a prism: polygon footprint (front edge first), base y and height. Walls face outwards.
function prism(poly,y,h,mat=BASE,collide=true){
  const t=[], n=poly.length, p=(i,yy)=>[poly[i][0],yy,poly[i][1]];
  for(let i=0;i<n;i++){ const j=(i+1)%n; t.push(...p(i,y),...p(j,y+h),...p(j,y), ...p(i,y),...p(i,y+h),...p(j,y+h)); }
  for(let i=1;i<n-1;i++) t.push(...p(0,y+h),...p(i+1,y+h),...p(i,y+h), ...p(0,y),...p(i,y),...p(i+1,y));
  return { geo:geo(t), mat, collide, vol:{ poly, y, h } };
}
const rect=(x,z,w,d)=>[[x+w/2,z+d/2],[x-w/2,z+d/2],[x-w/2,z-d/2],[x+w/2,z-d/2]];
const mesh=(g,mat=BASE,collide=true)=>({ geo:g.index?g.toNonIndexed():g, mat, collide });

function centre(poly){ return poly.reduce((a,p)=>[a[0]+p[0]/poly.length,a[1]+p[1]/poly.length],[0,0]); }
// move every edge of a convex footprint inwards by d metres
function insetPoly(poly,d){
  const n=poly.length, lines=poly.map((a,i)=>{ const b=poly[(i+1)%n], dx=b[0]-a[0], dz=b[1]-a[1], L=Math.hypot(dx,dz)||1; return { x:a[0]-dz/L*d, z:a[1]+dx/L*d, dx:dx/L, dz:dz/L }; });
  const out=lines.map((l,i)=>{ const k=lines[(i+n-1)%n], den=k.dx*l.dz-k.dz*l.dx; if(Math.abs(den)<1e-6) return [l.x,l.z]; const t=((l.x-k.x)*l.dz-(l.z-k.z)*l.dx)/den; return [k.x+k.dx*t,k.z+k.dz*t]; });
  // reject a footprint that has turned inside out
  return out.every((p,i)=>{ const q=out[(i+1)%n]; return (q[0]-p[0])*lines[i].dx+(q[1]-p[1])*lines[i].dz>0.05; })?out:null;
}
const tops=pieces=>{ const v=pieces.filter(p=>p.vol); const high=Math.max(...v.map(p=>p.vol.y+p.vol.h)); return v.filter(p=>p.vol.y+p.vol.h>high-0.05); };
// local frame of a footprint: centre, axis along the front edge and across it, half sizes
function frame(poly){
  const c=centre(poly), a=poly[0], b=poly[1], L=Math.hypot(a[0]-b[0],a[1]-b[1])||1, u=[(a[0]-b[0])/L,(a[1]-b[1])/L], v=[-u[1],u[0]];
  const ext=ax=>Math.max(...poly.map(p=>Math.abs((p[0]-c[0])*ax[0]+(p[1]-c[1])*ax[1])));
  return { c, u, v, a:ext(u), b:ext(v) };
}

export function evaluate(graph,box,{floor=3.2,seed=1,params={}}={}){
  const [W,H,D]=box, random=rng(seed), problems=[];
  const vars={ W,H,D, FH:floor, random, ...graph.params, ...params };
  let budget=MAX_PIECES;
  const spend=list=>{ budget-=list.length; if(budget<0) throw new Error(`more than ${MAX_PIECES} pieces; lower a count`); return list; };

  const run=(id,env,memo,stack)=>{
    if(!id) return [];
    if(Array.isArray(id)) return id.flatMap(x=>run(x,env,memo,stack));
    if(memo.has(id)) return memo.get(id);
    const n=graph.nodes[id]; if(!n) throw new Error(`missing node "${id}"`);
    if(stack.has(id)) throw new Error(`node "${id}" feeds itself`);
    stack.add(id);
    const def=NODES[n.type], num=(v,e=env)=>{ const x=typeof v==='string'?compile(v)(e):v; if(!Number.isFinite(x)) throw new Error(`node "${id}": "${v}" is not a number`); return x; };
    const p=k=>n[k]??def.params[k], val=(k,e)=>num(p(k),e), vec=(k,e)=>p(k).map(v=>num(v,e));
    const src=(s='in')=>run(n[s],env,memo,stack);
    let out=[];
    switch(n.type){
      case 'input': out=[prism(rect(0,0,W,D),0,H)]; break;
      case 'box': { const [w,h,d]=vec('size'), [x,y,z]=vec('at'); if(w>0.001&&h>0.001&&d>0.001) out=[prism(rect(x,z,w,d),y,h)]; break; }
      case 'cylinder': { const r=val('radius'), h=val('height'), s=Math.max(3,Math.min(64,Math.round(val('sides')))), turn=val('turn')*Math.PI/180, [x,y,z]=vec('at');
        const poly=[...Array(s)].map((_,i)=>{ const a=Math.PI/2-Math.PI/s+turn+i*Math.PI*2/s; return [x+Math.cos(a)*r,z+Math.sin(a)*r]; }); if(r>0&&h>0) out=[prism(poly,y,h)]; break; }
      case 'sphere': { const r=val('radius'), [x,y,z]=vec('at'), g=new THREE.SphereGeometry(r,20,14); g.scale(1,val('stretch'),1); g.translate(x,y,z); out=[mesh(g)]; break; }
      case 'floors': { const src_=src().filter(q=>q.vol), count=Math.max(1,Math.min(200,Math.round(val('count'))));
        for(const q of src_) for(let i=0;i<count;i++){ const e={ ...env, i, n:count }, h=val('height',e), sh=val('shrink',e)*i, tw=val('twist',e)*i*Math.PI/180, [mx,mz]=vec('shift',e).map(v=>v*i);
          const base=sh?insetPoly(q.vol.poly,sh):q.vol.poly; if(!base) break; const c=centre(base), co=Math.cos(tw), si=Math.sin(tw);
          out.push(prism(base.map(([x,z])=>[c[0]+(x-c[0])*co-(z-c[1])*si+mx, c[1]+(x-c[0])*si+(z-c[1])*co+mz]),q.vol.y+i*h,h,q.mat,q.collide)); }
        break; }
      case 'onTop': { const h=val('height'), d=val('inset'); for(const q of tops(src())){ const poly=insetPoly(q.vol.poly,d); if(poly) out.push(prism(poly,q.vol.y+q.vol.h,h,q.mat,q.collide)); } break; }
      case 'inset': { const d=val('amount'); for(const q of src()){ if(!q.vol){ out.push(q); continue; } const poly=insetPoly(q.vol.poly,d); if(poly) out.push(prism(poly,q.vol.y,q.vol.h,q.mat,q.collide)); } break; }
      case 'transform': out=moved(src(),vec('move'),vec('rotate'),vec('scale')); break;
      case 'array': { const count=Math.max(0,Math.min(500,Math.round(val('count')))), base=src(); for(let i=0;i<count;i++){ const e={ ...env, i, n:count }; out.push(...spend(moved(base,vec('offset',e).map(v=>v*i),[0,val('turn',e)*i,0],[1,1,1]))); } break; }
      case 'mirror': { const base=src(); out=[...base,...moved(base,[0,0,0],[0,0,0],p('axis')==='z'?[1,1,-1]:[-1,1,1])]; break; }
      case 'join': out=src(); break;
      case 'switch': out=val('when')?src('a'):src('b'); break;
      case 'material': { const mat={ color:p('color'), roughness:val('roughness'), metalness:val('metalness') }; if(p('texture')) mat.texture=p('texture'); if(p('glow')==='night') mat.night=true; else if(p('glow')) Object.assign(mat,{ emissive:p('glow') });
        out=src().map(q=>({ ...q, mat, collide:q.collide&&p('collide')!==false })); break; }
      case 'facade': out=facade(n,id,env,stack,src(),{ p, num }); break;
      case 'roof': { const h=val('height'), over=val('overhang'), style=p('style'), mat={ color:p('color'), double:true }; for(const q of tops(src())) out.push(...roof(q,style,h,over,mat)); break; }
      case 'scatter': { const count=Math.min(1000,Math.round(val('count'))), margin=val('margin'), r=rng(val('seed')*977+seed), vols=tops(src());
        for(let i=0;i<count&&vols.length;i++){ const q=vols[i%vols.length], f=frame(q.vol.poly), s=(r()*2-1)*Math.max(0,f.a-margin), t=(r()*2-1)*Math.max(0,f.b-margin);
          const e={ ...env, i, n:count }, item=run(n.module,e,new Map(),stack);
          out.push(...spend(moved(item,[f.c[0]+f.u[0]*s+f.v[0]*t,q.vol.y+q.vol.h,f.c[1]+f.u[1]*s+f.v[1]*t],[0,0,0],[1,1,1]))); }
        break; }
      case 'edges': { const gap=Math.max(0.25,val('spacing'));
        for(const q of tops(src())){ const poly=q.vol.poly; for(let k=0;k<poly.length;k++){ const a=poly[k], b=poly[(k+1)%poly.length], dx=b[0]-a[0], dz=b[1]-a[1], L=Math.hypot(dx,dz), count=Math.max(1,Math.round(L/gap)), turn=Math.atan2(dz/L,-dx/L)*180/Math.PI;
          for(let i=0;i<count;i++){ const t=(i+0.5)/count, item=run(n.module,{ ...env, i, n:count, BW:L/count },new Map(),stack); out.push(...spend(moved(item,[a[0]+dx*t,q.vol.y+q.vol.h,a[1]+dz*t],[0,turn,0],[1,1,1]))); } } }
        break; }
      default: throw new Error(`unknown node type "${n.type}"`);
    }
    stack.delete(id); memo.set(id,out); return out;
  };

  // one module per bay, per storey, per wall
  function facade(n,id,env,stack,input,{ p, num }){
    const out=[], vols=input.filter(q=>q.vol), bayW=Math.max(0.5,num(p('bay'))), storey=Math.max(1,num(p('storey'))), want=p('sides'), done=new Map();
    const ground=Math.min(...vols.map(q=>q.vol.y));
    for(const q of vols){ const poly=q.vol.poly, rows=Math.max(1,Math.round(q.vol.h/storey)), BH=q.vol.h/rows, first=Math.round((q.vol.y-ground)/storey), floors=Math.round((Math.max(...vols.map(v=>v.vol.y+v.vol.h))-ground)/storey);
      const f=frame(poly);
      for(let k=0;k<poly.length;k++){ const a=poly[k], b=poly[(k+1)%poly.length], L=Math.hypot(b[0]-a[0],b[1]-a[1]); if(L<0.6) continue;
        const nx=(b[1]-a[1])/L, nz=-(b[0]-a[0])/L, front=nx*f.v[0]+nz*f.v[1], right=nx*f.u[0]+nz*f.u[1];
        const side=Math.abs(front)>=Math.abs(right)?(front>0?'front':'back'):(right>0?'right':'left');
        if(want!=='all'&&want!==side) continue;
        const bays=Math.max(1,Math.round(L/bayW)), BW=L/bays, turn=Math.atan2(nx,nz)*180/Math.PI;
        for(let row=0;row<rows;row++) for(let bay=0;bay<bays;bay++){
          const floorNo=first+row, e={ ...env, floor:floorNo, floors, bay, bays, side:k, BW, BH };
          const isDoor=n.door&&floorNo===0&&k===0&&bay===Math.floor(bays/2);
          if(!isDoor&&!num(p('when'),e)) continue;
          // identical cells share one evaluation unless the module looks at which cell it is
          const which=isDoor?n.door:n.module, key=which+':'+BW.toFixed(3)+':'+BH.toFixed(3);
          let item=done.get(key); if(!item){ item=run(which,e,new Map(),stack); if(!usesCell(which)) done.set(key,item); }
          const t=(bay+0.5)/bays, x=a[0]+(b[0]-a[0])*t, y=q.vol.y+row*BH, z=a[1]+(b[1]-a[1])*t;
          const placed=moved(item,[x,y,z],[0,turn,0],[1,1,1]); if(isDoor) placed.forEach(o=>o.door=[x+nx*1.2,y,z+nz*1.2]);
          out.push(...spend(placed));
        }
      }
    }
    return out;
  }
  const cellCache=new Map();
  function usesCell(id){ if(cellCache.has(id)) return cellCache.get(id); const n=graph.nodes[id]; let hit=false;
    if(n){ for(const [k,v] of Object.entries(n)) if(k!=='type'&&k!=='ui'){ const list=[].concat(v); if(list.some(x=>typeof x==='string'&&/\b(floor|floors|bay|bays|side)\b(?!\()|rand\(/.test(x))) hit=true; for(const x of list) if(typeof x==='string'&&x!==id&&graph.nodes[x]&&usesCell(x)) hit=true; } }
    cellCache.set(id,hit); return hit; }

  try{ return { pieces:run(graph.out,vars,new Map(),new Set()), problems }; }
  catch(e){ problems.push(e.message); return { pieces:[prism(rect(0,0,W,D),0,H,{ color:'#ff00ff' })], problems }; }
}

function moved(pieces,move,rot,scale){
  const m=new THREE.Matrix4().compose(V(...move),new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot.map(a=>a*Math.PI/180),'YXZ')),V(...scale));
  const flip=scale[0]*scale[1]*scale[2]<0, upright=!rot[0]&&!rot[2]&&scale[1]>0;
  return pieces.map(q=>{
    const g=q.geo.clone().applyMatrix4(m);
    if(flip){ const a=g.attributes.position.array; for(let i=0;i<a.length;i+=9) for(let k=0;k<3;k++){ const t=a[i+3+k]; a[i+3+k]=a[i+6+k]; a[i+6+k]=t; } }
    const out={ ...q, geo:g, vol:undefined };
    if(q.door) out.door=V(...q.door).applyMatrix4(m).toArray();
    if(q.vol&&upright){ let poly=q.vol.poly.map(([x,z])=>{ const v=V(x,0,z).applyMatrix4(m); return [v.x,v.z]; });
      if(flip) poly=[poly[1],poly[0],...poly.slice(2).reverse()];
      out.vol={ poly, y:q.vol.y*scale[1]+move[1], h:q.vol.h*scale[1] }; }
    return out;
  });
}

function roof(q,style,h,over,mat){
  const { poly, y }=q.vol, top=y+q.vol.h, f=frame(poly), solid=t=>({ geo:geo(t), mat, collide:false });
  const P=(s,yy,t)=>[f.c[0]+f.u[0]*s+f.v[0]*t, yy, f.c[1]+f.u[1]*s+f.v[1]*t];
  if(style==='flat'){ const out=[], n=poly.length, inner=insetPoly(poly,0.25); if(!inner||h<=0) return out;
    for(let i=0;i<n;i++){ const j=(i+1)%n; out.push({ ...prism([poly[i],poly[j],inner[j],inner[i]],top,h,mat,false), vol:undefined }); } return out; }
  if(style==='dome'){ const g=new THREE.SphereGeometry(1,24,10,0,Math.PI*2,0,Math.PI/2); g.scale(f.a+over,h,f.b+over); g.rotateY(Math.atan2(-f.u[1],f.u[0])); g.translate(f.c[0],top,f.c[1]); return [mesh(g,mat,false)]; }
  if(style==='pyramid'){ const big=insetPoly(poly,-over)||poly, apex=[f.c[0],top+h,f.c[1]], t=[];
    big.forEach((a,i)=>{ const b=big[(i+1)%big.length]; t.push(a[0],top,a[1],...apex,b[0],top,b[1]); }); return [solid(t)]; }
  // ridge runs along the longer side
  const along=f.a>=f.b, L=(along?f.a:f.b)+over, S=(along?f.b:f.a)+over, R=(l,yy,s)=>along?P(l,yy,s):P(-s,yy,l);
  if(style==='shed'){ const a=R(-L,top,S), b=R(L,top,S), c=R(L,top+h,-S), d=R(-L,top+h,-S), e=R(L,top,-S), g_=R(-L,top,-S);
    return [solid([...a,...c,...b,...a,...d,...c, ...b,...c,...e, ...a,...g_,...d, ...g_,...e,...c,...g_,...c,...d])]; }
  const ridge=style==='hip'?Math.max(0,L-S):L, a=R(-L,top,S), b=R(L,top,S), c=R(L,top,-S), d=R(-L,top,-S), r0=R(-ridge,top+h,0), r1=R(ridge,top+h,0);
  return [solid([...a,...r1,...b,...a,...r0,...r1, ...c,...r0,...d,...c,...r1,...r0, ...b,...r1,...c, ...d,...r0,...a])];
}

// merge pieces sharing a material; adds world-scaled UVs so textures tile evenly
export function mergePieces(pieces,into=new Map()){
  for(const q of pieces){ const key=JSON.stringify(q.mat); let m=into.get(key); if(!m) into.set(key,m={ def:q.mat, v:[] }); const a=q.geo.attributes.position.array; for(let i=0;i<a.length;i++) m.v.push(a[i]); }
  return into;
}
export function toGeometry(v){
  const g=geo(v); g.computeVertexNormals(); const n=g.attributes.normal.array, uv=new Float32Array(v.length/3*2);
  for(let i=0,j=0;i<v.length;i+=3,j+=2){ const ax=Math.abs(n[i]), ay=Math.abs(n[i+1]), az=Math.abs(n[i+2]);
    uv[j]=(ax>az&&ax>ay?v[i+2]:v[i])/4; uv[j+1]=(ay>ax&&ay>az?v[i+2]:v[i+1])/4; }
  g.setAttribute('uv',new THREE.BufferAttribute(uv,2)); return g;
}
