import { PRESETS, validateGraph } from './nodedefs.js';
// Single source of truth for the game file format. Used by the browser AND tools/check.mjs.
import { ROAD_DEFAULTS, buildNetwork } from './roadmath.js';
export const BUILDING_STYLES = {
  office:     { color:'#c3c9cf', texture:'concrete', trim:'#7d848c', glass:'#35546e', roofColor:'#6b6f75', roof:'flat', windows:2, windowWidth:0.8, windowHeight:0.62, sill:0.2, frames:true, bands:true, shopfront:true, door:'#2b2f36', doorEvery:5, clutter:0.12, lit:0, roughness:0.8 },
  tower:      { color:'#8fa6b8', texture:'metal', trim:'#d5dbe0', glass:'#2a5578', windows:1, windowWidth:0.94, windowHeight:0.86, sill:0.06, frames:false, bands:true, roughness:0.3 },
  apartments: { color:'#d8b89a', texture:'concrete', trim:'#efe6da', glass:'#3b5266', windows:2, windowWidth:0.55, windowHeight:0.52, sill:0.3, bands:false, shopfront:false, clutter:0.08 },
  brick:      { color:'#ffffff', texture:'brick', trim:'#e3dccd', glass:'#33475a', windows:2, windowWidth:0.5, windowHeight:0.55, sill:0.25 },
  house:      { color:'#eee3cc', texture:'concrete', trim:'#ffffff', glass:'#3f5f7a', roof:'gable', roofColor:'#9a5040', windows:1, windowWidth:0.45, windowHeight:0.42, sill:0.32, bands:false, shopfront:false, clutter:0, door:'#6b4128', doorEvery:4 },
  warehouse:  { color:'#a8aeb0', texture:'metal', trim:'#c2621f', glass:'#4a5a66', roof:'gable', roofColor:'#70767c', windows:1, windowWidth:0.4, windowHeight:0.2, sill:0.7, frames:false, bands:false, shopfront:false, clutter:0, doorEvery:3 },
};
export const BUILTIN_NAMES = ['tree','pine','rock','bush','lamp','house'];
export const SHAPES = ['box','sphere','cylinder','cone','capsule','plane','torus','wedge'];
export const TEXTURES = ['grass','dirt','asphalt','concrete','brick','wood','metal','sand','windows','checker','tiles','rock'];
export const SOUNDS = ['coin','jump','hit','shoot','explode','win','lose','click'];
export const BEHAVIORS = {
  player:     { view:'third|first|top', speed:6, run:1.7, jump:8, distance:7, height:1.6 },
  vehicle:    { speed:28, accel:18, turn:2.2, drive:'true = player starts in control, false = press E nearby' },
  follow:     { target:'entity name', speed:3, range:30, stop:1.5 },
  wander:     { speed:1.5, radius:12 },
  patrol:     { points:'[[x,y,z],...]', speed:3 },
  spin:       { speed:1.5, axis:'y|x|z' },
  bob:        { height:0.3, speed:2 },
  collectible:{ value:1, sound:'coin', counter:'score' },
  trigger:    { event:'name sent to g.on()', radius:2, once:true },
  hazard:     { damage:25, radius:1.5 },
  shooter:    { rate:0.25, speed:45, damage:25 },
  health:     { hp:100 },
  door:       { open:[0,3,0], radius:4, needs:'item key required to open' },
  pickup:     { item:'item key (defaults to entity name)', count:1 },
  lookAt:     { target:'entity name' },
};
export const GENERATORS = {
  world:   { data:'games/florida.data.json', radius:3, start:[0,0], traffic:28, walkers:36 },
  buildings: { boxes:[], styles:{}, graphs:{}, cell:4, floor:3.2, seed:1 },
  npcs:    { count:20, center:[0,0], radius:60, speed:1.5, seed:1, roles:[], places:{}, reactions:[], dialogue:{}, chat:['Lovely day.','Busy today?','Did you hear the news?','See you around.'], names:['Sam','Ava','Noah','Mia','Leo','Zoe','Kai','Ivy','Max','Ruby'] },
  roads:   ROAD_DEFAULTS,
  terrain: { size:400, segments:128, height:25, seed:1, flat:40, water:-3, material:'grass', feature:90 },
  city:    { center:[0,0], radius:150, block:42, road:10, maxHeight:90, density:0.85, seed:1, clear:25 },
  scatter: { prefab:'prefab name or tree|pine|rock|bush|lamp|house', count:100, center:[0,0], radius:100, minDist:4, avoid:0, seed:1, scale:[0.8,1.3] },
  path:    { points:'[[x,z],...]', width:6, material:'asphalt', smooth:true },
  grid:    { prefab:'name', count:[5,1,5], spacing:[4,3,4], origin:[0,0,0] },
};
export const ENTITY_KEYS = ['name','use','shape','model','light','size','pos','rot','scale','material','color','physics','mass','tags','behaviors','children','particles','text','visible','shadow','intensity','range','ground'];
export const SETTINGS = { sky:'#87b7e8', time:13, dayLength:0, fog:[80,600], bloom:0.35, gravity:-22, ambient:0.7, exposure:1, weather:'clear', lamps:false, music:'' };
const TOP = ['items','quests','title','settings','materials','prefabs','entities','generators','ui','script','vars','camera'];

