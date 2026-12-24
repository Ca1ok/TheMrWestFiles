// Ready-made gameplay. Each entry: (game, entity, options) => { update(dt) }
import { THREE, CANNON } from '../vendor/vendor.js';
import { BEHAVIORS } from './schema.js';

const V=()=>new THREE.Vector3();
const flat=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const near=(g,e,r)=>g.player&&g.player!==e&&g.player.obj.position.distanceTo(e.obj.getWorldPosition(V()))<r;

function grounded(g,body){
  const r=body.shapes[0].radius||0.5, o=body.shapeOffsets[0].y, from=body.position.vadd(new CANNON.Vec3(0,o,0));
  let hit=false; g.world.raycastAll(from,from.vadd(new CANNON.Vec3(0,-r-0.2,0)),{skipBackfaces:false},h=>{ if(h.body!==body) hit=true; }); return hit;
}
function steer(body,obj,dir,speed,dt){
  body.velocity.x=dir.x*speed; body.velocity.z=dir.z*speed;
  if(dir.lengthSq()>0.01){ let d=Math.atan2(dir.x,dir.z)-obj.rotation.y; d=Math.atan2(Math.sin(d),Math.cos(d)); obj.rotation.y+=d*Math.min(1,dt*12); }
}
function chase(g,pos,target,dist,height,yaw,pitch,dt){
  const want=V().set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)).multiplyScalar(dist).add(pos); want.y+=height;
  want.y=Math.max(want.y,g.heightAt(want.x,want.z)+0.5);
  g.camera.position.lerp(want,Math.min(1,dt*14)); g.camera.lookAt(pos.x,pos.y+height*0.6,pos.z);
}

