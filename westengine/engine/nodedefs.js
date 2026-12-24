// Building node graphs: node types, the expression language, ready-made graphs and validation.
// Pure JavaScript (no three.js) so tools/check.mjs and the docs generator can use it.

// ---- expressions: numbers may be written as text, e.g. "H-1", "floor%2==0 ? 0.4 : 0", "rand(2,5)" ----
const FN={ floor:Math.floor, ceil:Math.ceil, round:Math.round, abs:Math.abs, sin:Math.sin, cos:Math.cos, sqrt:Math.sqrt, min:Math.min, max:Math.max };
const BIN=[['||'],['&&'],['==','!='],['<=','>=','<','>'],['+','-'],['*','/','%'],['^']];
const cache=new Map();
export function compile(src){
  if(cache.has(src)) return cache.get(src);
  const tok=String(src).match(/\d*\.?\d+|[A-Za-z_]\w*|==|!=|<=|>=|&&|\|\||\S/g)||[]; let i=0;
  const eat=t=>{ if(tok[i]!==t) throw new Error(`expected "${t}" in "${src}"`); i++; };
  const ternary=()=>{ const c=binary(0); if(tok[i]!=='?') return c; i++; const a=ternary(); eat(':'); const b=ternary(); return v=>c(v)?a(v):b(v); };
  const binary=level=>{ if(level>=BIN.length) return unary(); let a=binary(level+1);
    while(BIN[level].includes(tok[i])){ const op=tok[i++], l=a, r=binary(level+1);
      a={ '||':v=>+(l(v)||r(v)), '&&':v=>+(l(v)&&r(v)), '==':v=>+(l(v)===r(v)), '!=':v=>+(l(v)!==r(v)), '<=':v=>+(l(v)<=r(v)), '>=':v=>+(l(v)>=r(v)), '<':v=>+(l(v)<r(v)), '>':v=>+(l(v)>r(v)),
          '+':v=>l(v)+r(v), '-':v=>l(v)-r(v), '*':v=>l(v)*r(v), '/':v=>l(v)/r(v), '%':v=>l(v)%r(v), '^':v=>l(v)**r(v) }[op]; }
    return a; };
  const unary=()=>{ if(tok[i]==='-'){ i++; const a=unary(); return v=>-a(v); } if(tok[i]==='!'){ i++; const a=unary(); return v=>+!a(v); } return atom(); };
  const atom=()=>{ const t=tok[i++];
    if(t===undefined) throw new Error(`unfinished expression "${src}"`);
    if(t==='('){ const a=ternary(); eat(')'); return a; }
    if(/^[\d.]/.test(t)){ const n=Number(t); return ()=>n; }
    if(/^[A-Za-z_]/.test(t)){
      if(tok[i]==='('){ i++; const args=[]; while(tok[i]!==')'){ args.push(ternary()); if(tok[i]===',') i++; else break; } eat(')');
        if(t==='rand') return v=>{ const a=args[0]?args[0](v):0, b=args[1]?args[1](v):1; return a+v.random()*(b-a); };
        if(!Object.hasOwn(FN,t)) throw new Error(`unknown function "${t}"`);
        return v=>FN[t](...args.map(x=>x(v))); }
      if(t==='PI') return ()=>Math.PI;
      return v=>{ if(!Object.hasOwn(v,t)) throw new Error(`unknown name "${t}" in "${src}"`); return v[t]; }; }
    throw new Error(`unexpected "${t}" in "${src}"`); };
  const out=ternary(); if(i<tok.length) throw new Error(`unexpected "${tok[i]}" in "${src}"`);
  cache.set(src,out); return out;
}

