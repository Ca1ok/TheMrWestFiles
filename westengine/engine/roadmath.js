// Lane-level road geometry. Pure JS (no imports) so it runs in the browser and in tools/check.mjs.
// Input: nodes + roads (+ grid / roundabout helpers). Output: pieces to draw, a drivable lane graph and problems.

export const ROAD_TYPES = {
  highway: { forward: 3, backward: 0, lane: 3.7, shoulder: 1.5, sidewalk: 0, median: 0, speed: 27 },
  highway2:{ forward: 2, backward: 0, lane: 3.7, shoulder: 1.5, sidewalk: 0, median: 0, speed: 27 },
  ramp:    { forward: 1, backward: 0, lane: 4.2, shoulder: 0.8, sidewalk: 0, median: 0, speed: 18 },
  avenue:  { forward: 3, backward: 3, lane: 3.3, shoulder: 0.4, sidewalk: 3.5, median: 2, speed: 16 },
  road:    { forward: 2, backward: 2, lane: 3.3, shoulder: 0.3, sidewalk: 2.5, median: 0, speed: 14 },
  street:  { forward: 1, backward: 1, lane: 3.2, shoulder: 0.3, sidewalk: 2.2, median: 0, speed: 11 },
  oneway:  { forward: 2, backward: 0, lane: 3.2, shoulder: 0.3, sidewalk: 2.2, median: 0, speed: 11 },
  country: { forward: 1, backward: 1, lane: 3.4, shoulder: 0.8, sidewalk: 0, median: 0, speed: 20 },
  dirt:    { forward: 1, backward: 1, lane: 2.4, shoulder: 0.3, sidewalk: 0, median: 0, speed: 9, surface: 'dirt' },
  path:    { forward: 1, backward: 0, lane: 2.2, shoulder: 0, sidewalk: 0, median: 0, speed: 3, surface: 'tiles', walk: true },
};
export const ROAD_DEFAULTS = { nodes: {}, roads: [], grids: [], roundabouts: [], types: {}, drive: 'right', traffic: 0, seed: 1, autoJunctions: true };

const add=(a,b)=>[a[0]+b[0],a[1]+b[1]], sub=(a,b)=>[a[0]-b[0],a[1]-b[1]], mul=(a,s)=>[a[0]*s,a[1]*s];
const len=a=>Math.hypot(a[0],a[1]), norm=a=>{const l=len(a)||1;return [a[0]/l,a[1]/l];}, right=t=>[-t[1],t[0]];
const lerp=(a,b,t)=>a+(b-a)*t, smooth=t=>t*t*(3-2*t);
const cross=(a,b)=>a[0]*b[1]-a[1]*b[0];
function meet(p,d,q,e){ const c=cross(d,e); if(Math.abs(c)<0.08) return null; return add(p,mul(d,cross(sub(q,p),e)/c)); }
const bez=(a,c,b,n)=>Array.from({length:n+1},(_,i)=>{const t=i/n,u=1-t;return [u*u*a[0]+2*u*t*c[0]+t*t*b[0],u*u*a[1]+2*u*t*c[1]+t*t*b[1]];});
function hermite(a,ta,b,tb,n){ const L=len(sub(b,a)); return Array.from({length:n+1},(_,i)=>{ const t=i/n,t2=t*t,t3=t2*t; const h=[2*t3-3*t2+1,t3-2*t2+t,-2*t3+3*t2,t3-t2]; return [h[0]*a[0]+h[1]*ta[0]*L+h[2]*b[0]+h[3]*tb[0]*L, h[0]*a[1]+h[1]*ta[1]*L+h[2]*b[1]+h[3]*tb[1]*L]; }); }

// ---- polylines ----
function measure(pts){ const s=[0]; for(let i=1;i<pts.length;i++) s.push(s[i-1]+len(sub(pts[i],pts[i-1]))); return s; }
function at(line,d){ const {pts,s}=line; d=Math.max(0,Math.min(d,s[s.length-1])); let i=1; while(i<s.length-1&&s[i]<d) i++; const t=(d-s[i-1])/((s[i]-s[i-1])||1); return { p:add(pts[i-1],mul(sub(pts[i],pts[i-1]),t)), t:norm(sub(pts[i],pts[i-1])) }; }
function cut(line,a,b){ const n=Math.max(1,Math.ceil((b-a)/3)); return Array.from({length:n+1},(_,i)=>at(line,lerp(a,b,i/n)).p); }
function spline(ctrl,startT,endT){
  const out=[ctrl[0]];
  for(let i=0;i<ctrl.length-1;i++){
    const a=ctrl[i],b=ctrl[i+1], chord=norm(sub(b,a));
    const ta=i===0?(startT||chord):norm(sub(b,ctrl[i-1])), tb=i===ctrl.length-2?(endT||chord):norm(sub(ctrl[i+2],a));
    out.push(...hermite(a,ta,b,tb,Math.max(2,Math.ceil(len(sub(b,a))/3))).slice(1));
  }
  return out;
}

