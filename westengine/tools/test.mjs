// Engine test suite (needs Playwright):  node westengine/tools/test.mjs
import http from 'http'; import { readFile, readdir, rm } from 'fs/promises'; import { createRequire } from 'module';
import path from 'path'; import { fileURLToPath } from 'url'; import { execFileSync } from 'child_process';
import { validate } from '../engine/schema.js'; import { buildNetwork } from '../engine/roadmath.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0; const ok = (pass, what, info) => { console.log(`${pass ? 'ok  ' : 'FAIL'} ${what}${pass || info === undefined ? '' : ' → ' + JSON.stringify(info)}`); if (!pass) failed++; };

// ---- pure checks ----
const games = (await readdir(path.join(root, 'games'))).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5));
for (const g of games) { const e = validate(JSON.parse(await readFile(path.join(root, 'games', g + '.json'), 'utf8'))); ok(!e.length, `${g}.json is valid`, e); }
ok(validate({ entities: [{ shape: 'bxo' }] })[0]?.includes('box'), 'typos get a suggestion');
const net = buildNetwork({ nodes: { a: [-50, 0], b: [50, 0], c: [0, -50], d: [0, 50] }, roads: [{ from: 'a', to: 'b' }, { from: 'c', to: 'd' }] });
ok(net.junctions.length === 1, 'crossing roads become a junction', net.junctions.length);
ok(net.lanes.every(l => l.pts.every(p => p.every(Number.isFinite))), 'lane geometry has no NaN');
ok(net.junctions[0].connectors.length >= 4, 'junction has turning lanes');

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
