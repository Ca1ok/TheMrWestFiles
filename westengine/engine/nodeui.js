// Visual node editor for building graphs: cards and wires on the left, live 3D preview on the right.
import { THREE, OrbitControls } from '../vendor/vendor.js';
import { NODES, PRESETS, socketsOf, linksOf, validateGraph } from './nodedefs.js';
import { evaluate, mergePieces, toGeometry } from './nodes.js';
import { material } from './assets.js';

const CSS=`.ne{position:fixed;inset:0;z-index:20;background:#14161c;display:grid;grid-template:"bar bar" auto "graph view" 1fr/1fr minmax(260px,36%)}
.ne .nbar{grid-area:bar;display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:6px 8px;border-bottom:1px solid #2a2e39}
.ne .graph{grid-area:graph;overflow:auto;position:relative}.ne .canvas{position:relative;width:2400px;height:1600px}
.ne svg{position:absolute;inset:0;pointer-events:none}.ne path{stroke:#e8a317;stroke-width:2;fill:none}
.ne .card{position:absolute;width:190px;background:#1c202b;border:1px solid #353b4a;border-radius:8px;font-size:12px}
.ne .card.out{border-color:#5fd38a}.ne .head{display:flex;justify-content:space-between;gap:4px;padding:4px 8px;cursor:move;background:#262b39;border-radius:7px 7px 0 0;touch-action:none}
.ne .head span{cursor:pointer}.ne .line{display:flex;align-items:center;gap:6px;padding:2px 8px}.ne .line label{width:58px;opacity:.7;overflow:hidden}
.ne .line input{flex:1;min-width:0;padding:1px 5px}.ne .dot{width:13px;height:13px;border-radius:50%;background:#555d70;cursor:pointer;flex:none;border:0;padding:0}
.ne .dot.pick{background:#5fd38a}.ne .in{margin-left:-15px}.ne .outdot{position:absolute;right:-7px;top:6px}
.ne .view{grid-area:view;position:relative;border-left:1px solid #2a2e39;min-height:0}.ne .view canvas{position:absolute}
.ne .msg2{position:absolute;left:8px;bottom:8px;right:8px;font:12px ui-monospace,monospace;background:#000a;padding:6px 8px;border-radius:6px;white-space:pre-wrap;transform:none;top:auto}
@media(max-width:760px){.ne{grid-template:"bar" auto "view" 38% "graph" 1fr/1fr}}`;

const el=(tag,props={},...kids)=>{ const e=Object.assign(document.createElement(tag),props); e.append(...kids); return e; };
const parse=text=>{ const t=text.trim(); if(t===''||t===undefined) return undefined; if(t==='true'||t==='false') return t==='true'; return Number.isFinite(Number(t))?Number(t):t; };

