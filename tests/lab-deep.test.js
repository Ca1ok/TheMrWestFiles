// node tests/lab-deep.test.js — the deeper inorganic chemistry (oxidising acids, aqua regia, mixed acids, amphoteric metals, industrial reactions) and nitronium nitration.
const assert = require('assert'), load = require('../.github/scripts/westlab-loader.js'), path = require('path'), fs = require('fs');
const { Chem, Phys, Synth } = load(path.join(__dirname, '..')); Phys.init(); Chem.init(); let n = 0;
const card = (keys, T) => Phys.card({ keys, T: T || 300, P: 1, ign: true, cat: true, spark: true }), ok = (name, keys, eq, T) => { const c = card(keys, T); assert(c.ok, name + ': ' + c.why); if(eq) assert.strictEqual(c.eq, eq, name); n++; };
ok('Cu + HNO3 is oxidising (NO2, no H2)', ['Cu', 'HNO3'], 'Cu + 4 HNO₃ → Cu(NO₃)₂ + 2 NO₂ + 2 H₂O');
ok('Ag + HNO3', ['Ag', 'HNO3'], 'Ag + 2 HNO₃ → AgNO₃ + NO₂ + H₂O');
ok('Cu + hot conc. H2SO4', ['Cu', 'H2SO4'], 'Cu + 2 H₂SO₄ → CuSO₄ + SO₂ + 2 H₂O', 500);
assert(!Phys.card({ keys: ['Cu', 'H2SO4'], T: 300, P: 1 }).ok, 'cold acid does not touch copper'); n++;
assert(!card(['Au', 'HNO3']).ok && !card(['Au', 'HCl']).ok && !card(['Pt', 'HNO3']).ok, 'gold/platinum resist single acids'); n++;
assert(!card(['Al', 'HNO3']).ok, 'Al passivates in conc. HNO3'); n++;
ok('aqua regia forms', ['HNO3', 'HCl'], 'HNO₃ + 3 HCl → NOCl + Cl₂ + 2 H₂O');
ok('gold dissolves in aqua regia', ['Au', 'HNO3', 'HCl'], 'Au + HNO₃ + 4 HCl → HAuCl₄ + NO + 2 H₂O');
ok('platinum in hot aqua regia', ['Pt', 'HNO3', 'HCl'], null, 360);
ok('gold recovery with zinc', ['HAuCl4', 'Zn'], '2 HAuCl₄ + 3 Zn → 2 Au + 3 ZnCl₂ + 2 HCl');
ok('mixed acid makes nitronium', ['HNO3', 'H2SO4'], 'HNO₃ + H₂SO₄ → NO₂HSO₄ + H₂O');
ok('oleum', ['SO3', 'H2SO4'], 'SO₃ + H₂SO₄ → H₂S₂O₇');
ok('Al in NaOH', ['Al', 'NaOH', 'H2O'], '2 Al + 2 NaOH + 6 H₂O → 2 NaAl(OH)₄ + 3 H₂');
ok('Zn in NaOH', ['Zn', 'NaOH', 'H2O'], null, 360);
// every reaction in the generated industrial block is accepted by the engine at some temperature
const src = fs.readFileSync(path.join(__dirname, '../data/chem-data.js'), 'utf8'), tail = src.slice(src.indexOf('more classic & industrial'));
[...tail.matchAll(/add\(\{ id: '([^']+)', type: '[^']+', r: (\[[^\]]*\])/g)].forEach(m => { const r = eval(m[2]); assert([300, 500, 800, 1200].some(T => card(r, T).ok), 'industrial reaction ' + m[1]); n++; });
// organic: nitration (H2SO4-catalysed and with pre-formed nitronium); a second nitration is refused
const sc = (keys, o) => Synth.card(Object.assign({ keys, T: 298, P: 1, atm: 'air', vessel: 'flask', time: 30, workup: 'none', solv: '', cat: '' }, o));
let c = sc(['C6H6', 'HNO3'], { cat: 'H2SO4', T: 310 }); assert(c.ok && /N\+\]\(=O\)c1ccccc1|\[O-\]\[N\+\]\(=O\)c1ccccc1/.test(c.Pr[0].smi)); n++;
c = sc(['C6H6', 'NO2HSO4'], { T: 290 }); assert(c.ok && c.Pr.some(p => p.key === 'H2SO4'), 'nitronium nitrates benzene without added catalyst: ' + c.why); n++;
c = sc([Synth.catalog().find(e => e.name === 'Nitrobenzene').key, 'NO2HSO4'], { T: 290 }); assert(!c.ok && /explosive/.test(c.why), 'polynitration stays refused'); n++;
console.log('lab-deep: ' + n + ' checks passed');
