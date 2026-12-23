// Editor drawing tools: click out roads, drag out building boxes. Also the snapping used by forge.road().
import { THREE } from '../vendor/vendor.js';

export function addRoad(doc,points,type){
  let gen=(doc.generators??=[]).find(g=>g.type==='roads'); if(!gen) doc.generators.push(gen={type:'roads',nodes:{},roads:[]});
  gen.nodes??={}; gen.roads??=[];
  const at=v=>[v[0],v[v.length-1]];
  const nodeFor=p=>{
    for(const [id,v] of Object.entries(gen.nodes)){ const q=at(v.pos||v); if(Math.hypot(q[0]-p[0],q[1]-p[1])<12) return id; }
    let n=1; while(gen.nodes['n'+n]) n++; const id='n'+n;
    // snapping onto the middle of a road splits it into a junction
    for(const e of gen.roads){ const c=[at(gen.nodes[e.from]?.pos||gen.nodes[e.from]||[1e9,0]),...(e.via||[]),at(gen.nodes[e.to]?.pos||gen.nodes[e.to]||[1e9,0])];
      for(let i=1;i<c.length;i++){ const [a,b]=[c[i-1],c[i]], dx=b[0]-a[0], dz=b[1]-a[1], L=dx*dx+dz*dz, t=((p[0]-a[0])*dx+(p[1]-a[1])*dz)/L; if(t<=0.05||t>=0.95) continue; const q=[a[0]+dx*t,a[1]+dz*t];
        if(Math.hypot(q[0]-p[0],q[1]-p[1])<8){ gen.nodes[id]=q.map(Math.round); gen.roads.push({...e,from:id,via:c.slice(i,-1)}); e.to=id; e.via=c.slice(1,i); return id; } } }
    gen.nodes[id]=p.map(Math.round); return id; };
  const from=nodeFor(points[0]), to=nodeFor(points[points.length-1]);
  if(from!==to) gen.roads.push({from,to,type,via:points.slice(1,-1).map(p=>p.map(Math.round))});
}
export function addBox(doc,box){ let gen=(doc.generators??=[]).find(g=>g.type==='buildings'); if(!gen) doc.generators.push(gen={type:'buildings',boxes:[]}); (gen.boxes??=[]).push(box); }

export function drawingTools(game,orbit,{mode,done}){
  const el=game.renderer.domElement, ray=new THREE.Raycaster(); let pts=[], start=null, preview=null;
  const ground=e=>{ const r=el.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2((e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2),game.camera);
    const hit=ray.intersectObjects(game.scene.children.filter(o=>['terrain','road','building'].includes(o.name)))[0]; return hit?hit.point:ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),0),new THREE.Vector3()); };
  const show=points=>{ preview?.removeFromParent(); preview=null; if(points.length<2) return; preview=new THREE.Line(new THREE.BufferGeometry().setFromPoints(points.map(p=>p.clone().setY(p.y+1))),new THREE.LineBasicMaterial({color:'#ffcc33',depthTest:false})); game.scene.add(preview); };
  const rect=(a,b)=>[a,new THREE.Vector3(b.x,a.y,a.z),b,new THREE.Vector3(a.x,a.y,b.z),a];
  const finishRoad=()=>{ const p=pts.map(v=>[v.x,v.z]); pts=[]; show([]); if(p.length>1) done({road:p}); };
  el.addEventListener('pointerdown',e=>{ const m=mode(); if(!m||e.button!==0||game.playing) return; const p=ground(e); if(!p) return;
    if(m==='road') pts.push(p); else { start=p; orbit.enabled=false; } });
  el.addEventListener('pointermove',e=>{ const m=mode(); if(!m||game.playing) return; const p=ground(e); if(!p) return; if(m==='road'&&pts.length) show([...pts,p]); else if(start) show(rect(start,p)); });
  el.addEventListener('pointerup',e=>{ if(!start) return; const p=ground(e)||start; orbit.enabled=true; const w=Math.abs(p.x-start.x), d=Math.abs(p.z-start.z); show([]); if(w>2&&d>2) done({box:{pos:[(p.x+start.x)/2,(p.z+start.z)/2].map(Math.round),size:[Math.round(w),0,Math.round(d)]}}); start=null; });
  el.addEventListener('dblclick',finishRoad);
  addEventListener('keydown',e=>{ if(e.code==='Enter'&&mode()==='road'&&pts.length) finishRoad(); if(e.code==='Escape'){ pts=[]; start=null; show([]); } });
}
