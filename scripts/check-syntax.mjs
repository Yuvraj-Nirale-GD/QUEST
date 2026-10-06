// Parses every JavaScript file in the project (api/, js/, scripts/, vite.config.js) and reports syntax errors.
import { readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = new URL('..', import.meta.url).pathname;
const dirs = ['api', 'js', 'scripts'];
const files = ['vite.config.js'];

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else if (['.js', '.mjs'].includes(extname(full))) files.push(full.slice(root.length));
  }
}
for (const d of dirs) walk(join(root, d));

let failed = 0;
for (const file of files) {
  // Files are ES modules (package.json "type": "module"), so --check works directly.
  const r = spawnSync(process.execPath, ['--check', join(root, file)], { encoding: 'utf8' });
  if (r.status !== 0) {
    failed += 1;
    console.error(`FAIL ${file}\n${r.stderr}`);
  } else console.log(`ok   ${file}`);
}
if (failed) {
  console.error(`\n${failed} file(s) have syntax errors.`);
  process.exit(1);
}
console.log(`\nAll ${files.length} JavaScript files parse correctly.`);
