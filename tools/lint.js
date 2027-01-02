/* lint.js: does every script of the game parse? The same on Windows, macOS and Linux.
 *
 *   npm run lint
 */
'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const inside = folder => fs.readdirSync(path.join(ROOT, folder), { recursive: true }).map(String)
  .filter(name => name.endsWith('.js')).map(name => path.join(folder, name));
const files = ['server.js', 'sw.js', ...['server', 'src', 'tests', 'tools'].flatMap(inside)];

let wrong = 0;
for (const file of files) {
  const { status, stderr } = spawnSync(process.execPath, ['--check', path.join(ROOT, file)], { encoding: 'utf8' });
  if (status === 0) continue;
  wrong++;
  console.error(stderr);
}
// A script that index.html does not load does nothing, and one that is missing breaks the page.
const page = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), loaded = [...page.matchAll(/<script src="(src\/[^"]+)"/g)].map(m => m[1]);
const there = inside('src').map(file => file.split(path.sep).join('/'));
for (const file of there.filter(f => !loaded.includes(f))) { wrong++; console.error(`index.html does not load ${file}`); }
for (const file of loaded.filter(f => !there.includes(f))) { wrong++; console.error(`index.html loads ${file}, which does not exist`); }

console.log(wrong ? `${wrong} problems` : `${files.length} scripts are fine`);
process.exitCode = wrong ? 1 : 0;
