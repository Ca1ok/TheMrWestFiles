// Run a game headlessly, print runtime errors and save a screenshot (needs Playwright):
//   node westengine/tools/shot.mjs demo out.png [seconds] [keys e.g. KeyW]
import http from 'http'; import { readFile } from 'fs/promises'; import { createRequire } from 'module'; import path from 'path'; import { fileURLToPath } from 'url';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const types = { '.js': 'text/javascript', '.json': 'application/json', '.html': 'text/html', '.glb': 'model/gltf-binary' };
const [game = 'demo', out = 'shot.png', seconds = '3', key] = process.argv.slice(2);
const server = http.createServer(async (req, res) => {
  const file = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  try { if (!file.startsWith(root)) throw 0; const data = await readFile(file); res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' }); res.end(data); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, '127.0.0.1');
await new Promise(f => server.once('listening', f));
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', e => console.log('page error:', e.message));
await page.goto(`http://127.0.0.1:${server.address().port}/index.html?game=${encodeURIComponent(game)}&play`);
await page.waitForFunction('window.westReady', null, { timeout: 60000 }).catch(() => console.log('the game never finished loading'));
if (key) await page.keyboard.down(key);
await page.waitForTimeout(Number(seconds) * 1000);
console.log(await page.evaluate(() => JSON.stringify({ errors: window.west.errors(), vars: window.west.game.vars, player: window.west.game.player?.obj.position.toArray().map(v => +v.toFixed(1)), entities: window.west.game.entities.length })));
await page.screenshot({ path: out });
await browser.close(); server.close();
