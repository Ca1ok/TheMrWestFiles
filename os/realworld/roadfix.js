/* REALWORLD · roadfix — MANUAL ROAD FIXES for the beta map (Westnida). Loaded before roads.js (worker / boot / WestMap / Node require it).
 * Each entry is POSITION-BASED (world metres, x east / z south), so it survives any regeneration of the road data. roads.js applies them while it builds the network:
 *   { op: 'remove', at: [x, z], r }          delete the traced roads that lie ENTIRELY within r m of `at` (debris stubs)
 *   { op: 'smooth', at: [x, z], r, iter }    ease the bends of the road samples within r m of `at` (a hairpin that is too tight for its class)
 *   { op: 'width',  at: [x, z], r, w }       set the measured width (m) of the samples within r m of `at`
 *   { op: 'link',   a: [x, z], b: [x, z] }   extend the road END nearest `a` (within 40 m) straight onto the road nearest `b` (within 45 m); without `b`: the nearest other road within 120 m
 *   { op: 'class',  at: [x, z], r, cls }     after the build: set the class (0 track, 1 street, 2 collector, 3 main / ramp, 4 freeway) of every road whose middle is within r m of `at`
 * Add a `note` to say why. Run `node tools/roadcheck.js` before / after: it lists loose ends, islands, tight bends, steep grades, width jumps ... with coordinates.
 * STATE: the mechanism is implemented and wired; the list is still EMPTY (the generator that turns roadcheck's findings into entries — major dead ends <= 60 m from a road, islands <= 110 m,
 * debris stubs <= 40 m, bends tighter than half their class minimum — is the next step, see AGENTS.md "NEXT STEPS"). */
(function(root, factory){ const d = factory(); root.RWRoadFix = d; if(typeof module === 'object' && module.exports) module.exports = d; })(typeof self !== 'undefined' ? self : globalThis, function(){
  return { ops: [
    /* examples (commented out):
    { op: 'link', a: [3112, -2440], b: [3140, -2395], note: 'main road that stopped 45 m short of the ring road' },
    { op: 'remove', at: [6214, 1156], r: 30, note: 'a 48 m debris stub' },
    { op: 'smooth', at: [-880, 6120], r: 40, iter: 25, note: 'freeway hairpin' }, */
  ] };
});