// ---- node types. in: sockets that take another node's id. params: name -> default ----
const AT={ at:[0,0,0] };
export const NODES={
  input:     { group:'shape', help:'the rough box you drew (W x H x D)', in:[], params:{} },
  box:       { group:'shape', help:'a block, sitting on y', in:[], params:{ size:['W','H','D'], ...AT } },
  cylinder:  { group:'shape', help:'round or many-sided tower (sides 3 = wedge, 6 = hex)', in:[], params:{ radius:'min(W,D)/2', height:'H', sides:24, turn:0, ...AT } },
  sphere:    { group:'shape', help:'ball or blob', in:[], params:{ radius:1, stretch:1, ...AT } },
  floors:    { group:'shape', help:'repeat a footprint upwards; shrink, twist, shift per storey (vars i, n)', in:['in'], params:{ count:'round(H/FH)', height:'FH', shrink:0, twist:0, shift:[0,0] } },
  onTop:     { group:'shape', help:'a new block on the highest volumes, set back by inset metres', in:['in'], params:{ height:'FH', inset:1 } },
  inset:     { group:'shape', help:'shrink (or grow, if negative) footprints', in:['in'], params:{ amount:1 } },
  transform: { group:'edit', help:'move, rotate (degrees) and scale', in:['in'], params:{ move:[0,0,0], rotate:[0,0,0], scale:[1,1,1] } },
  array:     { group:'edit', help:'copies, each offset and turned more than the last (vars i, n)', in:['in'], params:{ count:3, offset:[4,0,0], turn:0 } },
  mirror:    { group:'edit', help:'add a mirrored copy across x or z', in:['in'], params:{ axis:'x' } },
  join:      { group:'edit', help:'combine several branches', in:['in*'], params:{} },
  switch:    { group:'edit', help:'pick a or b by a condition', in:['a','b'], params:{ when:'H>20' } },
  material:  { group:'look', help:'recolour and re-texture a branch', in:['in'], params:{ color:'#d9d4cc', texture:'', roughness:0.85, metalness:0, glow:'', collide:true } },
  facade:    { group:'detail', help:'place a module in every bay of every storey of the walls (module vars BW, BH, floor, bay, side)', in:['in','module','door'], params:{ bay:3.2, storey:'FH', sides:'all', when:'1' } },
  roof:      { group:'detail', help:'flat (parapet), gable, hip, pyramid, shed or dome on the highest volumes', in:['in'], params:{ style:'flat', height:2, overhang:0.3, color:'#7b5146' } },
  scatter:   { group:'detail', help:'random copies of a module on the roofs', in:['in','module'], params:{ count:4, margin:1, seed:1 } },
  edges:     { group:'detail', help:'copies of a module along the roof edges (railings, fins, lights)', in:['in','module'], params:{ spacing:2 } },
};
export const SIDES=['all','front','back','left','right'], ROOFS=['flat','gable','hip','pyramid','shed','dome'];

// front is +z. A module is built as if on a wall: x across the bay, y up from the storey floor, z out of the wall.
const win=(frame,glass)=>({
  pane:{ type:'box', size:['BW*0.56','BH*0.55',0.06], at:[0,'BH*0.28',0.03] }, paneC:{ type:'material', in:'pane', color:glass, roughness:0.1, metalness:0.7, glow:'night', collide:false },
  sill:{ type:'box', size:['BW*0.66',0.12,0.22], at:[0,'BH*0.22',0.11] }, head:{ type:'box', size:['BW*0.66',0.1,0.14], at:[0,'BH*0.83',0.07] },
  trim:{ type:'join', in:['sill','head'] }, trimC:{ type:'material', in:'trim', color:frame, collide:false },
  window:{ type:'join', in:['paneC','trimC'] },
  dp:{ type:'box', size:[1.3,2.3,0.08], at:[0,0,0.04] }, dpC:{ type:'material', in:'dp', color:'#4a3426', collide:false },
  dc:{ type:'box', size:[2,0.12,0.9], at:[0,2.45,0.45] }, dcC:{ type:'material', in:'dc', color:frame, collide:false },
  doorway:{ type:'join', in:['dpC','dcC'] },
});
export const PRESETS={
  apartments:{ params:{ tint:0 }, out:'all', nodes:{ ...win('#f3efe6','#5f88a8'),
    body:{ type:'input' }, skin:{ type:'material', in:'body', color:'#d8a98a' }, windows:{ type:'facade', in:'body', module:'window', door:'doorway' },
    roof:{ type:'roof', in:'body', style:'flat', height:0.8 }, units:{ type:'box', size:[1.6,0.9,1.2] }, unitsC:{ type:'material', in:'units', color:'#9aa0a6' }, plant:{ type:'scatter', in:'body', module:'unitsC', count:4 },
    all:{ type:'join', in:['skin','windows','roof','plant'] } } },
  deco:{ params:{}, out:'all', nodes:{ ...win('#ff9db0','#7fc4d6'),
    base:{ type:'input' }, low:{ type:'floors', in:'base', count:'max(2,round(H/FH*0.75))' }, mid:{ type:'onTop', in:'low', height:'FH', inset:1.5 }, top:{ type:'onTop', in:'mid', height:'FH', inset:1.5 },
    bodies:{ type:'join', in:['low','mid','top'] }, skin:{ type:'material', in:'bodies', color:'#f6ead2' }, windows:{ type:'facade', in:'low', module:'window', door:'doorway' },
    fin:{ type:'box', size:[0.6,'H+2',0.6], at:[0,0,'D/2+0.3'] }, finC:{ type:'material', in:'fin', color:'#4fc4b8' },
    cap:{ type:'roof', in:'top', style:'pyramid', height:2.5, color:'#e8758f' }, all:{ type:'join', in:['skin','windows','finC','cap'] } } },
  twist:{ params:{ turn:4 }, out:'all', nodes:{
    base:{ type:'input' }, stack:{ type:'floors', in:'base', twist:'turn', shrink:'min(W,D)*0.004' }, glass:{ type:'material', in:'stack', color:'#7fb2d8', roughness:0.12, metalness:0.75 },
    slab:{ type:'box', size:['BW+0.04',0.22,0.5], at:[0,0,0.2] }, slabC:{ type:'material', in:'slab', color:'#eef2f5', collide:false }, bands:{ type:'facade', in:'stack', module:'slabC', bay:4 },
    mast:{ type:'cylinder', radius:0.3, height:8, at:[0,'H',0] }, mastC:{ type:'material', in:'mast', color:'#c9ced3', metalness:0.8 },
    all:{ type:'join', in:['glass','bands','mastC'] } } },
  townhouse:{ params:{}, out:'all', nodes:{ ...win('#ffffff','#54718c'),
    body:{ type:'input' }, skin:{ type:'material', in:'body', color:'#c46a4a', texture:'brick' }, windows:{ type:'facade', in:'body', module:'window', door:'doorway', bay:2.6 },
    roof:{ type:'roof', in:'body', style:'gable', height:'min(W,D)*0.3', color:'#5b4038' }, chimney:{ type:'box', size:[0.8,2.4,0.8], at:['W*0.3','H',0] }, chimneyC:{ type:'material', in:'chimney', color:'#8d4a37' },
    all:{ type:'join', in:['skin','windows','roof','chimneyC'] } } },
  dome:{ params:{}, out:'all', nodes:{
    drum:{ type:'cylinder', sides:20 }, skin:{ type:'material', in:'drum', color:'#e9e3d3' },
    col:{ type:'cylinder', radius:0.35, height:'BH', sides:10, at:[0,0,0.6] }, colC:{ type:'material', in:'col', color:'#fbf7ec' }, colonnade:{ type:'facade', in:'drum', module:'colC', storey:'H', bay:2 },
    cap:{ type:'roof', in:'drum', style:'dome', height:'min(W,D)*0.35', color:'#6fa99a' }, all:{ type:'join', in:['skin','colonnade','cap'] } } },
};

