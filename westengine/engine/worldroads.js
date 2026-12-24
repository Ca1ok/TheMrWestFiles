// Turns raw map polylines into a clean road network: duplicates merged, curves smoothed,
// crossings turned into level junctions. Pure JS so it can be tested without a browser.
export const ROAD_W={ highway2:20, avenue:18, road:13, street:9, country:9 };
const RANK={ highway2:5, avenue:4, road:3, street:2, country:1 }, STEP=8;
const dist=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1]);
function resample(pts,step){ const out=[pts[0]]; for(let i=1;i<pts.length;i++){ const a=pts[i-1],b=pts[i], n=Math.max(1,Math.ceil(dist(a,b)/step)); for(let k=1;k<=n;k++) out.push([a[0]+(b[0]-a[0])*k/n,a[1]+(b[1]-a[1])*k/n]); } return out; }
function smooth(pts,passes){ let p=pts; for(let n=0;n<passes;n++) p=p.map((q,i)=>i===0||i===p.length-1?q:[(p[i-1][0]+2*q[0]+p[i+1][0])/4,(p[i-1][1]+2*q[1]+p[i+1][1])/4]); return p; }
class Index { // segments by 32 m cell
  constructor(){ this.m=new Map(); }
  add(line,i){ const a=line.pts[i-1],b=line.pts[i], k=Math.floor((a[0]+b[0])/64)+','+Math.floor((a[1]+b[1])/64); (this.m.get(k)||this.m.set(k,[]).get(k)).push({line,i,a,b}); }
  near(x,z){ const cx=Math.floor(x/32), cz=Math.floor(z/32), out=[]; for(let i=-1;i<=1;i++) for(let j=-1;j<=1;j++) out.push(...this.m.get((cx+i)+','+(cz+j))||[]); return out; }
}
const closest=(s,x,z)=>{ const dx=s.b[0]-s.a[0], dz=s.b[1]-s.a[1], t=Math.max(0,Math.min(1,((x-s.a[0])*dx+(z-s.a[1])*dz)/(dx*dx+dz*dz||1))), p=[s.a[0]+dx*t,s.a[1]+dz*t]; return { p, t, d:Math.hypot(x-p[0],z-p[1]) }; };

export function cleanRoads(raw, blocked=()=>false){
  const index=new Index(), lines=[];
  const ordered=raw.map(([name,type,pts])=>({name,type,pts,w:ROAD_W[type]||10})).sort((a,b)=>RANK[b.type]-RANK[a.type]);
  for(const road of ordered){
    const pts=smooth(resample(road.pts,STEP),10);
    // a stretch running alongside a road that already exists is the same road: drop it
    const dup=pts.map((p,i)=>{ if(blocked(p)) return true; const q=pts[Math.min(i+1,pts.length-1)], o=pts[Math.max(i-1,0)], L=dist(o,q)||1, dx=(q[0]-o[0])/L, dz=(q[1]-o[1])/L;
      return index.near(...p).some(s=>{ const c=closest(s,...p), l=dist(s.a,s.b)||1; return c.d<(road.w+s.line.w)/2+10&&Math.abs(dx*(s.b[0]-s.a[0])+dz*(s.b[1]-s.a[1]))/l>0.8; }); });
    let run=[];
    const flush=(from,to)=>{ if(run.length>4){ // join the loose ends onto whatever road they were cut away from
        for(const [end,cut] of [[0,from],[run.length-1,to]]){ if(!cut) continue; let best=null; for(const s of index.near(...run[end])){ const c=closest(s,...run[end]); if(c.d<40&&(!best||c.d<best.d)) best=c; } if(best) end?run.push(best.p):run.unshift(best.p); }
        const line={name:road.name,type:road.type,w:road.w,pts:smooth(resample(run,STEP),2)}; lines.push(line); for(let i=1;i<line.pts.length;i++) index.add(line,i); }
      run=[]; };
    let start=0; pts.forEach((p,i)=>{ if(dup[i]){ if(run.length) flush(start,true); } else { if(!run.length) start=i>0; run.push(p); } }); flush(start,false);
  }
  // crossings and T junctions
  const junctions=[];
  const note=(p,a,b)=>{ const r=Math.max(a.w,b.w)/2+2; const old=junctions.find(j=>Math.hypot(j.x-p[0],j.z-p[1])<Math.max(j.r,r)+8); if(old){ old.r=Math.max(old.r,r); old.lines.add(a).add(b); } else junctions.push({x:p[0],z:p[1],r,lines:new Set([a,b])}); };
  for(const line of lines){
    for(let i=1;i<line.pts.length;i++){ const a=line.pts[i-1], b=line.pts[i];
      for(const s of index.near((a[0]+b[0])/2,(a[1]+b[1])/2)){ if(s.line===line) continue; const rx=b[0]-a[0], rz=b[1]-a[1], sx=s.b[0]-s.a[0], sz=s.b[1]-s.a[1], c=rx*sz-rz*sx; if(Math.abs(c)<1e-6) continue; const t=((s.a[0]-a[0])*sz-(s.a[1]-a[1])*sx)/c, u=((s.a[0]-a[0])*rz-(s.a[1]-a[1])*rx)/c; if(t>=0&&t<=1&&u>=0&&u<=1) note([a[0]+rx*t,a[1]+rz*t],line,s.line); } }
    for(const end of [line.pts[0],line.pts[line.pts.length-1]]) for(const s of index.near(...end)) if(s.line!==line&&closest(s,...end).d<3){ note(end,line,s.line); break; }
  }
  return { lines, junctions };
}
