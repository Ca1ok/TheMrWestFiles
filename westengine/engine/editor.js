// Editor + the programmatic API an AI agent drives (window.west).
import { THREE, OrbitControls, TransformControls } from '../vendor/vendor.js';
import { Game } from './core.js';
import { validate, SHAPES, GENERATORS, BEHAVIORS, ENTITY_KEYS } from './schema.js';
import { BUILTIN } from './assets.js';
import { drawingTools, addRoad, addBox } from './draw.js';
import { ROAD_TYPES } from './roadmath.js';
import { BUILDING_STYLES } from './schema.js';
import { openNodeEditor } from './nodeui.js';
import { NODES, PRESETS, validateGraph } from './nodedefs.js';
import { evaluate } from './nodes.js';

const $=s=>document.querySelector(s), params=new URLSearchParams(location.search);
const LIST=['florida','demo','quest','roadworks','town','empty'];
let name=params.get('game')||'demo', doc, script, selected=null, history=[];
const game=new Game($('#view'));
const orbit=new OrbitControls(game.camera,game.renderer.domElement), gizmo=new TransformControls(game.camera,game.renderer.domElement);
gizmo.addEventListener('dragging-changed',e=>{ orbit.enabled=!e.value; if(!e.value) commitGizmo(); });
game.editorUpdate=()=>orbit.update();
const playOnly=params.has('play');

const entities=()=>doc.entities??=[];
let future=[], clip=null, snap=0;
const snapshot=()=>{ future=[]; history.push(JSON.stringify(doc)); if(history.length>60) history.shift(); };
const draftKey=()=>'westengine:draft:'+name;
function persist(){ try{ localStorage.setItem(draftKey(),JSON.stringify(doc)); }catch{ /* draft is optional */ } }

async function rebuild(keepView=true){
  const pos=game.camera.position.clone(), target=orbit.target.clone(), was=game.playing;
  gizmo.detach(); gizmo.getHelper().removeFromParent();
  await game.load(doc,script);
  game.scene.add(gizmo.getHelper());
  if(keepView&&!was){ game.camera.position.copy(pos); orbit.target.copy(target); } else orbit.target.set(...(doc.camera?.look||[0,1,0]));
  select(selected!==null&&doc.entities?.[selected]?selected:null);
}
function select(i){
  selected=i; const e=i===null?null:game.entities.find(x=>x.source===doc.entities[i]&&!x.parent);
  if(e) gizmo.attach(e.obj); else gizmo.detach();
  $('#label').textContent=i===null?'Whole game (JSON)':'Entity (JSON)';
  $('#json').value=JSON.stringify(i===null?doc:doc.entities[i],null,1);
  const tree=$('#tree'); tree.textContent='';
  [['⚙ Game',null],...entities().map((d,k)=>[d.name||d.shape||d.use||d.light||'entity',k])].forEach(([label,k])=>{ const r=document.createElement('div'); r.className='row'+(k===i?' on':''); r.textContent=label; r.onclick=()=>select(k); tree.appendChild(r); });
}
function commitGizmo(){
  if(selected===null) return; const d=doc.entities[selected], o=gizmo.object; if(!o) return; snapshot();
  const n=v=>Math.round(v*100)/100; d.pos=[n(o.position.x),n(o.position.y-(d.ground?game.heightAt(o.position.x,o.position.z):0)),n(o.position.z)];
  const r=[o.rotation.x,o.rotation.y,o.rotation.z].map(v=>n(v*180/Math.PI)); if(r.some(v=>v)) d.rot=r; else delete d.rot;
  persist(); rebuild();
}
async function change(fn){ snapshot(); fn(); persist(); await rebuild(); return west.errors(); }
function setPlaying(on){
  $('#app').classList.toggle('play',on); $('#play').textContent=on?'■ Stop':'▶ Play'; $('#play').blur();
  orbit.enabled=!on; gizmo.enabled=!on;
  if(on){ gizmo.detach(); game.input.release(); game.play(); } else { game.playing=false; rebuild(false); }
}

async function open(n,fresh){
  name=n; selected=null; history=[];
  const res=await fetch(`games/${n}.json`,{cache:'no-cache'}); if(!res.ok) throw new Error('No game called '+n);
  doc=await res.json();
  if(!fresh&&!playOnly) try{ const d=localStorage.getItem(draftKey()); if(d) doc=JSON.parse(d); }catch{ /* ignore a broken draft */ }
  script=doc.script?(await import(`../games/${doc.script}?t=${Date.now()}`)).default:null;
  await rebuild(false);
}