function near(word, list) { // suggest the closest valid name
  const d = (a,b) => { const m = [...Array(b.length+1).keys()]; for (let i=1;i<=a.length;i++){ let p=m[0]; m[0]=i; for(let j=1;j<=b.length;j++){ const t=m[j]; m[j]=Math.min(m[j]+1,m[j-1]+1,p+(a[i-1]===b[j-1]?0:1)); p=t; } } return m[b.length]; };
  const best = list.map(w=>[d(String(word).toLowerCase(),w.toLowerCase()),w]).sort((a,b)=>a[0]-b[0])[0];
  return best && best[0] <= 3 ? ` Did you mean "${best[1]}"?` : ` Valid: ${list.join(', ')}.`;
}

export function validate(doc, { roads = true } = {}) {
  const errors = [], err = (at,msg) => errors.push(`${at}: ${msg}`);
  const obj = v => v && typeof v === 'object' && !Array.isArray(v);
  if (!obj(doc)) return ['root: the game must be a JSON object'];
  const vec = (v,at) => { if (v !== undefined && !(Array.isArray(v) && v.length === 3 && v.every(Number.isFinite))) err(at,'must be [x,y,z] numbers'); };
  for (const k in doc) if (!TOP.includes(k)) err(k,'unknown section.'+near(k,TOP));
  for (const k in doc.settings||{}) if (!(k in SETTINGS)) err('settings.'+k,'unknown setting.'+near(k,Object.keys(SETTINGS)));
  const st=doc.settings||{};
  if(st.weather&&!['clear','rain','snow','storm'].includes(st.weather)) err('settings.weather','use clear, rain, snow or storm');
  if(st.music&&!['calm','tense','bright'].includes(st.music)) err('settings.music','use calm, tense, bright or ""');
  (doc.quests||[]).forEach((q,i)=>{ const at=`quests[${i}]`; if(!q.title||!q.steps?.length) return err(at,'needs a title and steps');
    q.steps.forEach((s,k)=>{ const w=`${at}.steps[${k}]`; if(!['reach','collect','talk','event'].includes(s.do)) err(w+'.do','use reach, collect, talk or event'); if(s.do==='reach'&&!(s.pos?.length>=2)) err(w+'.pos','reach needs pos [x,z]'); if(s.do==='event'&&!s.event) err(w,'needs "event"'); }); });
  const prefabs = doc.prefabs||{}, mats = doc.materials||{};
  for (const [n,m] of Object.entries(mats)) if (m.texture && !TEXTURES.includes(m.texture)) err(`materials.${n}.texture`,`unknown "${m.texture}".`+near(m.texture,TEXTURES));
  const entity = (e,at) => {
    if (!obj(e)) return err(at,'must be an object');
    for (const k in e) if (!ENTITY_KEYS.includes(k)) err(`${at}.${k}`,'unknown key.'+near(k,ENTITY_KEYS));
    if (e.use && !prefabs[e.use] && !BUILTIN_NAMES.includes(e.use)) err(at+'.use',`no prefab "${e.use}".`+near(e.use,[...Object.keys(prefabs),...BUILTIN_NAMES]));
    if (e.shape && !SHAPES.includes(e.shape)) err(at+'.shape',`unknown "${e.shape}".`+near(e.shape,SHAPES));
    if (typeof e.material === 'string' && !mats[e.material] && !TEXTURES.includes(e.material)) err(at+'.material',`no material "${e.material}".`+near(e.material,[...Object.keys(mats),...TEXTURES]));
    if (e.physics && !['static','dynamic','none'].includes(e.physics)) err(at+'.physics','use static, dynamic or none');
    if (e.light && !['point','spot','sun'].includes(e.light)) err(at+'.light','use point, spot or sun');
    ['pos','rot','size'].forEach(k => vec(e[k],`${at}.${k}`));
    (e.behaviors||[]).forEach((b,i) => {
      const t = typeof b === 'string' ? b : b.type, where = `${at}.behaviors[${i}]`;
      if (!BEHAVIORS[t]) return err(where,`unknown behavior "${t}".`+near(t,Object.keys(BEHAVIORS)));
      if (typeof b === 'object') for (const k in b) if (k!=='type' && !(k in BEHAVIORS[t])) err(`${where}.${k}`,`not an option of ${t}.`+near(k,Object.keys(BEHAVIORS[t])));
    });
    (e.children||[]).forEach((c,i)=>entity(c,`${at}.children[${i}]`));
  };
  for (const [n,p] of Object.entries(prefabs)) entity(p,'prefabs.'+n);
  if (doc.entities && !Array.isArray(doc.entities)) err('entities','must be an array'); else (doc.entities||[]).forEach((e,i)=>entity(e,`entities[${i}]${e&&e.name?`(${e.name})`:''}`));
  (doc.generators||[]).forEach((g,i) => {
    const at=`generators[${i}]`; if (!GENERATORS[g.type]) return err(at,`unknown type "${g.type}".`+near(g.type,Object.keys(GENERATORS)));
    for (const k in g) if (k!=='type' && !(k in GENERATORS[g.type])) err(`${at}.${k}`,`not an option of ${g.type}.`+near(k,Object.keys(GENERATORS[g.type])));
    if (g.type==='roads' && roads) try { buildNetwork(g).problems.forEach(p=>err(at,p)); } catch (x) { err(at,'could not build the road network: '+x.message); }
    if (g.type==='buildings') (g.boxes||[]).forEach((b,n)=>{ if(!(b.pos?.length===2 && b.size?.length===3)) err(`${at}.boxes[${n}]`,'needs pos [x,z] and size [w,h,d] with h above 0'); else if(b.size[1]<=0) err(`${at}.boxes[${n}].size`,'height must be above 0'); if(b.graph && !PRESETS[b.graph] && !g.graphs?.[b.graph]) err(`${at}.boxes[${n}].graph`,`no node graph "${b.graph}".`+near(b.graph,[...Object.keys(PRESETS),...Object.keys(g.graphs||{})])); if(b.style && !BUILDING_STYLES[b.style] && !g.styles?.[b.style]) err(`${at}.boxes[${n}].style`,`unknown "${b.style}".`+near(b.style,Object.keys(BUILDING_STYLES))); });
    if (g.type==='buildings') for (const [n,graph] of Object.entries(g.graphs||{})) errors.push(...validateGraph(graph,`${at}.graphs.${n}`));
    if (g.type==='npcs') (g.roles||[]).forEach((role,n)=>{ if(role.work && !g.places?.[role.work]) err(`${at}.roles[${n}].work`,`no place "${role.work}".`); for(const s of role.schedule||[]) if(!['home','work'].includes(s.go) && !g.places?.[s.go]) err(`${at}.roles[${n}].schedule`,`no place "${s.go}".`); });
    if (g.type==='path' && !(Array.isArray(g.points)&&g.points.length>1)) err(at+'.points','need at least two [x,z] points');
  });
  return errors;
}
