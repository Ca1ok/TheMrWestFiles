// Procedural textures, materials, geometry and built-in prefabs. No asset files needed.
import { THREE } from '../vendor/vendor.js';

export function rng(seed=1){ let a=seed*2654435761>>>0; return ()=>{ a=a+0x6D2B79F5|0; let t=Math.imul(a^a>>>15,1|a); t^=t+Math.imul(t^t>>>7,61|t); return ((t^t>>>14)>>>0)/4294967296; }; }

const cache = {};
export function texture(name){
  if (cache[name]) return cache[name];
  const S=256, c=document.createElement('canvas'); c.width=c.height=S; const x=c.getContext('2d'), r=rng(name.length*97+name.charCodeAt(0));
  const fill=(col)=>{x.fillStyle=col;x.fillRect(0,0,S,S);};
  const noise=(n,a)=>{ for(let i=0;i<n;i++){ const v=r()<0.5?0:255; x.fillStyle=`rgba(${v},${v},${v},${r()*a})`; x.fillRect(r()*S,r()*S,1+r()*3,1+r()*3); } };
  const base={grass:'#5a8a3c',dirt:'#8a6a47',asphalt:'#45474c',concrete:'#a9a8a2',brick:'#c9bfb0',wood:'#96683d',metal:'#9aa2ab',sand:'#d8c48f',windows:'#b9bec6',checker:'#d9d9d9',tiles:'#c7c2b8',rock:'#77736d'}[name]||'#ffffff';
  fill(base);
  if(name==='brick') for(let j=0;j<8;j++) for(let i=-1;i<4;i++){ x.fillStyle=`hsl(14,48%,${34+r()*14}%)`; x.fillRect(i*64+(j%2)*32+2,j*32+2,60,28); }
  if(name==='wood') for(let j=0;j<S;j+=3){ x.fillStyle=`rgba(50,25,5,${r()*0.3})`; x.fillRect(0,j,S,1+r()*2); }
  if(name==='windows') for(let j=0;j<4;j++) for(let i=0;i<4;i++){ x.fillStyle=`hsl(208,${25+r()*20}%,${22+r()*25}%)`; x.fillRect(i*64+10,j*64+12,44,42); }
  if(name==='checker') for(let j=0;j<8;j++) for(let i=0;i<8;i++) if((i+j)%2){ x.fillStyle='#777'; x.fillRect(i*32,j*32,32,32); }
  if(name==='tiles'){ x.strokeStyle='rgba(0,0,0,.3)'; x.lineWidth=3; for(let i=0;i<=S;i+=64){ x.strokeRect(i,-2,64,S+4); x.strokeRect(-2,i,S+4,64); } }
  if(name!=='windows'&&name!=='checker') noise(name==='metal'?900:5000, name==='rock'?0.4:0.18);
  const t=new THREE.CanvasTexture(c); t.wrapS=t.wrapT=THREE.RepeatWrapping; t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=8;
  return cache[name]=t;
}

export function material(def, library={}){
  if (typeof def==='string') def = library[def] || { texture:def };
  def = def||{};
  const m=new THREE.MeshStandardMaterial({ color:def.color||'#ffffff', roughness:def.roughness??0.85, metalness:def.metalness??0,
    emissive:def.emissive||'#000000', emissiveIntensity:def.glow??1, transparent:(def.opacity??1)<1, opacity:def.opacity??1, side:def.double?THREE.DoubleSide:THREE.FrontSide });
  if (def.texture){ const t=texture(def.texture).clone(); t.needsUpdate=true; const rp=def.repeat||1; t.repeat.set(rp,rp); m.map=t; }
  return m;
}

export function geometry(shape, s){
  const [w,h,d]=s;
  switch(shape){
    case 'sphere': return new THREE.SphereGeometry(w/2,24,16);
    case 'cylinder': return new THREE.CylinderGeometry(w/2,w/2,h,20);
    case 'cone': return new THREE.ConeGeometry(w/2,h,20);
    case 'capsule': return new THREE.CapsuleGeometry(w/2,Math.max(0.01,h-w),6,14);
    case 'plane': return new THREE.PlaneGeometry(w,d).rotateX(-Math.PI/2);
    case 'torus': return new THREE.TorusGeometry(w/2,h/2,12,32);
    case 'wedge': { const g=new THREE.BoxGeometry(w,h,d), p=g.attributes.position; for(let i=0;i<p.count;i++) if(p.getY(i)>0&&p.getZ(i)>0) p.setY(i,-h/2); g.computeVertexNormals(); return g; }
    default: return new THREE.BoxGeometry(w,h,d);
  }
}

const part=(shape,size,pos,color,extra)=>({shape,size,pos,color,physics:'none',...extra});
export const BUILTIN = {
  tree:{ children:[part('cylinder',[0.5,3,0.5],[0,1.5,0],'#6b4a2f'),part('sphere',[3,3,3],[0,4,0],'#3f7d35'),part('sphere',[2,2,2],[0.9,3.3,0.4],'#4b8c3c')] },
  pine:{ children:[part('cylinder',[0.4,2,0.4],[0,1,0],'#5a3f28'),part('cone',[3,3,3],[0,3,0],'#2e5e34'),part('cone',[2.2,2.6,2.2],[0,4.4,0],'#35693a')] },
  rock:{ children:[part('sphere',[1.8,1.8,1.8],[0,0.3,0],'#807b73',{scale:[1,0.6,0.85]})] },
  bush:{ children:[part('sphere',[1.3,1.3,1.3],[0,0.45,0],'#4f8a3d',{scale:[1,0.7,1]})] },
  lamp:{ children:[part('cylinder',[0.18,4.5,0.18],[0,2.25,0],'#3b3f46'),part('sphere',[0.5,0.5,0.5],[0,4.6,0],'#fff2c4',{material:{color:'#fff2c4',emissive:'#ffdd88',glow:2}})] },
  house:{ children:[{shape:'box',size:[7,3.5,6],pos:[0,1.75,0],material:'brick',physics:'static'},part('cone',[10,2.6,10],[0,4.8,0],'#8c4a3a',{rot:[0,45,0]}),part('box',[1.2,2.2,0.1],[0,1.1,3.05],'#4a3524')] },
};
