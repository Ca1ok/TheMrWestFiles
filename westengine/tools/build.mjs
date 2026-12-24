// Export one game as a standalone folder you can upload to any static host or zip for itch.io.
//   node westengine/tools/build.mjs <game> [outDir]
import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync, rmSync } from 'fs';
import path from 'path'; import { fileURLToPath } from 'url';
import { validate } from '../engine/schema.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [name, out = path.join(root, 'dist', name || '')] = process.argv.slice(2);
if (!name) { console.log('usage: node tools/build.mjs <game> [outDir]'); process.exit(1); }
const doc = JSON.parse(readFileSync(path.join(root, 'games', name + '.json'), 'utf8'));
const errors = validate(doc); if (errors.length) { console.log('Fix these first:\n  ' + errors.join('\n  ')); process.exit(1); }
const dest = path.resolve(out); if (existsSync(path.join(dest, '.westbuild'))) rmSync(dest, { recursive: true });
mkdirSync(path.join(dest, 'games'), { recursive: true }); writeFileSync(path.join(dest, '.westbuild'), '');
cpSync(path.join(root, 'vendor'), path.join(dest, 'vendor'), { recursive: true });
cpSync(path.join(root, 'engine'), path.join(dest, 'engine'), { recursive: true, filter: f => !/(editor|draw)\.js$/.test(f) });
const maps = (doc.generators || []).filter(g => g.type === 'world').map(g => path.basename(g.data || 'games/florida.data.json'));
for (const file of [name + '.json', doc.script, ...maps].filter(Boolean)) cpSync(path.join(root, 'games', file), path.join(dest, 'games', file));
const models = new Set(); (function walk(v) { if (v && typeof v === 'object') { if (typeof v.model === 'string' && !/^(https?|data|blob):/.test(v.model)) models.add(v.model); Object.values(v).forEach(walk); } })(doc);
for (const m of models) { const from = path.resolve(root, m); if (!from.startsWith(root) || !existsSync(from)) { console.log('missing model: ' + m); process.exit(1); } cpSync(from, path.join(dest, m)); }
const page = readFileSync(path.join(root, 'index.html'), 'utf8');
const styles = page.match(/<style>[\s\S]*?<\/style>/g).join('\n');
const title = String(doc.title || name).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
writeFileSync(path.join(dest, 'index.html'), `<!doctype html>\n<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">\n<title>${title}</title>\n${styles}\n<style>#view{position:fixed;inset:0;overflow:hidden}</style>\n<body data-game="${name.replace(/[^\w-]/g, '')}"><div id="view"></div><script type="module" src="engine/play.js"></script>\n`);
console.log('built ' + dest);