export const socketsOf=n=>(NODES[n.type]?.in||[]).map(s=>s.replace('*',''));
export const linksOf=n=>socketsOf(n).flatMap(s=>[].concat(n[s]??[])).filter(x=>typeof x==='string');

// -> list of readable problems, empty when the graph is good
export function validateGraph(graph,name='graph'){
  const out=[], nodes=graph?.nodes;
  if(!nodes||typeof nodes!=='object') return [`${name}: needs "nodes" and "out"`];
  if(!nodes[graph.out]) out.push(`${name}.out: no node called "${graph.out}"`);
  for(const [id,n] of Object.entries(nodes)){
    const at=`${name}.nodes.${id}`, def=NODES[n.type];
    if(!def){ out.push(`${at}: unknown type "${n.type}". Valid: ${Object.keys(NODES).join(', ')}`); continue; }
    const sockets=socketsOf(n);
    for(const k in n) if(k!=='type'&&k!=='ui'&&!sockets.includes(k)&&!(k in def.params)) out.push(`${at}.${k}: not an option of ${n.type}. Valid: ${[...sockets,...Object.keys(def.params)].join(', ')}`);
    for(const to of linksOf(n)) if(!nodes[to]) out.push(`${at}: links to missing node "${to}"`);
    if(sockets.includes('in')&&!n.in?.length) out.push(`${at}: "in" is not connected`);
    for(const s of ['module']) if(sockets.includes(s)&&!n[s]) out.push(`${at}: "${s}" is not connected`);
    for(const [k,d] of Object.entries(def.params)){ const v=n[k]; if(v===undefined) continue;
      if(k==='sides'&&n.type==='facade'){ if(!SIDES.includes(v)) out.push(`${at}.sides: use ${SIDES.join(', ')}`); continue; }
      if(k==='style'){ if(!ROOFS.includes(v)) out.push(`${at}.style: use ${ROOFS.join(', ')}`); continue; }
      if(['color','texture','glow','axis'].includes(k)||typeof d==='boolean') continue;
      if(Array.isArray(d)&&!(Array.isArray(v)&&v.length===d.length)){ out.push(`${at}.${k}: needs ${d.length} values`); continue; }
      for(const x of [].concat(v)) if(typeof x==='string') try{ compile(x); }catch(e){ out.push(`${at}.${k}: ${e.message}`); } else if(!Number.isFinite(x)) out.push(`${at}.${k}: must be a number or an expression`); }
  }
  const state={}; const visit=id=>{ if(state[id]===2||!nodes[id]) return false; if(state[id]===1) return true; state[id]=1; const loop=linksOf(nodes[id]).some(visit); state[id]=2; return loop; };
  if(Object.keys(nodes).some(visit)) out.push(`${name}: the links go in a circle`);
  return out;
}
