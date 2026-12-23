// Validate game files without a browser:  node westengine/tools/check.mjs westengine/games/demo.json
import { readFileSync } from 'fs';
import { validate } from '../engine/schema.js';
let failed = false;
for (const file of process.argv.slice(2)) {
  let errors; try { errors = validate(JSON.parse(readFileSync(file, 'utf8'))); } catch (e) { errors = [e.message]; }
  console.log(errors.length ? `${file}: ${errors.length} problem(s)\n  ${errors.join('\n  ')}` : `${file}: ok`);
  failed ||= errors.length > 0;
}
process.exit(failed ? 1 : 0);
