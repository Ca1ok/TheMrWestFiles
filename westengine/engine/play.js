// Entry point for a shipped game: title screen, then play. No editor code.
import { Game } from './core.js';
const game=window.game=new Game(document.getElementById('view'));
const name=new URLSearchParams(location.search).get('game')||document.body.dataset.game;
(async()=>{
  try{
    const res=await fetch(`games/${name}.json`,{cache:'no-cache'}); if(!res.ok) throw new Error(`game "${name}" not found`);
    const doc=await res.json();
    const script=doc.script?(await import(`../games/${doc.script}`)).default:null;
    await game.load(doc,script); document.title=doc.title||name;
    const menu=game.shell.menu; menu.hidden=false; menu.textContent='';
    const panel=document.createElement('div'); panel.className='panel'; const h=document.createElement('h2'); h.textContent=doc.title||name;
    const start=document.createElement('button'); start.textContent='Play'; const cont=document.createElement('button'); cont.textContent='Continue';
    const go=load=>{ menu.hidden=true; game.play(); if(load&&!game.restore()) game.message('No save yet'); };
    start.onclick=()=>go(false); cont.onclick=()=>go(true); panel.append(h,start,cont); menu.append(panel); window.westReady=true;
  }catch(e){ game.log(e.message); }
})();
