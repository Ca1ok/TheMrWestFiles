// Low-poly cars and people shared by traffic, parked cars, walkers and the player.
import { THREE, mergeGeometries } from '../vendor/vendor.js';
const box=(w,h,d,x,y,z)=>new THREE.BoxGeometry(w,h,d).translate(x,y,z);
let geo;
function shapes(){ if(geo) return geo;
  const side=new THREE.Shape(); [[-2.2,0.38],[2.2,0.38],[2.25,0.75],[1.95,0.98],[0.95,1.05],[-1.55,1.05],[-2.2,0.95]].forEach(([x,y],i)=>side[i?'lineTo':'moveTo'](x,y));
  const body=new THREE.ExtrudeGeometry(side,{depth:1.82,bevelEnabled:true,bevelSize:0.06,bevelThickness:0.06,bevelSegments:1}).translate(0,0,-0.91).rotateY(-Math.PI/2);
  const cab=new THREE.Shape(); [[-1.35,1.05],[0.8,1.05],[0.2,1.55],[-0.95,1.55]].forEach(([x,y],i)=>cab[i?'lineTo':'moveTo'](x,y));
  const glass=new THREE.ExtrudeGeometry(cab,{depth:1.66,bevelEnabled:false}).translate(0,0,-0.83).rotateY(-Math.PI/2);
  const roof=box(1.6,0.06,1.1,0,1.57,-0.37);
  const wheels=mergeGeometries([[-0.93,1.4],[0.93,1.4],[-0.93,-1.4],[0.93,-1.4]].map(([x,z])=>new THREE.CylinderGeometry(0.38,0.38,0.28,12).rotateZ(Math.PI/2).translate(x,0.38,z)));
  const hubs=mergeGeometries([[-1.08,1.4],[1.08,1.4],[-1.08,-1.4],[1.08,-1.4]].map(([x,z])=>new THREE.CylinderGeometry(0.19,0.19,0.03,8).rotateZ(Math.PI/2).translate(x,0.38,z)));
  const head=mergeGeometries([box(0.42,0.14,0.06,-0.6,0.76,2.29),box(0.42,0.14,0.06,0.6,0.76,2.29)]), tail=mergeGeometries([box(0.4,0.14,0.06,-0.65,0.82,-2.27),box(0.4,0.14,0.06,0.65,0.82,-2.27)]);
  const torso=box(0.5,0.62,0.28,0,1.22,0), leg=box(0.18,0.84,0.2,0,-0.42,0), arm=box(0.12,0.62,0.14,0,-0.31,0), skull=new THREE.SphereGeometry(0.17,10,8).translate(0,1.73,0), hair=new THREE.SphereGeometry(0.18,10,5,0,7,0,1.4).translate(0,1.75,0);
  return geo={body,glass,roof,wheels,hubs,head,tail,torso,leg,arm,skull,hair};
}
const mats=new Map();
const mat=(color,extra)=>{ const k=color+JSON.stringify(extra||{}); if(!mats.has(k)) mats.set(k,new THREE.MeshStandardMaterial({color,roughness:0.6,...extra})); return mats.get(k); };
export function carModel(paint){ const s=shapes(), c=new THREE.Group(), add=(g,m)=>{ const o=new THREE.Mesh(g,m); o.castShadow=true; c.add(o); };
  add(s.body,mat(paint,{metalness:0.45,roughness:0.28})); add(s.glass,mat('#1b2735',{metalness:0.6,roughness:0.08})); add(s.roof,mat(paint,{metalness:0.45,roughness:0.28})); add(s.wheels,mat('#17181a',{roughness:0.95})); add(s.hubs,mat('#c9ced4',{metalness:0.8,roughness:0.3})); add(s.head,mat('#fff7da',{emissive:'#fff0b0',emissiveIntensity:0.6})); add(s.tail,mat('#c4231c',{emissive:'#8a0f0a',emissiveIntensity:0.7})); return c; }
export function personModel(shirt,skin,trousers='#2e3a52'){ const s=shapes(), p=new THREE.Group(), mesh=(g,m,x=0,y=0)=>{ const o=new THREE.Mesh(g,m); o.position.set(x,y,0); p.add(o); return o; };
  mesh(s.torso,mat(shirt)); mesh(s.skull,mat(skin)); mesh(s.hair,mat('#2b1d14'));
  const limbs=[mesh(s.leg,mat(trousers),-0.13,0.91),mesh(s.leg,mat(trousers),0.13,0.91),mesh(s.arm,mat(skin),-0.32,1.5),mesh(s.arm,mat(skin),0.32,1.5)];
  p.userData.walk=(phase,amount)=>{ const a=Math.sin(phase)*0.6*amount; limbs[0].rotation.x=a; limbs[1].rotation.x=-a; limbs[2].rotation.x=-a*0.8; limbs[3].rotation.x=a*0.8; };
  return p; }
