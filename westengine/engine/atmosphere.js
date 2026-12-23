// Weather, street lamps and lit windows.
import { THREE } from '../vendor/vendor.js';
import { material } from './assets.js';

export function setupAtmosphere(g){
  const kind=g.settings.weather;
  if(kind==='rain'||kind==='snow'||kind==='storm'){
    const snow=kind==='snow', n=kind==='storm'?3500:2000, pos=new Float32Array(n*3);
    for(let i=0;i<n;i++){ pos[i*3]=(Math.random()-0.5)*60; pos[i*3+1]=Math.random()*30; pos[i*3+2]=(Math.random()-0.5)*60; }
    // snow is dots; rain is short falling streaks
    const geo=new THREE.BufferGeometry(), verts=snow?pos:new Float32Array(n*6); geo.setAttribute('position',new THREE.BufferAttribute(verts,3));
    const look={color:snow?'#ffffff':'#a9c8e8',transparent:true,opacity:snow?0.85:0.4,depthWrite:false};
    const pts=snow?new THREE.Points(geo,new THREE.PointsMaterial({...look,size:0.14})):new THREE.LineSegments(geo,new THREE.LineBasicMaterial(look)); pts.frustumCulled=false; pts.name='weather'; g.scene.add(pts);
    let flash=4;
    g.on('update',dt=>{ const fall=(snow?2:22)*dt, a=pos;
      for(let i=0;i<n;i++){ a[i*3+1]-=fall; if(snow) a[i*3]+=Math.sin(g.time+i)*dt*0.5; if(a[i*3+1]<0) a[i*3+1]+=30; if(!snow){ const x=a[i*3], y=a[i*3+1], z=a[i*3+2]; verts.set([x,y,z,x,y+0.55,z],i*6); } }
      geo.attributes.position.needsUpdate=true; pts.position.set(g.camera.position.x,g.camera.position.y-12,g.camera.position.z);
      if(kind==='storm'&&(flash-=dt)<0){ flash=5+Math.random()*9; g.flash=0.25; g.sound('explode'); }
      if(g.flash>0){ g.flash-=dt; g.hemi.intensity=3; if(g.flash<=0) g.daylight(); } });
  }
  if(g.settings.lamps&&g.roads){ // instanced, so hundreds cost two draw calls; no real lights
    const spots=[];
    for(const r of g.roads.ribbons){ if(!r.edge||r.spec.surface) continue; let next=10; for(const w of r.rows) if(w.s>=next){ next+=32; const half=(w.cs.median+[...w.cs.f,...w.cs.b].reduce((a,b)=>a+b,0))/2+w.cs.shoulder+Math.max(0.4,w.cs.sidewalk-0.4); spots.push([w.p[0]+w.r[0]*half,w.y,w.p[1]+w.r[1]*half]); } }
    const pole=new THREE.InstancedMesh(new THREE.CylinderGeometry(0.09,0.12,5,6),material({color:'#3b3f46'}),spots.length), glow=material({color:'#fff2c4',emissive:'#ffcf70'}), head=new THREE.InstancedMesh(new THREE.BoxGeometry(0.5,0.25,0.5),glow,spots.length), m=new THREE.Matrix4();
    spots.forEach(([x,y,z],i)=>{ pole.setMatrixAt(i,m.makeTranslation(x,y+2.5,z)); head.setMatrixAt(i,m.makeTranslation(x,y+5.1,z)); });
    pole.name=head.name='lamps'; g.scene.add(pole,head); g.nightGlow.push({m:glow,power:3});
  }
  g.daylight();
}