// open({ graphs, boxes, onSave(name,graph,boxIndex) })
export function openNodeEditor({ graphs={}, boxes=[], onSave }){
  if(!document.getElementById('ne-css')) document.head.append(el('style',{ id:'ne-css', textContent:CSS }));
  const all={ ...PRESETS, ...graphs };
  let name=Object.keys(graphs)[0]||'apartments', graph, pending=null;
  const root=el('div',{ className:'ne' }), bar=el('div',{ className:'nbar' }), wrap=el('div',{ className:'graph' }), canvas=el('div',{ className:'canvas' }), view=el('div',{ className:'view' }), msg=el('div',{ className:'msg2' });
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'); svg.setAttribute('width',2400); svg.setAttribute('height',1600);
  canvas.append(svg); wrap.append(canvas); view.append(msg); root.append(bar,wrap,view); document.body.append(root);

  const pick=el('select'), add=el('select'), title=el('input',{ size:12 }), target=el('select'), size=[16,16,12].map(v=>el('input',{ type:'number', value:v, min:1, style:'width:62px' }));
  for(const k in all) pick.add(new Option(k,k,false,k===name));
  add.add(new Option('+ Add node…',''));
  for(const [k,d] of Object.entries(NODES)) add.add(new Option(`${d.group}: ${k}`,k));
  target.add(new Option('Save graph only','')); boxes.forEach((b,i)=>target.add(new Option(`Use on box ${i} (${b.size.join('×')})`,i))); target.add(new Option('Add a new box using it','new'));
  const paramsIn=el('input',{ size:14, placeholder:'params {"turn":6}' });
  const close=()=>{ renderer.setAnimationLoop(null); renderer.dispose(); observer.disconnect(); root.remove(); };
  bar.append(el('b',{ textContent:'Building nodes' }), pick, el('label',{ textContent:'name ' },title), add, el('span',{ textContent:'preview W H D' }), ...size, paramsIn, target,
    el('button',{ textContent:'Save', onclick:()=>{ const bad=validateGraph(graph,title.value); if(bad.length){ msg.textContent=bad.join('\n'); return; } onSave(title.value.trim()||name,structuredClone(graph),target.value===''?null:target.value==='new'?'new':Number(target.value),size.map(i=>Number(i.value))); close(); } }),
    el('button',{ textContent:'Close', onclick:close }));

  const renderer=new THREE.WebGLRenderer({ antialias:true }); view.append(renderer.domElement);
  const scene=new THREE.Scene(); scene.background=new THREE.Color('#8fb8de'); scene.add(new THREE.HemisphereLight('#ffffff','#556050',1.6));
  const sun=new THREE.DirectionalLight('#fff2d8',1.8); sun.position.set(20,40,30); scene.add(sun);
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(400,400).rotateX(-Math.PI/2),new THREE.MeshStandardMaterial({ color:'#6d7868' })); floor.position.y=-0.02; scene.add(floor);
  const camera=new THREE.PerspectiveCamera(45,1,0.5,2000); camera.position.set(28,20,38);
  const orbit=new OrbitControls(camera,renderer.domElement); orbit.target.set(0,8,0);
  const holder=new THREE.Group(); scene.add(holder);
  const observer=new ResizeObserver(()=>{ const w=view.clientWidth||1, h=view.clientHeight||1; renderer.setSize(w,h); camera.aspect=w/h; camera.updateProjectionMatrix(); }); observer.observe(view);
  renderer.setAnimationLoop(()=>{ orbit.update(); renderer.render(scene,camera); });

  function preview(){
    holder.traverse(m=>{ m.geometry?.dispose(); m.material?.dispose(); }); holder.clear();
    const bad=validateGraph(graph,name); if(bad.length){ msg.textContent=bad.join('\n'); return; }
    let params={}; try{ if(paramsIn.value.trim()) params=JSON.parse(paramsIn.value); }catch{ msg.textContent='params is not valid JSON'; return; }
    const { pieces, problems }=evaluate(graph,size.map(i=>Math.max(1,Number(i.value)||1)),{ params });
    let tris=0; for(const m of mergePieces(pieces).values()){ const g=toGeometry(m.v); tris+=m.v.length/9; holder.add(new THREE.Mesh(g,material({ ...m.def, double:true }))); }
    msg.textContent=problems.length?problems.join('\n'):`${pieces.length} pieces, ${Math.round(tris)} triangles. Click an output dot (right) then an input dot (left) to wire.`;
  }

  const dots=new Map(); // "node:socket" or "node:>" -> element
  function wires(){
    svg.textContent=''; const o=canvas.getBoundingClientRect(), at=e=>{ const r=e.getBoundingClientRect(); return [r.x+r.width/2-o.x, r.y+r.height/2-o.y]; };
    for(const [id,n] of Object.entries(graph.nodes)) for(const s of socketsOf(n)) for(const from of [].concat(n[s]??[])){ const a=dots.get(from+':>'), b=dots.get(id+':'+s); if(!a||!b) continue;
      const [x1,y1]=at(a), [x2,y2]=at(b), p=document.createElementNS(svg.namespaceURI,'path'); p.setAttribute('d',`M${x1} ${y1}C${x1+60} ${y1} ${x2-60} ${y2} ${x2} ${y2}`); svg.append(p); }
  }
  // columns by depth from the output, for graphs written without positions
  function layout(){
    const depth={}; const walk=(id,d)=>{ if(!graph.nodes[id]||d>40||depth[id]>=d) return; depth[id]=d; linksOf(graph.nodes[id]).forEach(x=>walk(x,d+1)); }; walk(graph.out,0);
    const max=Math.max(0,...Object.values(depth)), used={};
    for(const [id,n] of Object.entries(graph.nodes)) if(!n.ui){ const c=max-(depth[id]??0), rows=Object.keys(NODES[n.type]?.params||{}).length+socketsOf(n).length; used[c]??=12; n.ui=[12+c*230,used[c]]; used[c]+=rows*24+46; }
  }
  function draw(){
    canvas.querySelectorAll('.card').forEach(c=>c.remove()); dots.clear(); layout();
    for(const [id,n] of Object.entries(graph.nodes)){
      const def=NODES[n.type]; if(!def) continue;
      const card=el('div',{ className:'card'+(graph.out===id?' out':''), title:def.help }); card.style.left=n.ui[0]+'px'; card.style.top=n.ui[1]+'px'; card.dataset.node=id;
      const head=el('div',{ className:'head' }, el('b',{ textContent:`${n.type} · ${id}` }),
        el('span',{ textContent:'★', title:'make this the output', onclick:()=>{ graph.out=id; draw(); } }),
        el('span',{ textContent:'✕', title:'delete', onclick:()=>{ delete graph.nodes[id]; for(const m of Object.values(graph.nodes)) for(const s of socketsOf(m)){ if(Array.isArray(m[s])) m[s]=m[s].filter(x=>x!==id); else if(m[s]===id) delete m[s]; } draw(); } }));
      head.onpointerdown=e=>{ if(e.target.tagName==='SPAN') return; e.preventDefault(); const from=[e.clientX-n.ui[0],e.clientY-n.ui[1]];
        const move=ev=>{ n.ui=[Math.max(0,ev.clientX-from[0]),Math.max(0,ev.clientY-from[1])]; card.style.left=n.ui[0]+'px'; card.style.top=n.ui[1]+'px'; wires(); };
        const up=()=>{ removeEventListener('pointermove',move); removeEventListener('pointerup',up); };
        addEventListener('pointermove',move); addEventListener('pointerup',up); };
      const out=el('button',{ className:'dot outdot'+(pending===id?' pick':''), onclick:()=>{ pending=pending===id?null:id; draw(); } }); out.dataset.out=id; dots.set(id+':>',out);
      card.append(head,out);
      for(const raw of def.in){ const s=raw.replace('*',''), many=raw.endsWith('*');
        const dot=el('button',{ className:'dot in', onclick:()=>{ if(pending&&pending!==id){ n[s]=many?[...new Set([...[].concat(n[s]??[]),pending])]:pending; pending=null; } else delete n[s]; draw(); } }); dot.dataset.in=id+':'+s; dots.set(id+':'+s,dot);
        card.append(el('div',{ className:'line' },dot,el('label',{ textContent:s }))); }
      for(const [k,d] of Object.entries(def.params)){
        const list=Array.isArray(d), v=n[k]??d, line=el('div',{ className:'line' },el('label',{ textContent:k }));
        (list?v:[v]).forEach((x,i)=>{ const input=el('input',{ value:String(x) }); input.dataset.param=k;
          input.onchange=()=>{ let next=parse(input.value); if(list){ const a=[...(n[k]??d)]; a[i]=next??d[i]; n[k]=a; } else if(next===undefined) delete n[k]; else n[k]=next; preview(); };
          line.append(input); });
        card.append(line); }
      canvas.append(card);
    }
    wires(); preview();
  }
  const load=k=>{ name=k; graph=structuredClone(all[k]); title.value=k; pending=null; draw(); };
  pick.onchange=()=>load(pick.value);
  add.onchange=()=>{ const type=add.value; add.value=''; if(!type) return; let i=1; while(graph.nodes[type+i]) i++; graph.nodes[type+i]={ type, ui:[wrap.scrollLeft+20,wrap.scrollTop+20] }; draw(); };
  for(const i of [...size,paramsIn]) i.onchange=preview;
  load(name);
  return { close, get graph(){ return graph; } };
}