let tool='';
for(const t in ROAD_TYPES) $('#tool').add(new Option('Draw road: '+t,'road:'+t));
for(const s in BUILDING_STYLES) $('#tool').add(new Option('Draw building: '+s,'box:'+s));
$('#tool').onchange=e=>{ tool=e.target.value; orbit.mouseButtons.LEFT=tool?null:THREE.MOUSE.ROTATE; if(tool) select(null); $('#label').textContent=tool.startsWith('road')?'Click points, double-click or Enter to finish':tool?'Drag a rectangle on the ground':'Whole game (JSON)'; };
drawingTools(game,orbit,{ mode:()=>tool.split(':')[0], done:({road,box})=>{ const kind=tool.split(':')[1];
  if(road) change(()=>addRoad(doc,road,kind));
  else { const h=Number(prompt('Height in metres',kind==='tower'?'64':kind==='house'?'6':'16')); if(h>0){ box.size[1]=h; change(()=>addBox(doc,{...box,style:kind})); } } } });

const buildingGen=()=>{ let g=(doc.generators??=[]).find(x=>x.type==='buildings'); if(!g) doc.generators.push(g={type:'buildings',boxes:[]}); return g; };
function saveGraph(n,graph,box,size){ change(()=>{ const g=buildingGen(); (g.graphs??={})[n]=graph; if(box==='new'){ const t=orbit.target; (g.boxes??=[]).push({ pos:[Math.round(t.x),Math.round(t.z)], size, graph:n }); } else if(box!==null) g.boxes[box].graph=n; }); }

// ---- AI-facing API: every call returns plain data ----
const west=window.west={
  game,
  describe:()=>({shapes:SHAPES,behaviors:BEHAVIORS,generators:GENERATORS,entityKeys:ENTITY_KEYS,builtinPrefabs:Object.keys(BUILTIN)}),
  get:()=>structuredClone(doc),
  set:next=>{ const bad=validate(next,{roads:false}); return bad.length?Promise.resolve(bad):change(()=>{doc=next;}); },
  add:entity=>change(()=>entities().push(entity)),
  update:(n,patch)=>change(()=>{ const e=entities().find(x=>x.name===n); if(!e) throw new Error(`no entity "${n}"`); Object.assign(e,patch); }),
  remove:n=>change(()=>{ doc.entities=entities().filter(x=>x.name!==n); selected=null; }),
  generate:g=>change(()=>(doc.generators??=[]).push(g)),
  road:(points,type='street')=>change(()=>addRoad(doc,points,type)),
  building:box=>change(()=>addBox(doc,box)),
  errors:()=>[...game.errors],
  // building node graphs
  nodeTypes:()=>structuredClone(NODES),
  graphs:()=>structuredClone({ ...PRESETS, ...doc.generators?.find(g=>g.type==='buildings')?.graphs }),
  setGraph:(n,graph)=>{ const bad=validateGraph(graph,n); if(bad.length) return Promise.resolve(bad); return change(()=>{ const g=buildingGen(); (g.graphs??={})[n]=graph; }); },
  // try a graph without touching the game: piece count, triangle count and problems
  testGraph:(graph,size=[16,16,12],params)=>{ const bad=validateGraph(graph); if(bad.length) return { problems:bad }; const r=evaluate(graph,size,{ params }); return { pieces:r.pieces.length, triangles:r.pieces.reduce((s,q)=>s+q.geo.attributes.position.count/3,0), problems:r.problems }; },
  nodeEditor:()=>openNodeEditor({ graphs:doc.generators?.find(g=>g.type==='buildings')?.graphs, boxes:doc.generators?.find(g=>g.type==='buildings')?.boxes, onSave:saveGraph }),
  play:()=>setPlaying(true), stop:()=>setPlaying(false),
  screenshot:()=>game.renderer.domElement.toDataURL('image/png'),
  open,
};