// ---- cross sections: lane widths listed from the centre outwards, per travel direction ----
function section(t){ return { f:Array(t.forward).fill(t.lane), b:Array(t.backward).fill(t.lane), median:t.median, shoulder:t.shoulder, sidewalk:t.sidewalk }; }
const flip=c=>({...c,f:c.b,b:c.f});
function mix(a,b,u){ const lanes=(x,y)=>Array.from({length:Math.max(x.length,y.length)},(_,i)=>lerp(x[i]||0,y[i]||0,u)); return { f:lanes(a.f,b.f), b:lanes(a.b,b.b), median:lerp(a.median,b.median,u), shoulder:lerp(a.shoulder,b.shoulder,u), sidewalk:lerp(a.sidewalk,b.sidewalk,u) }; }
const sum=a=>a.reduce((x,y)=>x+y,0);
// lateral offsets (positive = right of travel A->B, mirrored for left-hand traffic)
function extents(c){ const r=c.median/2+sum(c.f), l=c.median/2+sum(c.b), shift=(l-r)/2; return { r:r+shift, l:-l+shift, shift }; }
export function halfWidth(c,withWalk){ return (c.median+sum(c.f)+sum(c.b))/2+c.shoulder+(withWalk?c.sidewalk:0); }

export function buildNetwork(input){
  const cfg={...ROAD_DEFAULTS,...input}, side=cfg.drive==='left'?-1:1, problems=[], types={};
  for(const k in {...ROAD_TYPES,...cfg.types}) types[k]={...ROAD_TYPES.street,...ROAD_TYPES[k],...cfg.types[k]};
  const nodes=new Map(); let auto=0;
  const node=(id,x,z,extra)=>{ nodes.set(id,{id,p:[x,z],elev:0,arms:[],...extra}); return id; };
  for(const [id,v] of Object.entries(cfg.nodes)){ const o=Array.isArray(v)?{pos:v}:v; const p=o.pos; node(id,p[0],p[p.length-1],{elev:p.length===3?p[1]:0,control:o.control}); }
  const edges=cfg.roads.map((r,i)=>({...r,via:(r.via||[]).slice(),type:r.type||'street',label:`roads[${i}]`}));

  for(const g of cfg.grids){ const [cx,cz]=g.center||[0,0],[nx,nz]=g.count||[4,4],b=g.block||60, id=(i,j)=>`${g.id||'grid'}:${i},${j}`, a=(g.angle||0)*Math.PI/180;
    for(let i=0;i<=nx;i++) for(let j=0;j<=nz;j++){ const x=(i-nx/2)*b,z=(j-nz/2)*b; node(id(i,j),cx+x*Math.cos(a)-z*Math.sin(a),cz+x*Math.sin(a)+z*Math.cos(a),{}); }
    const main=k=>g.avenueEvery&&k%g.avenueEvery===0?'road':(g.type||'street');
    for(let i=0;i<=nx;i++) for(let j=0;j<=nz;j++){ if(i<nx) edges.push({from:id(i,j),to:id(i+1,j),via:[],type:main(j),label:'grid'}); if(j<nz) edges.push({from:id(i,j),to:id(i,j+1),via:[],type:main(i),label:'grid'}); } }

  // roundabouts: replace a node by a one-way ring
  for(const rb of cfg.roundabouts){ const c=nodes.get(rb.node); if(!c){ problems.push(`roundabouts: no node "${rb.node}"`); continue; }
    const R=rb.radius||18, joins=[];
    for(const e of edges) for(const end of ['from','to']) if(e[end]===rb.node){ const next=end==='from'?(e.via[0]||nodes.get(e.to)?.p):(e.via[e.via.length-1]||nodes.get(e.from)?.p); if(!next) continue; const d=norm(sub(next,c.p)), id=`${rb.node}#${joins.length}`; node(id,c.p[0]+d[0]*R,c.p[1]+d[1]*R,{elev:c.elev,control:'yield'}); e[end]=id; joins.push({id,a:Math.atan2(d[1],d[0])}); }
    joins.sort((a,b)=>a.a-b.a); if(side===1) joins.reverse(); // right-hand traffic circulates anticlockwise on a map
    joins.forEach((j,i)=>{ const k=joins[(i+1)%joins.length]; let sweep=k.a-j.a; if(side===1){ while(sweep>=0) sweep-=Math.PI*2; } else while(sweep<=0) sweep+=Math.PI*2;
      const n=Math.max(2,Math.ceil(Math.abs(sweep)*R/8)), via=[]; for(let s=1;s<n;s++){ const a=j.a+sweep*s/n; via.push([c.p[0]+Math.cos(a)*R,c.p[1]+Math.sin(a)*R]); }
      edges.push({from:j.id,to:k.id,via,type:rb.type||'oneway',label:'roundabout'}); });
    nodes.delete(rb.node); }

  for(let i=edges.length-1;i>=0;i--){ const e=edges[i]; if(!nodes.has(e.from)||!nodes.has(e.to)) { problems.push(`${e.label}: unknown node "${nodes.has(e.from)?e.to:e.from}"`); edges.splice(i,1); } else if(!types[e.type]){ problems.push(`${e.label}: unknown road type "${e.type}". Valid: ${Object.keys(types).join(', ')}`); edges.splice(i,1); } }

  // crossing roads on the same level become junctions
  if(cfg.autoJunctions){
    const ctrl=e=>[nodes.get(e.from).p,...e.via,nodes.get(e.to).p];
    for(let i=0;i<edges.length&&auto<400;i++) for(let j=i+1;j<edges.length;j++){
      const A=edges[i],B=edges[j]; if([B.from,B.to].some(n=>n===A.from||n===A.to)) continue;
      const a=ctrl(A),b=ctrl(B); let hit=null;
      for(let u=0;u<a.length-1&&!hit;u++) for(let v=0;v<b.length-1&&!hit;v++){ const d=sub(a[u+1],a[u]),e=sub(b[v+1],b[v]),c=cross(d,e); if(Math.abs(c)<1e-6) continue; const s=cross(sub(b[v],a[u]),e)/c, t=cross(sub(b[v],a[u]),d)/c; if(s>0.001&&s<0.999&&t>0.001&&t<0.999) hit={u,v,s,t,p:add(a[u],mul(d,s))}; }
      if(!hit) continue;
      const elev=(E,c,seg,t)=>lerp(nodes.get(E.from).elev,nodes.get(E.to).elev,(seg+t)/(c.length-1));
      const ya=elev(A,a,hit.u,hit.s), yb=elev(B,b,hit.v,hit.t); if(Math.abs(ya-yb)>=4) continue;
      const id=node(`x${++auto}`,hit.p[0],hit.p[1],{elev:(ya+yb)/2});
      const split=(E,c,seg)=>{ edges.push({...E,from:id,to:E.to,via:c.slice(seg+1,-1)}); E.to=id; E.via=c.slice(1,seg+1); };
      split(A,a,hit.u); split(B,b,hit.v); break;
    }
  }

  // arms per node
  const dirAt=(e,end)=>{ const c=[nodes.get(e.from).p,...e.via,nodes.get(e.to).p]; if(end==='to') c.reverse(); return norm(sub(c[1],c[0])); };
  for(const e of edges){ e.spec=types[e.type]; e.cs=section(e.spec); e.tan={}; e.pos={}; e.csAt={from:e.cs,to:e.cs}; e.trim={from:0,to:0};
    nodes.get(e.from).arms.push({e,end:'from',dir:dirAt(e,'from')}); nodes.get(e.to).arms.push({e,end:'to',dir:dirAt(e,'to')}); }

  const merges=[];
  // highway merge / diverge: a ramp joining a straight-through pair becomes an extra lane that tapers away
  for(const n of nodes.values()){
    if(n.arms.length!==3) continue;
    const ramp=n.arms.find(a=>a.e.type==='ramp'), main=n.arms.filter(a=>a!==ramp);
    if(!ramp||main.some(a=>a.e.type==='ramp'||a.e.spec.backward)) continue;
    const into=main.find(a=>a.end==='to'), out=main.find(a=>a.end==='from'); if(!into||!out) continue;
    const merging=ramp.end==='to', aux=merging?out:into, travel=norm(sub(out.dir,into.dir));
    const wide=section(aux.e.spec); wide.f.push(ramp.e.spec.lane);
    const offset=extents(wide).r-ramp.e.spec.lane/2-extents(aux.e.cs).shift+extents(wide).shift*0;
    ramp.e.pos[ramp.end]=add(n.p,mul(right(travel),side*(extents(aux.e.cs).r+ramp.e.spec.lane/2)));
    ramp.e.tan[ramp.end]=travel; aux.e.aux={end:aux.end,wide,len:aux.e.auxLen||70};
    merges.push({node:n,ramp,aux,merging});
    n.arms=main; n.merge=true;
  }

  // shared tangents through simple joints, trims everywhere
  for(const n of nodes.values()){
    // a sharp turn between two roads is a rounded corner, not a smooth curve
    n.corner=n.arms.length===2&&!n.merge&&n.arms[0].dir[0]*n.arms[1].dir[0]+n.arms[0].dir[1]*n.arms[1].dir[1]>-0.6;
    if(n.corner) n.control='yield';
    if(n.arms.length===2&&!n.corner){
      const [a,b]=n.arms, t=norm(sub(b.dir,a.dir)); n.through=t;
      a.e.tan[a.end]=a.end==='from'?mul(t,-1):t; b.e.tan[b.end]=b.end==='from'?t:mul(t,-1);
      const wa=halfWidth(a.e.cs), wb=halfWidth(b.e.cs), diff=Math.abs(wa-wb)+Math.abs(a.e.cs.f.length+a.e.cs.b.length-b.e.cs.f.length-b.e.cs.b.length);
      const L=n.merge?2:diff<0.2?2:Math.min(60,14+diff*6); a.e.trim[a.end]=b.e.trim[b.end]=L/2;
    } else if(n.arms.length>1){
      n.arms.sort((a,b)=>Math.atan2(a.dir[1],a.dir[0])-Math.atan2(b.dir[1],b.dir[0]));
      for(const a of n.arms) a.trim=halfWidth(a.e.cs)*0.3+2;
      n.arms.forEach((a,i)=>{ const b=n.arms[(i+1)%n.arms.length]; let th=Math.atan2(b.dir[1],b.dir[0])-Math.atan2(a.dir[1],a.dir[0]); if(th<0) th+=Math.PI*2; if(th>2.9) return;
        if(th<0.4) problems.push(`node ${n.id}: two roads leave only ${Math.round(th*57)}° apart; spread them out or use a "ramp" merge`);
        const s=Math.max(0.35,Math.sin(th)), c=Math.cos(th), wa=halfWidth(a.e.cs,true), wb=halfWidth(b.e.cs,true), r=3;
        a.trim=Math.max(a.trim,(wb+wa*c)/s+r); b.trim=Math.max(b.trim,(wa+wb*c)/s+r); });
      for(const a of n.arms) a.e.trim[a.end]=a.trim;
    }
  }

  // centrelines
  for(const e of edges){
    const A=nodes.get(e.from), B=nodes.get(e.to);
    const pts=spline([e.pos.from||A.p,...e.via,e.pos.to||B.p],e.tan.from,e.tan.to); e.line={pts,s:measure(pts)}; const L=e.line.s[pts.length-1];
    let {from:a,to:b}=e.trim; if(a+b>L-2){ const k=Math.max(0,L-2)/(a+b); a*=k; b*=k; problems.push(`${e.label} (${e.from} → ${e.to}): too short for its junctions, make it longer than ${Math.ceil(e.trim.from+e.trim.to+4)} m`); }
    e.a=a; e.b=L-b; e.L=L;
    for(let d=6;d<L-6;d+=6){ const t0=at(e.line,d-3).t,t1=at(e.line,d+3).t, turn=Math.acos(Math.min(1,t0[0]*t1[0]+t0[1]*t1[1])); if(turn>0&&6/turn<halfWidth(e.cs)+2){ problems.push(`${e.label} (${e.from} → ${e.to}): bend too tight near [${at(e.line,d).p.map(Math.round)}], add "via" points to widen it`); break; } }
    const grade=Math.abs(B.elev-A.elev)/L; if(grade>0.12) problems.push(`${e.label}: slope ${Math.round(grade*100)}% is too steep, use a longer approach`);
  }

  // ---- ribbons: the same builder makes plain road, lane-count transitions and merge tapers ----
  const ribbons=[], junctions=[], lanes=[];
  const elevOn=(e,d)=>lerp(nodes.get(e.from).elev,nodes.get(e.to).elev,smooth(Math.max(0,Math.min(1,d/e.L))));
  function ribbon(pts,csFn,elevFn,spec,meta){
    const s=measure(pts), L=s[s.length-1]||1;
    const rows=pts.map((p,i)=>{ const t=norm(sub(pts[Math.min(i+1,pts.length-1)],pts[Math.max(i-1,0)])); return { p, r:mul(right(t),side), cs:csFn(s[i]/L,s[i]), e:elevFn(s[i]/L,s[i]), s:s[i] }; });
    const r={rows,spec,...meta}; ribbons.push(r);
    // lane centre lines
    for(const dir of ['f','b']){ const count=Math.max(...rows.map(w=>w.cs[dir].length));
      for(let k=0;k<count;k++){ const path=rows.map(w=>{ const inner=w.cs.median/2+sum(w.cs[dir].slice(0,k)), off=(dir==='f'?1:-1)*(inner+(w.cs[dir][k]||0)/2)+extents(w.cs).shift; return {p:add(w.p,mul(w.r,off)),e:w.e,w:w.cs[dir][k]||0}; });
        if(dir==='b') path.reverse();
        r[dir+k]=lanes.push({pts:path.map(q=>q.p),elev:path.map(q=>q.e),next:[],speed:spec.speed,walk:!!spec.walk,index:k,full:path[0].w>1&&path[path.length-1].w>1,startW:path[0].w,endW:path[path.length-1].w})-1; } }
    return r;
  }
  const link=(a,b)=>{ if(a!==undefined&&b!==undefined&&!lanes[a].next.includes(b)) lanes[a].next.push(b); };

  for(const e of edges){
    let csFn=()=>e.cs, a=e.a, b=e.b;
    if(e.aux){ const {end,wide,len:al}=e.aux, taper=Math.min(al,(b-a)*0.9);
      csFn=(u,s)=>{ const d=end==='from'?s:(b-a)-s; return mix(wide,e.cs,smooth(Math.max(0,Math.min(1,(d-taper*0.55)/(taper*0.45))))); }; }
    e.rib=ribbon(cut(e.line,a,b),csFn,(u,s)=>elevOn(e,a+s),e.spec,{edge:e});
  }
  // lane ids of an arm, as seen from its node
  const armLanes=(a,incoming)=>{ const dir=(a.end==='to')===incoming?'f':'b', out=[]; for(let k=0;a.e.rib[dir+k]!==undefined;k++){ const l=lanes[a.e.rib[dir+k]]; if((incoming?l.endW:l.startW)>1) out.push(a.e.rib[dir+k]); } return out; };
  const armPoint=a=>{ const d=a.end==='from'?a.e.a:a.e.b, q=at(a.e.line,d); return { p:q.p, out:a.end==='from'?q.t:mul(q.t,-1), elev:elevOn(a.e,d), cs:a.e.csAt[a.end] }; };

  for(const m of merges){
    const rampIds=armLanes(m.ramp,m.merging); const dir='f', rib=m.aux.e.rib; const outer=rib[dir+(m.aux.e.cs.f.length)];
    if(outer!==undefined) for(const id of rampIds) m.merging?link(id,outer):link(outer,id);
    if(m.merging&&outer!==undefined) link(outer,rib[dir+(m.aux.e.cs.f.length-1)]);
    else if(outer!==undefined) link(rib[dir+(m.aux.e.cs.f.length-1)],outer);
  }

  for(const n of nodes.values()){
    if(n.arms.length===2&&!n.corner){
      const [a,b]=n.arms, A=armPoint(a), B=armPoint(b);
      // express both sections in the direction of travel a -> b
      const ca=a.end==='to'?A.cs:flip(A.cs), cb=b.end==='from'?B.cs:flip(B.cs), L=len(sub(B.p,A.p));
      if(L<0.05) continue;
      const rib=ribbon(hermite(A.p,mul(A.out,-1),B.p,B.out,Math.max(2,Math.ceil(L/3))),u=>mix(ca,cb,smooth(u)),u=>lerp(A.elev,B.elev,u),a.e.spec,{joint:n});
      for(const [from,to,dir] of [[a,b,'f'],[b,a,'b']]){ const inL=armLanes(from,true), outL=armLanes(to,false), mid=[]; for(let k=0;rib[dir+k]!==undefined;k++) mid.push(rib[dir+k]);
        mid.forEach((id,k)=>{ if(inL.length) link(inL[Math.min(k,inL.length-1)],id); if(outL.length) link(id,outL[Math.min(k,outL.length-1)]); }); }
    } else if(n.arms.length>1){
      const arms=n.arms.map(a=>({a,...armPoint(a)})), surface=[], walks=[], elev=arms[0].elev;
      arms.forEach((q,i)=>{ const q2=arms[(i+1)%arms.length];
        // arm side "plus" faces the next arm anticlockwise in [x,z] angle
        const edge=(q,sgn,walk)=>{ const n=right(q.out), ext=extents(q.a.end==='from'?q.cs:flip(q.cs)); const w=(sgn>0?ext.r:-ext.l)*1; const h=halfWidth(q.cs)+(walk?q.cs.sidewalk:0); return add(q.p,mul(n,sgn*h)); };
        const p0=edge(q,1,false), p1=edge(q2,-1,false), c=meet(p0,q.out,p1,q2.out)||mul(add(p0,p1),0.5), inner=bez(p0,c,p1,10);
        surface.push(edge(q,-1,false),...inner);
        if(q.cs.sidewalk>0.5||q2.cs.sidewalk>0.5){ const o0=edge(q,1,true), o1=edge(q2,-1,true), oc=meet(o0,q.out,o1,q2.out)||mul(add(o0,o1),0.5); walks.push({inner,outer:bez(o0,oc,o1,10),elev}); }
      });
      const big=arms.filter(q=>q.cs.f.length+q.cs.b.length>=4).length, control=n.control||(big>=2?'lights':arms.length>3?'stop':'yield');
      const j={node:n,centre:n.p,elev,surface,walks,control,arms,connectors:[]}; junctions.push(j);
      arms.forEach((q,i)=>{
        const inL=armLanes(q.a,true); if(!inL.length) return;
        const outs=arms.filter((o,k)=>k!==i&&armLanes(o.a,false).length).map(o=>{ const heading=mul(q.out,-1), turn=Math.atan2(cross(heading,o.out),heading[0]*o.out[0]+heading[1]*o.out[1]); return {o,turn}; }); // turn > 0 is to the right
        const kerb=side; // the turn made from the kerb lane
        outs.sort((a,b)=>(a.turn-b.turn)); if(kerb>0) outs.reverse(); // kerb-side turns first
        const count=inL.length; // lane 0 is nearest the centre
        inL.forEach((id,k)=>{ const rank=count-1-k; // 0 = kerb lane
          let allowed=outs.filter((x,m)=>count===1||outs.length===1||Math.abs(x.turn)<0.6||(rank===0&&x.turn*kerb>0.6)||(rank===count-1&&x.turn*kerb<-0.6));
          if(!allowed.length) allowed=[outs[Math.min(outs.length-1,rank)]].filter(Boolean);
          for(const {o,turn} of allowed){ const outL=armLanes(o.a,false); const target=turn*kerb>0.6?outL[outL.length-1]:turn*kerb<-0.6?outL[0]:outL[Math.min(k,outL.length-1)];
            const A=lanes[id], B=lanes[target], p0=A.pts[A.pts.length-1], p1=B.pts[0], d0=norm(sub(p0,A.pts[A.pts.length-2])), d1=norm(sub(B.pts[1],p1));
            const c=meet(p0,d0,p1,d1)||mul(add(p0,p1),0.5), pts=bez(p0,c,p1,8);
            const cid=lanes.push({pts,elev:pts.map((_,m)=>lerp(q.elev,o.elev,m/8)),next:[target],speed:Math.min(A.speed,9),junction:j,from:i,walk:A.walk})-1; A.next.push(cid); j.connectors.push(cid); }
        });
      });
    }
  }
  return { ribbons, junctions, lanes, problems:[...new Set(problems)], nodes, edges, side, config:cfg };
}