const B = {
  player(g,e,o){
    e.isPlayer=true; e.controlled=true; let yaw=0, pitch=o.view==='top'?1.25:0.3;
    return { update(dt){
      if(!e.controlled) return;
      const i=g.input, look=i.lookDelta(); yaw-=look.x*0.004; pitch=THREE.MathUtils.clamp(pitch+look.y*0.004*(o.view==='first'?-1:1),-1.2,1.4);
      const m=i.move(), dir=V().set(m.x,0,-m.y).applyAxisAngle(new THREE.Vector3(0,1,0),yaw);
      steer(e.body,e.obj,dir,o.speed*(i.down('ShiftLeft')?o.run:1),dt);
      if((i.hit('Space'))&&grounded(g,e.body)){ e.body.velocity.y=o.jump; g.sound('jump'); }
      const p=e.obj.position;
      if(o.view==='first'||g.indoors){ e.obj.visible=false; g.camera.position.set(p.x,p.y+o.height*0.4,p.z); g.camera.rotation.set(pitch,yaw,0,'YXZ'); }
      else { e.obj.visible=true; chase(g,p,null,o.view==='top'?o.distance*2.5:o.distance,o.height,yaw,pitch,dt); }
    }};
  },
  vehicle(g,e,o){
    let speed=0, yaw=e.obj.rotation.y, driver=null, start=o.drive===true;
    e.obj.rotation.set(0,yaw,0);
    return { update(dt){
      const i=g.input;
      if(start){ start=false; const walker=g.entities.find(x=>x!==e&&x.isPlayer&&x.controlled); if(walker){ driver=walker; walker.controlled=false; walker.obj.visible=false; g.world.removeBody(walker.body); } e.isPlayer=e.controlled=true; }
      else if(i.hit('KeyE')){
        if(driver){ e.controlled=e.isPlayer=false; driver.controlled=true; driver.obj.visible=true; const p=e.body.position; driver.body.position.set(p.x+Math.cos(yaw)*3,p.y+1,p.z-Math.sin(yaw)*3); g.world.addBody(driver.body); driver=null; }
        else if(near(g,e,4)&&g.player.body){ driver=g.player; driver.controlled=false; driver.obj.visible=false; g.world.removeBody(driver.body); e.isPlayer=e.controlled=true; }
      }
      const m=e.controlled?i.move():{x:0,y:0};
      if(e.impact){ speed*=e.impact; e.impact=0; }
      speed+=m.y*o.accel*dt; speed*=1-dt*(m.y?0.25:1.6); speed=THREE.MathUtils.clamp(speed,-o.speed/3,o.speed);
      yaw-=m.x*o.turn*dt*THREE.MathUtils.clamp(speed/8,-1,1);
      e.obj.rotation.y=yaw; e.body.quaternion.setFromEuler(0,yaw,0);
      e.body.velocity.x=Math.sin(yaw)*speed; e.body.velocity.z=Math.cos(yaw)*speed;
      if(driver) driver.obj.position.copy(e.obj.position);
      if(e.controlled) g.audio.engine(speed||0.01); else if(e.wasDriven) g.audio.engine(0); e.wasDriven=e.controlled;
      if(e.controlled) chase(g,e.obj.position,null,10,3,yaw+Math.PI,0.18,dt);
    }};
  },
  follow(g,e,o){ return { update(dt){ const t=(o.target&&g.find(o.target))||g.player; if(!t) return; const d=V().subVectors(t.obj.position,e.obj.position); d.y=0; const l=d.length(); steer(e.body,e.obj,l<o.range&&l>o.stop?d.normalize():V(),o.speed,dt); }}; },
  wander(g,e,o){ const home=e.obj.position.clone(); let goal=home.clone(), wait=0;
    return { update(dt){ wait-=dt; if(wait<0||flat(goal,e.obj.position)<1){ wait=3+Math.random()*4; goal.set(home.x+(Math.random()-0.5)*o.radius*2,0,home.z+(Math.random()-0.5)*o.radius*2); } const d=V().subVectors(goal,e.obj.position); d.y=0; steer(e.body,e.obj,d.normalize(),o.speed,dt); }}; },
  patrol(g,e,o){ let i=0; const pts=(Array.isArray(o.points)?o.points:[]).map(p=>V().set(...p));
    return { update(dt){ if(!pts.length) return; const d=V().subVectors(pts[i],e.obj.position), l=d.length(); if(l<0.3) i=(i+1)%pts.length; else { e.obj.position.addScaledVector(d,Math.min(1,o.speed*dt/l)); e.body?.position.copy(e.obj.position); } }}; },
  spin(g,e,o){ return { update(dt){ e.obj.rotation[o.axis in {x:1,z:1}?o.axis:'y']+=o.speed*dt; }}; },
  bob(g,e,o){ const y=e.obj.position.y; return { update(){ e.obj.position.y=y+Math.sin(g.time*o.speed)*o.height; }}; },
  collectible(g,e,o){ return { update(){ if(near(g,e,1.6)){ g.add(o.counter,o.value); g.sound(o.sound); g.burst(e.obj.position); g.emit('collect',e); g.remove(e); } }}; },
  trigger(g,e,o){ let inside=false, done=false; return { update(){ const now=near(g,e,o.radius); if(now&&!inside&&!done){ g.emit(o.event,e); done=o.once; } inside=now; }}; },
  hazard(g,e,o){ let cool=0; return { update(dt){ cool-=dt; if(cool<0&&near(g,e,o.radius)){ cool=1; g.emit('damage',{target:g.player,amount:o.damage}); g.player.damage?.(o.damage); g.sound('hit'); } }}; },
  health(g,e,o){ e.hp=e.maxHp=o.hp; e.damage=n=>{ if(!e.alive) return; e.hp-=n; if(e.isPlayer) g.vars.health=Math.max(0,e.hp); if(e.hp<=0){ g.burst(e.obj.position,'#ff5533',60); g.stimulus?.('explosion',e.obj.position); g.sound('explode'); g.emit('death',e); if(!e.isPlayer) g.remove(e); else { e.hp=e.maxHp; g.vars.health=e.hp; e.body?.position.set(...(e.def.pos||[0,3,0])); } } }; if((e.def.behaviors||[]).some(b=>(b.type||b)==='player')) g.vars.health=o.hp; return {}; },
  shooter(g,e,o){ let cool=0; const shots=[];
    return { update(dt){ cool-=dt;
      if(cool<0&&e.controlled!==false&&(g.input.down('KeyF')||g.input.mouseDown)){ cool=o.rate; const dir=g.camera.getWorldDirection(V()), m=new THREE.Mesh(new THREE.SphereGeometry(0.15,8,6),new THREE.MeshBasicMaterial({color:'#ffe27a'})); m.position.copy(e.obj.position).addScaledVector(dir,1.2); m.position.y+=0.5; g.scene.add(m); shots.push({m,dir,life:2}); g.sound('shoot'); }
      for(let i=shots.length-1;i>=0;i--){ const s=shots[i]; s.life-=dt; s.m.position.addScaledVector(s.dir,o.speed*dt);
        const t=g.entities.find(x=>x!==e&&x.damage&&x.obj.position.distanceTo(s.m.position)<1.2);
        if(t) t.damage(o.damage);
        if(t||s.life<0||s.m.position.y<g.heightAt(s.m.position.x,s.m.position.z)){ g.burst(s.m.position,'#ffe27a',8); s.m.removeFromParent(); shots.splice(i,1); } } }}; },
  door(g,e,o){ const shut=e.obj.position.clone(), open=shut.clone().add(V().set(...o.open));
    return { update(dt){ const by=g.player&&g.player.obj.position.distanceTo(shut)<o.radius, want=by&&(!o.needs||g.has(o.needs))?open:shut; e.obj.position.lerp(want,Math.min(1,dt*4)); e.body?.position.copy(e.obj.position); }}; },
  pickup(g,e,o){ return { update(){ if(near(g,e,1.6)){ g.give(o.item||e.name,o.count); g.sound('coin'); g.emit('pickup',e); g.remove(e); } }}; },
  lookAt(g,e,o){ return { update(){ const t=(o.target&&g.find(o.target))||g.player; if(t) e.obj.lookAt(t.obj.position.x,e.obj.position.y,t.obj.position.z); }}; },
};

export const behaviors = Object.fromEntries(Object.entries(B).map(([type,make])=>[type,(g,e,given)=>{
  const defaults=Object.fromEntries(Object.entries(BEHAVIORS[type]).map(([k,v])=>[k,typeof v!=='string'?v:v.includes(' ')?undefined:v.split('|')[0]]));
  return make(g,e,{...defaults,...given});
}]));
