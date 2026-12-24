// WestEngine runtime: builds a game document into a three.js scene with cannon physics.
import { THREE, CANNON, GLTFLoader, EffectComposer, RenderPass, UnrealBloomPass, OutputPass } from '../vendor/vendor.js';
import { SETTINGS, validate } from './schema.js';
import { BUILTIN, material, geometry } from './assets.js';
import { generate } from './generators.js';
import { behaviors } from './behaviors.js';
import { Input, Audio, Hud, Particles } from './systems.js';
import { Shell } from './shell.js';
import { setupGameplay } from './gameplay.js';
import { setupAtmosphere } from './atmosphere.js';

const RAD=Math.PI/180;
export class Game {
  constructor(el){
    this.el=el; this.errors=[]; this.handlers={}; this.playing=false;
    this.renderer=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
    this.renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));
    this.renderer.shadowMap.enabled=true; this.renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    this.renderer.toneMapping=THREE.ACESFilmicToneMapping;
    el.appendChild(this.renderer.domElement);
    this.input=new Input(this.renderer.domElement); this.audio=new Audio(); this.hud=new Hud(el);
    this.camera=new THREE.PerspectiveCamera(70,1,0.1,4000); this.tmp=new THREE.Vector3(); this.paused=false; this.nightGlow=[];
    this.shell=new Shell(this); this.input.onGesture(()=>{ try{ this.audio.setup().resume(); }catch{ /* no audio */ } });
    new ResizeObserver(()=>this.resize()).observe(el);
    let last=performance.now();
    this.renderer.setAnimationLoop(now=>{ const dt=Math.min(0.05,(now-last)/1000); last=now; this.tick(dt); this.shell.update(dt); });
  }
  log(msg){ this.errors.push(msg); console.error('[westengine]',msg); this.hud.error(this.errors); }

  async load(doc, script){
    this.unload(); this.shell.loading.hidden=false; await new Promise(r=>setTimeout(r,20)); this.nightGlow=[]; this.doc=doc; this.errors=[]; this.handlers={};
    const bad=validate(doc,{roads:false}); bad.forEach(e=>this.log(e));
    const s=this.settings={...SETTINGS,...doc.settings};
    this.hud.clear(); this.scene=new THREE.Scene(); this.world=new CANNON.World({gravity:new CANNON.Vec3(0,s.gravity,0)});
    this.world.broadphase=new CANNON.SAPBroadphase(this.world);
    // colliders are positioned after they are made, so their bounds must be refreshed as they are added
    const add=this.world.addBody.bind(this.world); this.world.addBody=body=>{ body.updateAABB(); add(body); }; this.world.allowSleep=true;
    this.world.defaultContactMaterial.friction=0.4; this.world.defaultContactMaterial.restitution=0.05;
    // characters and cars set their own velocity, so the ground must not drag on them
    const ground=new CANNON.Material('ground'), mover=this.moverMaterial=new CANNON.Material('mover');
    this.world.addContactMaterial(new CANNON.ContactMaterial(mover,ground,{friction:0,restitution:0}));
    this.world.addEventListener('addBody',e=>{ e.body.material??=ground; });
    this.entities=[]; this.vars={score:0,...doc.vars}; this.time=0; this.clock=s.time; this.heightAt=()=>0; this.indoors=false; this.world2=this.mapImage=this.toggleMap=null; this.flatten=this.roads=this.stimulus=this.say=null; this.blocks=[]; this.doors=[]; this.people=[]; this.particles=new Particles(this.scene);
    this.hemi=new THREE.HemisphereLight('#dfeeff','#6a5a45',s.ambient); this.sun=new THREE.DirectionalLight('#fff3dd',2.2);
    Object.assign(this.sun.shadow.camera,{left:-60,right:60,top:60,bottom:-60,near:1,far:400}); this.sun.shadow.mapSize.set(2048,2048); this.sun.shadow.bias=-0.0004; this.sun.castShadow=true;
    this.scene.add(this.hemi,this.sun,this.sun.target); this.daylight();
    for(const g of doc.generators||[]) try{ await generate(this,g); }catch(e){ this.log(`generator ${g.type}: ${e.message}`); }
    for(const e of doc.entities||[]) try{ this.spawn(e); }catch(err){ this.log(`entity ${e.name||'?'}: ${err.message}`); }
    this.composer=new EffectComposer(this.renderer); this.composer.addPass(new RenderPass(this.scene,this.camera));
    this.bloomPass=null; if(s.bloom>0) this.composer.addPass(this.bloomPass=new UnrealBloomPass(new THREE.Vector2(512,512),s.bloom,0.4,0.9));
    this.composer.addPass(new OutputPass()); this.renderer.toneMappingExposure=s.exposure; this.resize();
    const cam=doc.camera||{pos:[14,10,18],look:[0,1,0]}; this.camera.position.set(...cam.pos); this.camera.lookAt(...cam.look);
    this.hud.add(doc.ui||[]); this.script=script; setupGameplay(this); setupAtmosphere(this);
    if(script) try{ script(this); }catch(e){ this.log('script: '+e.message); }
    this.shell.apply(); this.shell.loading.hidden=true;
  }
  unload(){
    this.playing=false; this.paused=false; this.hud.clear(); this.input.release(); this.audio.engine(0);
    this.scene?.traverse(o=>{ o.geometry?.dispose(); [].concat(o.material||[]).forEach(m=>{m.map?.dispose(); m.dispose();}); });
    this.composer?.dispose();
  }
  daylight(){
    const s=this.settings, a=(this.clock-6)/12*Math.PI, up=Math.sin(a), day=THREE.MathUtils.clamp(up*3+0.35,0,1);
    this.sunDir=new THREE.Vector3(Math.cos(a),Math.max(0.15,Math.abs(up)),0.35).normalize();
    const sky=new THREE.Color('#0b1024').lerp(new THREE.Color(s.sky),day);
    this.scene.background=sky; this.scene.fog=s.fog?new THREE.Fog(sky,s.fog[0],s.fog[1]):null;
    const dim={rain:0.55,storm:0.35,snow:0.8}[s.weather]??1;
    if(dim<1) sky.lerp(new THREE.Color(s.weather==='snow'?'#c5ccd6':'#4b5563'),(1-dim)*day);
    this.sun.intensity=(0.6+1.65*day)*dim; this.sun.color.set('#9db8ff').lerp(new THREE.Color('#fff3dd'),day); this.hemi.intensity=s.ambient*(1.1+0.15*day); this.night=1-day;
    for(const n of this.nightGlow||[]) n.m.emissiveIntensity=this.night*n.power;
  }

  // ---- entities ----
  resolve(def){
    if(!def.use) return def;
    const base=this.doc.prefabs?.[def.use]||BUILTIN[def.use]||{};
    return {...base,...def,use:undefined,behaviors:[...(base.behaviors||[]),...(def.behaviors||[])],children:[...(base.children||[]),...(def.children||[])]};
  }
  spawn(source, parent){
    const def=this.resolve(source);
    const size=def.size||[1,1,1], mat=()=>material(def.material??{color:def.color||'#b8c0cc'},this.doc.materials);
    let obj;
    if(def.shape){ const m=mat(); if(def.color&&def.material) m.color.set(def.color); obj=new THREE.Mesh(geometry(def.shape,size),m); obj.castShadow=obj.receiveShadow=def.shadow!==false; }
    else if(def.light){ const c=def.color||'#ffd9a0', i=def.intensity??30, r=def.range??20;
      obj=def.light==='sun'?new THREE.DirectionalLight(c,def.intensity??1):def.light==='spot'?new THREE.SpotLight(c,i,r,0.6,0.4):new THREE.PointLight(c,i,r); }
    else obj=new THREE.Group();
    obj.name=def.name||def.shape||def.light||source.use||'entity';
    obj.position.set(...(def.pos||[0,0,0])); if(def.ground) obj.position.y+=this.heightAt(obj.position.x,obj.position.z);
    obj.rotation.set(...(def.rot||[0,0,0]).map(v=>v*RAD)); if(def.scale) obj.scale.set(...[].concat(def.scale.length?def.scale:[def.scale,def.scale,def.scale]));
    obj.visible=def.visible!==false;
    (parent?parent.obj:this.scene).add(obj);
    const e={name:obj.name,def,source,obj,tags:def.tags||[],behaviors:[],children:[],alive:true,parent};
    obj.userData.entity=e; this.entities.push(e);
    if(def.model) new GLTFLoader().load(def.model,g=>{ g.scene.traverse(o=>{o.castShadow=o.receiveShadow=true;}); obj.add(g.scene); if(g.animations.length){ e.mixer=new THREE.AnimationMixer(g.scene); e.mixer.clipAction(g.animations[0]).play(); } },undefined,()=>this.log(`${e.name}: could not load model ${def.model}`));
    for(const c of def.children||[]) e.children.push(this.spawn(c,e));
    const names=(def.behaviors||[]).map(b=>typeof b==='string'?{type:b}:b);
    const moving=names.find(b=>['player','vehicle','wander','follow'].includes(b.type));
    let physics=def.physics ?? (moving?'dynamic':def.shape&&!names.some(b=>['collectible','trigger','hazard'].includes(b.type))?'static':'none');
    if(physics!=='none'&&(def.shape||def.model||moving)) this.addBody(e,physics,size,moving);
    if(def.particles) this.particles.emitter(e,def.particles);
    for(const b of names){ const make=behaviors[b.type]; if(make) e.behaviors.push(make(this,e,b)); }
    return e;
  }
  addBody(e,physics,size,moving){
    const [w,h,d]=size, p=new THREE.Vector3(), q=new THREE.Quaternion(); e.obj.updateWorldMatrix(true,false); e.obj.matrixWorld.decompose(p,q,new THREE.Vector3());
    const body=new CANNON.Body({mass:physics==='dynamic'?(e.def.mass??(moving?60:5)):0});
    const shape=e.def.shape;
    if(shape==='sphere'||(moving&&moving.type!=='vehicle')) body.addShape(new CANNON.Sphere(shape==='sphere'?w/2:Math.max(w,d)/2),new CANNON.Vec3(0,shape==='sphere'?0:-(h-Math.max(w,d))/2,0));
    else if(shape==='cylinder') body.addShape(new CANNON.Cylinder(w/2,w/2,h,12));
    else body.addShape(new CANNON.Box(new CANNON.Vec3(w/2,Math.max(h,0.05)/2,d/2)));
    body.position.copy(p); body.quaternion.copy(q); if(moving){ body.material=this.moverMaterial; body.fixedRotation=true; body.updateMassProperties(); body.allowSleep=false; }
    body.entity=e; this.world.addBody(body); e.body=body;
  }
  remove(e){
    if(!e||!e.alive) return; e.alive=false; e.children.forEach(c=>this.remove(c));
    e.obj.removeFromParent(); if(e.body) this.world.removeBody(e.body);
    this.entities.splice(this.entities.indexOf(e),1);
  }

  // ---- script API ----
  find(name){ return this.entities.find(e=>e.name===name); }
  tagged(tag){ return this.entities.filter(e=>e.tags.includes(tag)); }
  get player(){ return this.entities.find(e=>e.isPlayer&&e.controlled) || this.entities.find(e=>e.isPlayer); }
  on(ev,fn){ (this.handlers[ev]??=[]).push(fn); }
  emit(ev,data){ for(const f of this.handlers[ev]||[]) try{ f(data,this); }catch(e){ this.log(`on("${ev}"): ${e.message}`); } }
  add(name,n=1){ this.vars[name]=(this.vars[name]||0)+n; this.emit('var',{name,value:this.vars[name]}); }
  sound(n){ this.audio.play(n); }
  message(text,seconds=3){ this.hud.message(text,seconds); }
  burst(pos,color='#ffcc55',count=24){ this.particles.burst(pos,color,count); }
  save(slot='1'){ try{ localStorage.setItem(`westengine:${this.doc.title}:${slot}`,JSON.stringify({vars:this.vars,pos:this.player?.obj.position.toArray(),inventory:this.inventory,quests:this.quests?.map(q=>[q.step,q.done]),clock:this.clock})); return true; }catch{ return false; } }
  restore(slot='1'){ try{ const d=JSON.parse(localStorage.getItem(`westengine:${this.doc.title}:${slot}`)); if(!d) return false; Object.assign(this.vars,d.vars); Object.assign(this.inventory,d.inventory); d.quests?.forEach(([step,done],i)=>this.quests[i]&&Object.assign(this.quests[i],{step,done})); if(d.clock!=null){ this.clock=d.clock; this.daylight(); } if(d.pos&&this.player?.body) this.player.body.position.set(...d.pos); return true; }catch{ return false; } }

  play(){ this.playing=true; this.emit('start'); }
  resize(){ const w=this.el.clientWidth||1,h=this.el.clientHeight||1; this.renderer.setSize(w,h); this.composer?.setSize(w,h); this.camera.aspect=w/h; this.camera.updateProjectionMatrix(); }
  tick(dt){
    if(!this.scene||!this.composer) return;
    if(this.playing&&!this.paused){ this.step(dt); this.input.endFrame(); }
    else if(!this.playing) this.editorUpdate?.(dt);
    this.draw();
  }
  draw(){
    const f=this.player?.obj.position||this.camera.position;
    this.sun.position.copy(f).addScaledVector(this.sunDir,150); this.sun.target.position.copy(f);
    this.composer.render();
  }
  step(dt){
      this.time+=dt;
      if(this.settings.dayLength){ this.clock=(this.clock+dt*24/this.settings.dayLength)%24; this.daylight(); }
      for(const e of [...this.entities]){ if(!e.alive) continue; for(const b of e.behaviors) try{ b.update?.(dt); }catch(err){ this.log(`${e.name}: ${err.message}`); e.behaviors=[]; } e.mixer?.update(dt); }
      this.world.step(1/60,dt,4);
      for(const e of this.entities) if(e.body&&e.body.mass&&!e.parent){ e.obj.position.copy(e.body.position); if(!e.body.fixedRotation) e.obj.quaternion.copy(e.body.quaternion); if(e.body.position.y<-60){ e.body.position.set(...(e.def.pos||[0,5,0])); e.body.velocity.setZero(); } }
      this.input.poll(dt); this.audio.update(this); this.emit('update',dt); this.particles.update(dt); this.hud.update(this.vars);
  }
}