LIST.forEach(n=>$('#games').add(new Option(n,n,false,n===name)));
if(!LIST.includes(name)) $('#games').add(new Option(name,name,true,true));
$('#games').onchange=e=>open(e.target.value);
for(const s of SHAPES) $('#add').add(new Option(s,'shape:'+s));
for(const p of Object.keys(BUILTIN)) $('#add').add(new Option(p,'use:'+p));
$('#add').onchange=e=>{ const [k,v]=e.target.value.split(':'); e.target.value=''; const t=orbit.target, d={name:v+'-'+(entities().length+1),[k]:v,pos:[Math.round(t.x),Math.round(Math.max(game.heightAt(t.x,t.z),0)+(k==='shape'?1:0)),Math.round(t.z)]}; selected=entities().length; change(()=>entities().push(d)); };
$('#nodes').onclick=()=>window.west.nodeEditor();
$('#play').onclick=()=>setPlaying(!game.playing);
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{ gizmo.setMode(b.dataset.mode); document.querySelectorAll('[data-mode]').forEach(x=>x.classList.toggle('on',x===b)); });
$('#dup').onclick=()=>{ if(selected===null) return; const d=structuredClone(doc.entities[selected]); d.name=(d.name||'entity')+'-copy'; d.pos=(d.pos||[0,0,0]).map((v,i)=>i===0?v+2:v); selected=entities().length; change(()=>entities().push(d)); };
$('#del').onclick=()=>{ if(selected===null) return; const i=selected; selected=null; change(()=>doc.entities.splice(i,1)); };
const travel=(from,to)=>{ const s=from.pop(); if(!s) return; to.push(JSON.stringify(doc)); doc=JSON.parse(s); persist(); rebuild(); };
$('#undo').onclick=()=>travel(history,future); $('#redo').onclick=()=>travel(future,history);
$('#snap').onclick=()=>{ snap=snap?0:1; gizmo.setTranslationSnap(snap?1:null); gizmo.setRotationSnap(snap?Math.PI/12:null); $('#snap').classList.toggle('on',!!snap); };
$('#revert').onclick=()=>{ if(confirm('Discard your browser draft and reload the file?')){ try{ localStorage.removeItem(draftKey()); }catch{} open(name,true); } };
$('#playtest').onclick=()=>window.open(`?game=${encodeURIComponent(name)}&play`,'_blank');
addEventListener('keydown',e=>{ if(game.playing||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return; const c=e.ctrlKey||e.metaKey, k=e.code;
  if(c&&k==='KeyZ'){ e.preventDefault(); travel(...(e.shiftKey?[future,history]:[history,future])); } else if(c&&k==='KeyY'){ e.preventDefault(); travel(future,history); }
  else if(c&&k==='KeyD'){ e.preventDefault(); $('#dup').click(); } else if(c&&k==='KeyC'&&selected!==null) clip=structuredClone(doc.entities[selected]);
  else if(c&&k==='KeyV'&&clip){ const d=structuredClone(clip); d.name=(d.name||'entity')+'-copy'; const t=orbit.target; d.pos=[Math.round(t.x),d.pos?.[1]??1,Math.round(t.z)]; selected=entities().length; change(()=>entities().push(d)); }
  else if(k==='Delete'||k==='Backspace') $('#del').click(); else if(k==='KeyF'&&selected!==null&&gizmo.object) orbit.target.copy(gizmo.object.position); });
$('#save').onclick=()=>{ const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([JSON.stringify(doc,null,1)],{type:'application/json'})); a.download=name+'.json'; a.click(); URL.revokeObjectURL(a.href); };
$('#open').onclick=()=>$('#file').click();
$('#file').onchange=async e=>{ try{ await west.set(JSON.parse(await e.target.files[0].text())).then(bad=>bad.length&&alert(bad.join('\n'))); }catch(err){ alert(err.message); } e.target.value=''; };
const apply=()=>{ let v; try{ v=JSON.parse($('#json').value); }catch(err){ return alert('Not valid JSON: '+err.message); }
  const next=structuredClone(doc); if(selected===null) Object.assign(next,v); else next.entities[selected]=v;
  const bad=validate(next,{roads:false}); if(bad.length) return alert(bad.join('\n')); change(()=>{doc=selected===null?v:next;}); };
$('#apply').onclick=apply;
$('#json').onkeydown=e=>{ if(e.ctrlKey&&e.key==='Enter') apply(); };

open(name).then(()=>{ if(playOnly){ $('#bar').style.display='none'; $('#app').style.gridTemplateRows='0 1fr'; setPlaying(true); } window.westReady=true; }).catch(e=>game.log(e.message));
