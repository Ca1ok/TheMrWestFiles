/* REALWORLD · weather — clear / cloudy / rain / storm / fog as a PURE function of the world clock (the same clock the NPC timetable and the day/night sky use).
 * Every player sees the same sky at the same moment and nothing is stored or sent: no Firebase, no Action, no prefs. (Ported in spirit from OpenCity's weather.js + weather_hazards.js, but deterministic.)
 *
 *   Weather.at(nowMs)          → { kind 0..4, name, rain, storm, cloud, fog, wet, grip, flash }   (all 0..1 except grip, which is a multiplier on tyre grip)
 *   Weather.apply(env, w)      → a copy of an Env.state() sky/fog graded for the weather (overcast greys, thicker fog, dimmer sun); returns `env` itself when nothing changes
 *   Weather.rainFx(w, night)   → { alpha, len, speed, wind } for gfx.rain(), or null while it is dry
 *
 * RULES OF THE MODEL
 *  - The day is cut into 6-minute segments; each segment has one condition drawn from a hash of its index (clear 38 % · cloudy 24 % · rain 20 % · storm 8 % · fog 10 %), and a storm never follows clear sky
 *    directly (it builds through rain). The last 90 s of a segment blend into the next one, so nothing ever jumps.
 *  - WETNESS lags the rain: the road stays slick for about five minutes after the last drop (sampled over the past 5 min), so a dry-looking street can still be greasy right after a shower.
 *  - GRIP = 1 − 0.30·wet − 0.10·storm (never below 0.6). drive.js multiplies it into the tyre model through `world.grip`, so it affects cornering AND braking distance for the player, the traffic and the cops alike.
 *  - LIGHTNING: only inside a real storm; deterministic 14 s windows, ≈ 55 % of them hold a strike; `flash` is the screen/sky brightness 0..1 (a short double flicker, ~1.4 s decay).
 * Nothing here touches money. */
