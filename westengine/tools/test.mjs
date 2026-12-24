// Engine test suite (needs Playwright):  node westengine/tools/test.mjs
import http from 'http'; import { readFile, readdir, rm } from 'fs/promises'; import { createRequire } from 'module';
import path from 'path'; import { fileURLToPath } from 'url'; import { execFileSync } from 'child_process';
import { validate } from '../engine/schema.js'; import { buildNetwork } from '../engine/roadmath.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0; const ok = (pass, what, info) => { console.log(`${pass ? 'ok  ' : 'FAIL'} ${what}${pass || info === undefined ? '' : ' → ' + JSON.stringify(info)}`); if (!pass) failed++; };

// ---- pure checks ----
const games = (await readdir(path.join(root, 'games'))).filter(f => f.endsWith('.json') && !f.endsWith('.data.json')).map(f => f.slice(0, -5));
for (const g of games) { const e = validate(JSON.parse(await readFile(path.join(root, 'games', g + '.json'), 'utf8'))); ok(!e.length, `${g}.json is valid`, e); }
ok(validate({ entities: [{ shape: 'bxo' }] })[0]?.includes('box'), 'typos get a suggestion');
const net = buildNetwork({ nodes: { a: [-50, 0], b: [50, 0], c: [0, -50], d: [0, 50] }, roads: [{ from: 'a', to: 'b' }, { from: 'c', to: 'd' }] });
ok(net.junctions.length === 1, 'crossing roads become a junction', net.junctions.length);
ok(net.lanes.every(l => l.pts.every(p => p.every(Number.isFinite))), 'lane geometry has no NaN');
ok(net.junctions[0].connectors.length >= 4, 'junction has turning lanes');

const { cleanRoads } = await import('../engine/worldroads.js');
const cr = cleanRoads([['a', 'highway2', [[-200, 0], [200, 0]]], ['copy', 'road', [[-200, 6], [200, 6]]], ['x', 'road', [[0, -200], [0, 200]]]]);
ok(cr.lines.length === 2, 'a duplicate parallel road is removed', cr.lines.map(l => l.name));
ok(cr.junctions.length === 1, 'crossing map roads make one junction', cr.junctions.length);

