// Road furniture: raised kerbs, concrete and stone barriers, breakable guardrails, signs and posts.
import { THREE } from '../vendor/vendor.js';
import { material } from './assets.js';

const signs=new Map();
export const lampGlow=new THREE.MeshStandardMaterial({color:'#fff4cf',emissive:'#ffd27a',emissiveIntensity:0});
function signMaterial(text,colour){ // one texture per wording, shared by every chunk
  const key=colour+text; if(signs.has(key)) return signs.get(key);
  const c=document.createElement('canvas'); c.width=512; c.height=128; const x=c.getContext('2d');
  x.fillStyle=colour; x.fillRect(0,0,512,128); x.strokeStyle='#fff'; x.lineWidth=6; x.strokeRect(7,7,498,114); x.fillStyle='#fff'; x.font='bold 56px sans-serif'; x.textAlign='center'; x.textBaseline='middle'; x.fillText(text.toUpperCase(),256,66,470);
  const t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=8;
  const m=new THREE.MeshStandardMaterial({map:t,roughness:0.6,emissive:'#ffffff',emissiveMap:t,emissiveIntensity:0.12}); signs.set(key,m); return m;
}
let shared;
function parts(){ return shared??={
  rail:new THREE.BoxGeometry(0.12,0.34,7.8).translate(0,0.66,0), leg:new THREE.BoxGeometry(0.14,0.75,0.14).translate(0,0.37,0),
  post:new THREE.CylinderGeometry(0.07,0.07,2.6,6).translate(0,1.3,0), plate:new THREE.PlaneGeometry(3.2,0.8),
  pole:new THREE.CylinderGeometry(0.1,0.14,5.6,6).translate(0,2.8,0), arm:new THREE.BoxGeometry(0.1,0.1,1.4).translate(0,5.5,0.65), head:new THREE.BoxGeometry(0.34,0.16,0.7).translate(0,5.42,1.3),
  signal:new THREE.BoxGeometry(0.34,0.9,0.3).translate(0,3.6,0), lens:[['#e0352b',0.28],['#e8b71f',0],['#2fbf5a',-0.28]].map(([c,y])=>[new THREE.SphereGeometry(0.1,8,6).translate(0,3.6+y,0.16),new THREE.MeshBasicMaterial({color:c})]),
  steel:material({color:'#b7bdc4',metalness:0.7,roughness:0.35}), dark:material({color:'#555b63',metalness:0.5}) }; }

export function kit({B,group,colours}){
  const rails=[], posts=[], props=[];
  const {STONE,CONCRETE,KERB}=colours;
  // extruded strip with a top and two sides: kerbs, median barriers, stone walls
  const wall=(a,b,ra,rb,off,width,height,colour,lift=0)=>{ const P=(p,r,o,h)=>[p[0]+r[0]*o,p[1]+lift+h,p[2]+r[1]*o], l=off-width/2, r=off+width/2;
    B.solid.quad(P(a,ra,l,height),P(a,ra,r,height),P(b,rb,r,height),P(b,rb,l,height),colour);
    for(const o of [l,r]) B.solid.quad(P(a,ra,o,0),P(b,rb,o,0),P(b,rb,o,height),P(a,ra,o,height),colour); };
  return {
    kerb:(a,b,ra,rb,off)=>wall(a,b,ra,rb,off,0.4,0.22,KERB),
    jersey:(a,b,ra,rb,off)=>{ wall(a,b,ra,rb,off,0.7,0.35,CONCRETE); wall(a,b,ra,rb,off,0.28,0.95,CONCRETE); },
    stone:(a,b,ra,rb,off)=>wall(a,b,ra,rb,off,0.55,0.8,STONE),
    lamp(x,y,z,yaw){ posts.push({kind:'lamp',x,y,z,yaw,half:0.3}); },
    signal(x,y,z,yaw){ posts.push({kind:'signal',x,y,z,yaw:-yaw-Math.PI/2,half:0.3}); },
    guardrail(x,y,z,yaw){ rails.push({kind:'rail',x,y,z,yaw,half:4}); },
    sign(x,y,z,yaw,text,colour='#146b3a'){ posts.push({kind:'sign',x,y,z,yaw,half:0.3,text,colour}); },
    finish(broken){
      const s=parts(), m=new THREE.Matrix4(), q=new THREE.Quaternion(), up=new THREE.Vector3(0,1,0), one=new THREE.Vector3(1,1,1), hidden=new THREE.Matrix4().makeScale(0,0,0);
      const place=(x,y,z,yaw)=>m.compose(new THREE.Vector3(x,y,z),q.setFromAxisAngle(up,yaw),one).clone();
      const inst=(geo,mat,n)=>{ const mesh=new THREE.InstancedMesh(geo,mat,n); mesh.castShadow=false; group.add(mesh); return mesh; };
      if(rails.length){ const beam=inst(s.rail,s.steel,rails.length), legs=inst(s.leg,s.dark,rails.length*2);
        rails.forEach((r,i)=>{ r.id=`${r.x.toFixed(0)},${r.z.toFixed(0)}`; const dx=Math.sin(r.yaw)*2.6, dz=Math.cos(r.yaw)*2.6;
          r.hide=()=>{ beam.setMatrixAt(i,hidden); legs.setMatrixAt(i*2,hidden); legs.setMatrixAt(i*2+1,hidden); beam.instanceMatrix.needsUpdate=legs.instanceMatrix.needsUpdate=true; };
          r.piece=()=>new THREE.Mesh(s.rail,s.steel);
          beam.setMatrixAt(i,place(r.x,r.y,r.z,r.yaw)); legs.setMatrixAt(i*2,place(r.x+dx,r.y,r.z+dz,r.yaw)); legs.setMatrixAt(i*2+1,place(r.x-dx,r.y,r.z-dz,r.yaw)); props.push(r); });
        beam.computeBoundingSphere(); legs.computeBoundingSphere(); }
      for(const p of posts){ p.id=`${p.x.toFixed(0)},${p.z.toFixed(0)}`; const g=new THREE.Group(); g.position.set(p.x,p.y,p.z); g.rotation.y=p.yaw;
        if(p.kind==='lamp') g.add(new THREE.Mesh(s.pole,s.dark),new THREE.Mesh(s.arm,s.dark),new THREE.Mesh(s.head,lampGlow));
        else if(p.kind==='signal') g.add(new THREE.Mesh(s.post,s.dark),new THREE.Mesh(s.signal,s.dark),...s.lens.map(([geo,m])=>new THREE.Mesh(geo,m)));
        else { const pole=new THREE.Mesh(s.post,s.dark), plate=new THREE.Mesh(s.plate,signMaterial(p.text,p.colour)); plate.position.set(0,2.9,0.06); const back=new THREE.Mesh(s.plate,s.dark); back.position.set(0,2.9,0.04); back.rotation.y=Math.PI; g.add(pole,plate,back); }
        group.add(g);
        p.hide=()=>g.visible=false; p.piece=()=>{ const c=g.clone(); c.visible=true; return c; }; props.push(p); }
      for(const p of props) if(broken.has(p.id)){ p.hide(); p.dead=true; }
      return props;
    },
  };
}