(function(root, factory){ if(typeof module === 'object' && module.exports) module.exports = factory(); else (root.RealWorld = root.RealWorld || {}).Weather = root.RWWeather = factory(); })(typeof self !== 'undefined' ? self : this, function(){
  const SEG = 360000, FADE = 90000, WET_SPAN = 300000, WET_STEP = 30000, LWIN = 14000;
  const NAMES = ['Clear', 'Cloudy', 'Rain', 'Storm', 'Fog'];
  //                clear cloudy rain storm fog
  const RAIN  = [0, 0, 0.62, 1, 0], STORM = [0, 0, 0, 1, 0], CLOUD = [0.04, 0.55, 0.82, 1, 0.5], FOG = [0, 0.08, 0.14, 0.22, 1];
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, mix1 = (a, b, t) => a + (b - a) * t;
  const mixv = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], mulv = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  function h32(a, b){ let h = Math.imul(a | 0, 0x9E3779B1) ^ Math.imul((b | 0) + 0x7F4A7C15, 0x85EBCA6B); h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D); h ^= h >>> 12; h = Math.imul(h, 0x297A2D39); h ^= h >>> 15; return h >>> 0; }
  const raw = n => { const r = h32(n, 2026) % 100; return r < 38 ? 0 : r < 62 ? 1 : r < 82 ? 2 : r < 90 ? 3 : 4; };
  /* the condition of segment n (index into NAMES) */
  function kindOf(n){ let k = raw(n); if(k === 3 && raw(n - 1) < 1) k = 2; return k; }
  /* the blended levels at time t: { rain, storm, cloud, fog, kind } */
  function levels(t){
    const n = Math.floor(t / SEG), f = (t - n * SEG) / SEG, b = sm(1 - FADE / SEG, 1, f), a = kindOf(n), c = kindOf(n + 1);
    return { rain: mix1(RAIN[a], RAIN[c], b), storm: mix1(STORM[a], STORM[c], b), cloud: mix1(CLOUD[a], CLOUD[c], b), fog: mix1(FOG[a], FOG[c], b), kind: b > 0.5 ? c : a };
  }
  /* road wetness: the rain of the last five minutes, fading out linearly (so it is dry again ~5 min after the last drop) */
  function wetAt(t){ let w = 0; const n = Math.round(WET_SPAN / WET_STEP); for(let k = 0; k <= n; k++){ const l = levels(t - k * WET_STEP), r = Math.max(l.rain, l.storm * 0.9) * (1 - k / (n + 1)); if(r > w) w = r; } return w; }
  /* lightning: deterministic 14 s windows; a strike gives a bright double flicker that dies in ~1.4 s. `storm` (0..1) scales it, and below 0.55 there is none at all */
  function flashAt(t, storm){
    if(storm < 0.55) return 0; let best = 0;
    for(let k = 0; k < 2; k++){ const w = Math.floor(t / LWIN) - k, h = h32(w, 777); if(h % 100 >= 55) continue; const at = w * LWIN + ((h >>> 8) % (LWIN - 1500)), d = t - at; if(d < 0 || d > 1400) continue;
      const f = Math.pow(1 - d / 1400, 2) * (d < 120 ? 1 : d < 260 ? 0.45 : d < 420 ? 0.95 : 0.6); if(f > best) best = f; }
    return best * clamp((storm - 0.55) / 0.3, 0, 1);
  }
  function at(t){
    const l = levels(t), wet = Math.max(wetAt(t), l.fog * 0.15), grip = clamp(1 - 0.30 * wet - 0.10 * l.storm, 0.6, 1);
    return { t, kind: l.kind, name: NAMES[l.kind], rain: l.rain, storm: l.storm, cloud: l.cloud, fog: l.fog, wet, grip, flash: flashAt(t, l.storm), vis: 1 / (1 + 3.2 * l.fog + 0.5 * l.rain) };
  }
  /* grade an Env.state() for the weather. Keeps phase / night / sun direction (the clock and the shadows are unchanged); dims the sun, greys sky and horizon, thickens the fog.
   * `flash` (lightning) lifts the whole sky for a frame or two. */
  function apply(e, w){
    if(!w || (w.cloud < 0.06 && w.fog < 0.02 && w.rain < 0.02 && !w.flash)) return e;
    const o = Object.assign({}, e), c = clamp(w.cloud, 0, 1), f = clamp(w.fog, 0, 1), lumH = (e.horizon[0] + e.horizon[1] + e.horizon[2]) / 3, lumS = (e.sky[0] + e.sky[1] + e.sky[2]) / 3;
    const gh = [lumH * 0.94, lumH * 0.99, lumH * 1.06], k = clamp(c * 0.78 + f * 0.9, 0, 1);
    o.sunCol = mulv(e.sunCol, 1 - 0.72 * c); o.sunDisc = mulv(e.sunDisc, 1 - 0.96 * c);
    o.horizon = mixv(e.horizon, gh, k); o.zenith = mixv(e.zenith, mulv(gh, 0.8), clamp(c * 0.85 + f * 0.5, 0, 1));
    o.fog = mixv(e.fog, mulv(gh, 0.96), clamp(c * 0.6 + f * 0.92, 0, 1));
    o.sky = mixv(e.sky, [lumS * 0.95, lumS, lumS * 1.05], c * 0.65); o.ground = mulv(e.ground, 1 - 0.25 * c);
    o.fogD = e.fogD + 0.0026 * f + 0.0007 * w.rain + 0.0004 * w.storm;
    if(w.flash > 0.01){ const fl = w.flash, lift = a => [a[0] + (0.85 - a[0]) * fl * 0.5, a[1] + (0.9 - a[1]) * fl * 0.5, a[2] + (1 - a[2]) * fl * 0.5]; o.zenith = lift(o.zenith); o.horizon = lift(o.horizon); o.fog = lift(o.fog); o.sky = lift(o.sky); o.sunCol = [o.sunCol[0] + 0.9 * fl, o.sunCol[1] + 1.0 * fl, o.sunCol[2] + 1.2 * fl]; o.ground = [o.ground[0] + 0.22 * fl, o.ground[1] + 0.24 * fl, o.ground[2] + 0.3 * fl]; }
    return o;
  }
  /* the numbers gfx.rain() draws with, or null when it is dry. night 0..1 dims the streaks. */
  function rainFx(w, night){ if(!w || w.rain < 0.05) return null; return { alpha: clamp(0.18 + 0.5 * w.rain, 0, 0.7) * (1 - 0.55 * (night || 0)), len: 0.7 + 0.9 * w.rain, speed: 13 + 6 * w.rain + 5 * w.storm, wind: 0.08 + 0.32 * w.storm, n: Math.round(500 + 900 * w.rain) }; }
  /* rain/spray count helper for tests: share of a long period in each condition */
  function census(t0, hours){ const c = [0, 0, 0, 0, 0], n = Math.floor(hours * 3600000 / SEG); for(let i = 0; i < n; i++) c[kindOf(Math.floor(t0 / SEG) + i)]++; return c; }
  return { SEG, FADE, NAMES, at, apply, rainFx, kindOf, levels, wetAt, flashAt, census };
});
