// node tests/weather.test.js — the realworld weather is a pure function of the world clock: same sky for everybody, smooth, wet roads lag the rain, grip is bounded, lightning only in storms.
const assert = require('assert'), W = require('../os/realworld/weather.js'), Env = (() => { global.self = global; require('../os/realworld/env.js'); return global.RealWorld.Env; })();
const T0 = 1790000000000, SEG = W.SEG; let n = 0; const ok = m => { n++; console.log('  ✓ ' + m); };

// 1. deterministic: the same instant gives the same weather, whoever asks
assert.deepStrictEqual(W.at(T0 + 12345), W.at(T0 + 12345)); ok('same time → same weather (nothing stored, nothing networked)');

// 2. the mix over a long stretch: every condition occurs, clear is the commonest, storms are the rarest of the wet ones
const c = W.census(T0, 24 * 30); const tot = c.reduce((a, b) => a + b, 0), share = c.map(v => v / tot);
assert.ok(c.every(v => v > 0), 'every kind occurs: ' + c); assert.ok(share[0] > share[1] && share[0] > share[2] && share[2] > share[3], 'clear > cloudy, rain > storm: ' + share.map(v => v.toFixed(2)));
assert.ok(share[2] + share[3] > 0.15 && share[2] + share[3] < 0.4, 'rain + storm is a fair share of the time: ' + (share[2] + share[3]).toFixed(2)); ok('30 days: ' + W.NAMES.map((nm, i) => nm + ' ' + Math.round(share[i] * 100) + '%').join(' · '));

// 3. no storm straight after clear sky (it builds through cloud / rain)
for(let i = 0; i < 4000; i++){ const k = W.kindOf(i); if(k === 3) assert.ok(W.kindOf(i - 1) !== 0, 'storm after clear at segment ' + i); } ok('a storm never follows clear sky directly');

// 4. continuity: sampled every 5 s over 2 days no level jumps by more than 0.1 (a 90 s smoothstep ramp peaks at ~0.083 per 5 s)
let worst = 0, prev = W.at(T0); for(let t = T0 + 5000; t < T0 + 2 * 86400000; t += 5000){ const w = W.at(t); for(const k of ['rain', 'storm', 'cloud', 'fog', 'wet', 'grip']) worst = Math.max(worst, Math.abs(w[k] - prev[k])); prev = w; }
assert.ok(worst < 0.1, 'smooth: worst 5 s step ' + worst.toFixed(4)); ok('levels change smoothly (worst 5 s step ' + worst.toFixed(3) + ')');

// 5. wet road lags the rain: find the end of a rain segment followed by a dry one; the road is still wet then and dry five minutes later
let found = null; for(let i = 1; i < 4000 && !found; i++){ if((W.kindOf(i) === 2 || W.kindOf(i) === 3) && W.kindOf(i + 1) === 0 && W.kindOf(i + 2) === 0) found = i; }
assert.ok(found, 'a rain → clear → clear sequence exists'); const endRain = (found + 1) * SEG + 1000;     // just after the blend finished
const wet0 = W.at(endRain).wet, wet1 = W.at(endRain + 150000).wet, wet2 = W.at(endRain + 330000).wet;
assert.ok(W.at(endRain).rain < 0.01, 'it has stopped raining'); assert.ok(wet0 > 0.4, 'but the road is still wet: ' + wet0.toFixed(2)); assert.ok(wet1 < wet0 && wet1 > 0.1, 'drying: ' + wet1.toFixed(2)); assert.ok(wet2 < 0.02, 'dry again after ~5 min: ' + wet2.toFixed(3)); ok('road stays slick after the rain (' + wet0.toFixed(2) + ' → ' + wet1.toFixed(2) + ' → ' + wet2.toFixed(3) + ')');