// ---- browser checks ----
const types = { '.js': 'text/javascript', '.json': 'application/json', '.html': 'text/html' };
const server = http.createServer(async (req, res) => { const file = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  try { if (!file.startsWith(root)) throw 0; const d = await readFile(file); res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' }); res.end(d); } catch { res.writeHead(404); res.end(); } }).listen(0, '127.0.0.1');
await new Promise(f => server.once('listening', f));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
const crashes = []; page.on('pageerror', e => crashes.push(e.message));
await page.goto(base + '/index.html?game=empty'); await page.waitForFunction('window.westReady', null, { timeout: 60000 });
// stop the draw loop: tests advance the simulation themselves
await page.evaluate(() => { west.game.renderer.setAnimationLoop(null); window.run = secs => { for (let i = 0; i < secs * 60; i++) { west.game.step(1 / 60); west.game.input.endFrame(); } }; });
const open = name => page.evaluate(async n => { await west.open(n, true); west.game.play(); run(1); return west.errors(); }, name);
for (const g of games) { const e = await open(g); ok(!e.length, `${g} loads and runs`, e); }
const t = fn => page.evaluate(fn);

await open('demo');
let r = await t(() => { const g = west.game, a = g.player.obj.position.clone(); g.input.keys.add('KeyW'); run(1); g.input.release(); return a.distanceTo(g.player.obj.position); }); ok(r > 4, 'player walks', r);
r = await t(() => { const g = west.game, c = g.find('coin-1').obj.position; g.player.body.position.set(c.x, 1, c.z); run(0.5); return g.vars.score; }); ok(r === 1, 'coin is collected', r);
r = await t(() => { const g = west.game, car = g.find('car'), p = car.obj.position; g.player.body.position.set(p.x + 2.5, 1, p.z); run(0.3); g.input.press('KeyE'); run(0.1); const inside = g.player === car, a = car.obj.position.clone(); g.input.keys.add('KeyW'); run(2); g.input.release(); return { inside, moved: a.distanceTo(car.obj.position) }; }); ok(r.inside && r.moved > 5, 'car can be entered and driven', r);
r = await t(() => { const g = west.game; g.vars.score = 3; g.save('t'); g.vars.score = 0; g.restore('t'); return g.vars.score; }); ok(r === 3, 'save and load', r);

await open('town');
r = await t(() => { const g = west.game, n = g.people[0]; g.player.body.position.set(n.obj.position.x + 1, n.obj.position.y + 1, n.obj.position.z); run(0.05); g.input.press('KeyE'); run(0.05); return document.querySelector('.hud .center')?.textContent || ''; }); ok(/:/.test(r), 'talking to an NPC opens dialogue', r);
r = await t(() => { const g = west.game; g.input.press('Digit1'); run(0.1); g.stimulus('shot', g.player.obj.position); return g.people.filter(p => p.state === 'flee').length; }); ok(r > 0, 'NPCs flee from a shot', r);
r = await t(() => { const g = west.game, a = g.people.map(p => p.obj.position.clone()); run(20); return g.people.filter((p, i) => p.obj.position.distanceTo(a[i]) > 2).length; }); ok(r > 8, 'NPCs go about their day', r);

await open('quest');
r = await t(() => { const g = west.game, n = g.people.find(p => p.role.name === 'postie'); g.player.body.position.set(n.obj.position.x + 1, n.obj.position.y + 1, n.obj.position.z); run(0.05); g.input.press('KeyE'); run(0.1); g.input.press('Digit1'); run(0.1);
  const a = g.quests[0].step, p = g.find('parcel').obj.position; g.player.body.position.set(p.x, p.y + 0.5, p.z); run(0.5); const b = g.quests[0].step; g.player.body.position.set(-30, g.heightAt(-30, 14) + 1.5, 14); run(0.5); return { a, b, done: g.quests[0].done, coins: g.inventory.coin }; });
ok(r.a === 1 && r.b === 2 && r.done && r.coins === 50, 'quest runs start to finish with reward', r);
r = await t(() => { const g = west.game; return { rain: !!g.scene.getObjectByName('weather'), lamps: g.scene.getObjectByName('lamps')?.count }; }); ok(r.rain && r.lamps >= 8, 'weather and street lamps', r);
r = await t(() => { const g = west.game; g.shell.pause(true); const open = !g.shell.menu.hidden && g.paused; g.shell.pause(false); return open && !g.paused; }); ok(r, 'pause menu');

await t(async () => { await west.open('empty', true); });
r = await t(async () => { await west.road([[-40, -20], [40, -20]], 'street'); await west.road([[0, -60], [0, 30]], 'street'); await west.building({ pos: [30, 20], size: [12, 9, 12], style: 'house' }); return { errors: west.errors(), junctions: west.game.roads.junctions.length, doors: west.game.doors.length }; });
ok(!r.errors.length && r.junctions >= 1 && r.doors > 0, 'agent can add roads and buildings', r);
r = await t(async () => { const { THREE, GLTFExporter } = await import('./vendor/vendor.js'); const data = await new GLTFExporter().parseAsync(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()), { binary: true }); await west.add({ name: 'm', model: URL.createObjectURL(new Blob([data])), pos: [0, 1, 0] }); await new Promise(f => setTimeout(f, 800)); let meshes = 0; west.game.find('m').obj.traverse(o => o.isMesh && meshes++); return { meshes, errors: west.errors() }; });
ok(r.meshes === 1 && !r.errors.length, '.glb models load', r);

// the Florida open world
let fl = await open('florida'); ok(!fl.length, 'open world loads', fl);
r = await t(() => { const g = west.game, car = g.find('car'); const inCar = g.player === car; const a = car.obj.position.clone(); g.input.keys.add('KeyW'); run(2); g.input.release(); const moved = a.distanceTo(car.obj.position); run(2); g.input.press('KeyE'); run(0.2); return { inCar, moved, onFoot: g.player === g.find('hero') }; }); ok(r.inCar && r.moved > 10 && r.onFoot, 'start in the car, drive, get out', r);
r = await t(() => { const g = west.game, w = g.world2; const out = []; for (const [name, x, z] of w.places) { const at = w.teleport(x, z); run(0.6); const p = g.player.obj.position; if (!at || p.y < -0.5 || !w.loaded.size) out.push([name, at, p.y]); } return { bad: out, n: w.places.length, chunks: w.loaded.size, bodies: g.world.bodies.length, errors: g.errors.slice(0, 2) }; });
ok(!r.bad.length && !r.errors.length && r.chunks < 60 && r.bodies < 6000, `every one of ${r.n} places can be travelled to, and old chunks unload`, r);

r = await t(() => { const g = west.game, w = g.world2; w.teleport(-700, 300); let rail; for (const c of w.loaded.values()) rail ??= c.props.find(p => p.kind === 'rail' && !p.dead); if (!rail) return { none: true };
  const car = g.player, nx = Math.cos(rail.yaw), nz = -Math.sin(rail.yaw); car.body.position.set(rail.x + nx * 0.3, rail.y + 0.6, rail.z + nz * 0.3); car.body.velocity.set(-nx * 20, 0, -nz * 20); g.emit('update', 1 / 60); return { broke: !!rail.dead, remembered: w.broken.has(rail.id) }; });
ok(r.broke && r.remembered, 'a fast car smashes through a guardrail', r);

r = await t(() => { const g = west.game, w = g.world2; w.teleport(-300, 200); run(0.5); const all = w.rooms.list; const b = all.find(b => b.kind !== 'house' && b.floors > 2 && b.yaw === 0) ; const kinds = {}; let failed = [];
  for (const s of all.slice(0, 80)) kinds[s.kind] ??= s; 
  const me = g.player, [dx, dz] = w.rooms.door(b, 2.5); me.body.position.set(dx, b.base + 1, dz); me.body.velocity.setZero(); run(0.3);
  me.obj.userData; const inward = { x: b.x, z: b.z }; // walk in through the doorway
  for (let i = 0; i < 90; i++) { me.body.position.z -= 0.06; g.step(1 / 60); g.input.endFrame(); }
  const entered = g.indoors, y = me.body.position.y - b.base;
  const [lu, lv] = b.lift; me.body.position.set(b.x + lu, b.base + 1, b.z + lv); run(0.3); g.input.press('KeyR'); run(0.6); const up = me.body.position.y - b.base;
  const broken = []; for (const [kind, s] of Object.entries(kinds)) { for (let f = 0; f < Math.min(2, s.floors); f++) { try { me.body.position.set(s.x, s.base + f * 3.2 + 1, s.z); g.step(1 / 60); } catch (e) { broken.push(kind + ': ' + e.message); } } }
  me.body.position.set(b.x + 200, 5, b.z); run(0.2);
  return { entered, y, up, broken, stillOpen: w.rooms.open.has(b), errors: g.errors.slice(0, 2), kinds: Object.keys(kinds) }; });
ok(r.entered && r.y > 0 && r.y < 2, 'walk into a building through its door', r);
ok(r.up > 2.5 && !r.broken.length && !r.stillOpen && !r.errors.length, 'lift goes up a floor, every building type builds, and it closes behind you', r);

r = await t(() => { const g = west.game, w = g.world2, me = g.player; w.teleport(-300, 200); run(0.5);
  const b = w.rooms.list.filter(b => b.kind === 'flats' && b.floors > 1).sort((a, c) => Math.hypot(a.x + 300, a.z - 200) - Math.hypot(c.x + 300, c.z - 200))[0]; if (!b) return { none: true };
  const fh = (b.top - b.base) / b.floors, [x, z] = [b.x, b.z]; me.body.position.set(x, b.base + fh + 2, z); me.body.velocity.setZero(); run(2);
  return { above: me.body.position.y - b.base, fh }; });
ok(r.above > r.fh, 'an upper floor holds the player up', r);

// building node graphs
await open('empty');
r = await t(async () => { const names = Object.keys(west.graphs()), stats = names.map(n => west.testGraph(west.graphs()[n], [16, 19.2, 12]));
  await west.generate({ type: 'buildings', boxes: names.map((n, i) => ({ pos: [(i - 2) * 24, 0], size: [16, 12.8, 12], rot: i * 30, graph: n })) });
  return { n: names.length, bad: stats.filter(s => s.problems.length || !s.pieces), errors: west.errors(), typo: west.testGraph({ out: 'a', nodes: { a: { type: 'input' }, b: { type: 'box', size: ['Q', 1, 1] } } }).problems.length + west.testGraph({ out: 'z', nodes: {} }).problems.length }; });
ok(r.n >= 5 && !r.bad.length && !r.errors.length && r.typo, 'node graphs build, and mistakes are reported', r);
await t(() => west.nodeEditor()); const before = await page.locator('.ne .card').count();
await page.selectOption('.ne .nbar select >> nth=1', 'sphere'); const after = await page.locator('.ne .card').count();
await page.selectOption('.ne .nbar select >> nth=2', 'new'); await page.click('.ne .nbar button:has-text("Save")'); await page.waitForTimeout(800);
r = await t(() => { const g = west.get().generators.find(g => g.type === 'buildings'); return { saved: Object.keys(g.graphs || {}), last: g.boxes.at(-1).graph, open: !!document.querySelector('.ne'), errors: west.errors() }; });
ok(after === before + 1 && r.saved.length === 1 && r.last === r.saved[0] && !r.open && !r.errors.length, 'node editor adds a node, saves and places a building', { before, after, ...r });

// mouse drawing in the editor
await t(async () => { await west.open('empty', true); west.game.camera.position.set(0, 120, 1); west.game.camera.lookAt(0, 0, 0); west.game.camera.updateMatrixWorld(); west.game.scene.updateMatrixWorld(); west.game.editorUpdate = null; });
await page.selectOption('#tool', 'road:street'); const box = await page.locator('#view').boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2;
await page.mouse.click(cx - 120, cy + 40); await page.mouse.click(cx + 120, cy + 40); await page.keyboard.press('Enter'); await page.waitForTimeout(1200);
r = await t(() => west.get().generators.find(g => g.type === 'roads')?.roads.length); ok(r === 1, 'drawing a road with the mouse', r);

// shipped build
const out = path.join(root, 'dist', 'quest'); execFileSync('node', [path.join(root, 'tools/build.mjs'), 'quest'], { stdio: 'pipe' });
await page.goto(base + '/dist/quest/index.html'); await page.waitForFunction('window.westReady', null, { timeout: 60000 }).catch(() => {});
r = await t(async () => { document.querySelector('.panel button')?.click(); await new Promise(f => setTimeout(f, 500)); return { playing: window.game?.playing, errors: window.game?.errors }; }); ok(r.playing && !r.errors.length, 'exported game starts from its title screen', r);
await rm(path.join(root, 'dist'), { recursive: true, force: true });
ok(!crashes.length, 'no uncaught page errors', crashes);
await browser.close(); server.close();
console.log(failed ? `${failed} FAILED` : 'all passed'); process.exit(failed ? 1 : 0);
