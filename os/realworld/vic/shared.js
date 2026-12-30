/* VICTORIA beta map: terrain + land lookups shared by the page and the mesh worker. Game metres: x east, z south, y up. */
(function(G){
  async function gunzip(buf){ return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); }
  async function gz(url){ const r = await fetch(url); if(!r.ok) throw new Error(url + ' ' + r.status); return gunzip(await r.arrayBuffer()); }
  function world(meta, elev, land){
    const [x0, z0] = meta.grid, [E, ew, eh, es] = meta.elev, [M, mw, mh] = meta.land;
    const height = (x, z) => {
      const u = Math.max(0, Math.min(ew - 1.001, (x - x0) / E)), v = Math.max(0, Math.min(eh - 1.001, (z - z0) / E)), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * ew + i;
      return ((elev[k] * (1 - a) + elev[k + 1] * a) * (1 - b) + (elev[k + ew] * (1 - a) + elev[k + ew + 1] * a) * b) * es;
    };
    const isLand = (x, z) => { const i = Math.floor((x - x0) / M), j = Math.floor((z - z0) / M); if(i < 0 || j < 0 || i >= mw || j >= mh) return false; const k = j * mw + i; return !!(land[k >> 3] & (128 >> (k & 7))); };
    return { height, isLand };
  }
  G.VicShared = { gunzip, gz, world };
})(self);