// Hitting furniture: fast cars smash through it, slow ones are stopped.
export function breakables(g,world){
  const flying=[], broken=world.broken;
  g.on('update',dt=>{
    const me=g.player; if(me?.body){ const p=me.body.position, v=me.body.velocity, speed=Math.hypot(v.x,v.z), reach=me.def.behaviors?.some(b=>(b.type||b)==='vehicle')?1.7:0.5;
      for(const chunk of world.loaded.values()) for(const prop of chunk.props){ if(prop.dead||Math.abs(prop.x-p.x)>10||Math.abs(prop.z-p.z)>10) continue;
        const sx=Math.sin(prop.yaw), sz=Math.cos(prop.yaw), along=Math.max(-prop.half,Math.min(prop.half,(p.x-prop.x)*(prop.kind==='rail'?sx:1)+(p.z-prop.z)*(prop.kind==='rail'?sz:0))), qx=prop.x+(prop.kind==='rail'?sx*along:0), qz=prop.z+(prop.kind==='rail'?sz*along:0), d=Math.hypot(p.x-qx,p.z-qz);
        if(d>reach||Math.abs(p.y-prop.y)>3) continue;
        if(speed>9){ prop.dead=true; prop.hide(); broken.add(prop.id); me.impact=prop.kind==='rail'?0.72:0.92; g.sound('hit'); g.burst(new THREE.Vector3(qx,prop.y+0.8,qz),'#cfd4da',14);
          const piece=prop.piece(); piece.position.set(prop.x,prop.y,prop.z); piece.rotation.y=prop.yaw; g.scene.add(piece); flying.push({m:piece,v:new THREE.Vector3(v.x*0.6,5+Math.random()*3,v.z*0.6),spin:(Math.random()-0.5)*9,floor:prop.y,life:3}); }
        else if(d>0.01){ p.x=qx+(p.x-qx)/d*reach; p.z=qz+(p.z-qz)/d*reach; me.impact=0.5; } } }
    for(let i=flying.length-1;i>=0;i--){ const f=flying[i]; f.life-=dt; f.v.y-=18*dt; f.m.position.addScaledVector(f.v,dt); f.m.rotation.x+=f.spin*dt; f.m.rotation.z+=f.spin*0.6*dt; if(f.m.position.y<f.floor){ f.m.position.y=f.floor; f.v.multiplyScalar(0.5); f.v.y=Math.abs(f.v.y)*0.4; f.spin*=0.6; } if(f.life<0){ f.m.removeFromParent(); flying.splice(i,1); } }
  });
}