// 6. grip: 1 on a dry road, lower when wet, never below 0.6
let gmin = 1, gmax = 0; for(let t = T0; t < T0 + 3 * 86400000; t += 20000){ const g = W.at(t).grip; gmin = Math.min(gmin, g); gmax = Math.max(gmax, g); }
assert.strictEqual(gmax, 1); assert.ok(gmin >= 0.6 && gmin < 0.8, 'wet grip ' + gmin.toFixed(2)); ok('grip 1.00 dry … ' + gmin.toFixed(2) + ' in the worst storm (floor 0.60)');

// 7. lightning only inside storms, with a flash that decays
let flashes = 0, bad = 0; for(let t = T0; t < T0 + 2 * 86400000; t += 100){ const w = W.at(t); if(w.flash > 0.02){ flashes++; if(w.storm < 0.55) bad++; } assert.ok(w.flash >= 0 && w.flash <= 1.0001); }
assert.strictEqual(bad, 0, 'flash outside a storm'); assert.ok(flashes > 20, 'storms do flash: ' + flashes); ok('lightning only in storms (' + flashes + ' flashing samples in 2 days)');
const st = (() => { for(let t = T0; t < T0 + 5 * 86400000; t += 1000){ if(W.at(t).flash > 0.9) return t; } return 0; })(); assert.ok(st, 'a strong flash exists'); assert.ok(W.at(st + 1500).flash < 0.05, 'the flash has died away 1.5 s later'); ok('a strike fades in about a second and a half');

// 8. apply(): the sky is graded, not replaced — clock, sun direction and night amount are untouched; overcast is dimmer and foggier; clear sky comes back as the very same object
const base = Env.state(T0 + 5 * 3600000, null); const dry = (() => { for(let t = T0; t < T0 + 86400000; t += 30000){ const w = W.at(t); if(w.cloud < 0.05 && w.rain < 0.01 && w.fog < 0.01 && !w.flash) return w; } return null; })(); assert.ok(dry, 'a clear moment exists'); assert.strictEqual(W.apply(base, dry), base, 'clear sky leaves the env untouched');
const storm = { rain: 1, storm: 1, cloud: 1, fog: 0.2, wet: 1, grip: 0.6, flash: 0 }, g = W.apply(base, storm);
assert.deepStrictEqual(g.sunDir, base.sunDir); assert.strictEqual(g.phase, base.phase); assert.strictEqual(g.night, base.night); assert.ok(g.sunCol[0] < base.sunCol[0] * 0.5 && g.sunDisc[0] < base.sunDisc[0] * 0.2, 'sun dimmed'); assert.ok(g.fogD > base.fogD, 'fog thicker');
const sat = a => Math.max(...a) - Math.min(...a); assert.ok(sat(g.horizon) <= sat(base.horizon) + 1e-9, 'sky greyer'); assert.ok(base.fogD === Env.state(T0 + 5 * 3600000, null).fogD, 'input not mutated'); ok('apply() greys the sky, dims the sun, thickens the fog, keeps the clock');
const fogW = W.apply(base, { rain: 0, storm: 0, cloud: 0.5, fog: 1, wet: 0.15, grip: 0.97, flash: 0 }); assert.ok(fogW.fogD > base.fogD + 0.002, 'full fog is thick: ' + fogW.fogD); ok('full fog cuts the view to a few hundred metres (fogD ' + fogW.fogD.toFixed(4) + ')');
const lit = W.apply(base, Object.assign({}, storm, { flash: 1 })); assert.ok(lit.zenith[2] > g.zenith[2], 'lightning lifts the sky'); ok('lightning lifts the sky');

// 9. rainFx: none while dry, heavier in a storm
assert.strictEqual(W.rainFx({ rain: 0 }, 0), null); const lo = W.rainFx({ rain: 0.62, storm: 0 }, 0), hi = W.rainFx({ rain: 1, storm: 1 }, 0), nt = W.rainFx({ rain: 1, storm: 1 }, 1);
assert.ok(hi.n > lo.n && hi.alpha > lo.alpha && hi.wind > lo.wind && nt.alpha < hi.alpha); ok('rain streaks scale with the rain and dim at night');
console.log('\nweather.test.js: ' + n + ' checks passed');
