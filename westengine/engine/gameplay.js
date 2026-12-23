// Quests and inventory, driven by plain data in the game file.
import { THREE } from '../vendor/vendor.js';

export function setupGameplay(g){
  g.inventory={};
  const info=key=>({ name:key, color:'#ddd', ...g.doc.items?.[key] });
  g.give=(item,n=1)=>{ g.inventory[item]=(g.inventory[item]||0)+n; if(g.inventory[item]<=0) delete g.inventory[item]; else if(n>0) g.message(`+${n} ${info(item).name}`,2); g.emit('item',{item,count:g.inventory[item]||0}); };
  g.has=(item,n=1)=>(g.inventory[item]||0)>=n;

  let bag=null;
  const toggleBag=()=>{ if(bag){ bag.remove(); bag=null; return; } bag=g.hud.node('ui center',''); const list=Object.entries(g.inventory); bag.textContent=list.length?'Bag\n'+list.map(([k,n])=>`${info(k).name} × ${n}`).join('\n'):'Your bag is empty'; };

  const quests=(g.doc.quests||[]).map(q=>({ ...q, step:0, done:false, base:0 }));
  g.quests=quests; g.questTarget=null;
  const tracker=quests.length?g.hud.node('ui top-right',''):null;
  const beam=new THREE.Mesh(new THREE.CylinderGeometry(0.8,0.8,30,12,1,true),new THREE.MeshBasicMaterial({color:'#ffd34d',transparent:true,opacity:0.3,side:THREE.DoubleSide,depthWrite:false}));
  beam.visible=false; g.scene.add(beam);
  const active=()=>quests.find(q=>!q.done);
  const advance=q=>{ q.step++; q.base=null; if(q.step>=q.steps.length){ q.done=true; g.sound('win'); g.message(`Quest complete: ${q.title}`,4); for(const [k,n] of Object.entries(q.reward||{})) g.doc.items?.[k]?g.give(k,n):g.add(k,n); g.emit('quest:done',q); } else g.sound('click'); };
  const step=()=>active()?.steps[active().step];
  g.on('npc:talk',({npc})=>{ const s=step(); if(s?.do==='talk'&&(!s.role||s.role===npc.role.name)) advance(active()); });
  for(const q of quests) for(const s of q.steps) if(s.do==='event') g.on(s.event,()=>{ if(step()===s) advance(active()); });
  g.on('update',()=>{
    if(g.input.hit('KeyI')) toggleBag();
    const q=active(), s=step(); g.questTarget=null; beam.visible=false;
    if(!q){ if(tracker) tracker.hidden=true; return; }
    let progress='';
    if(s.do==='reach'){ const [x,z]=[s.pos[0],s.pos[s.pos.length-1]]; g.questTarget=new THREE.Vector3(x,g.heightAt(x,z),z); beam.position.copy(g.questTarget).y+=15; beam.visible=true;
      const p=g.player?.obj.position; if(p&&Math.hypot(p.x-x,p.z-z)<(s.radius??4)) advance(q); }
    else if(s.do==='collect'){ const key=s.item||s.counter||'score', now=s.item?(g.inventory[key]||0):(g.vars[key]||0); progress=` (${Math.min(now,s.count??1)}/${s.count??1})`; if(now>=(s.count??1)) advance(q); }
    if(tracker&&!q.done) tracker.textContent=`${q.title}\n${q.steps[q.step]?.text||''}${progress}`;
  });
}
