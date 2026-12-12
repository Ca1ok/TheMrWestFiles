/* REALWORLD · regions — names for the BETA map (Westnida, western theme). Pure. Counties are the big areas (nearest centre wins); "places" are towns, parks and districts inside a radius.
 * label(x, z) → "Boomtown · Prospect County" (HUD banner), at(x, z) → { county, place }. Data comes from westnida-data.js (tools/make-westnida.py). */
(function(root, factory){ if(typeof module === 'object' && module.exports) module.exports = factory(root); else (root.RealWorld = root.RealWorld || {}).Regions = factory(root); })(typeof self !== 'undefined' ? self : this, function(root){
  const G = typeof self !== 'undefined' ? self : globalThis, LD = G.RWWestnida || (() => { try{ return require('./westnida-data.js'); }catch(e){ return null; } })(), R = LD ? LD.regions : [], C = R.filter(r => r.k === 'county'), P = R.filter(r => r.k === 'place' && r.n !== 'Boomtown');   // Boomtown is the downtown plateau itself (the city engine's fixed centre), so it is placed there, not where the picture's Vice City is
  function at(x, z){
    const inTown = Math.abs(x - 450) < 1500 && Math.abs(z) < 560;
    let county = null, cd = 1e12; for(const c of C){ const d = Math.hypot(x - c.x, z - c.z); if(d < cd){ cd = d; county = c; } }
    let place = null, pd = 1e12; for(const p of P){ const d = Math.hypot(x - p.x, z - p.z); if(d < p.r && d / p.r < pd){ pd = d / p.r; place = p; } }
    return { county: county ? county.n : '', place: inTown ? 'Boomtown' : (place ? place.n : '') };
  }
  const label = (x, z) => { const a = at(x, z); return a.place ? a.place + ' · ' + a.county : (a.county || 'Westnida'); };
  return { on: !!LD, at, label, list: () => R.slice() };
});
