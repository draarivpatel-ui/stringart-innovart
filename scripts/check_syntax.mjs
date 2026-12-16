import { execFileSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const files = [];

function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (entry === 'node_modules' || entry === '.git') continue;
      walk(full);
    } else if (/\.(?:js|mjs)$/.test(entry)) {
      files.push(full);
    }
  }
}

walk(root);
files.sort();
let failures = 0;
for (const file of files) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    console.log('OK ' + path.relative(root, file));
  } catch (error) {
    failures += 1;
    console.error('FAIL ' + path.relative(root, file));
    console.error(String(error.stderr || error.message));
  }
}
if (failures > 0) {
  console.error('Syntax check failures: ' + failures);
  process.exit(1);
}
console.log('Syntax check passed for ' + files.length + ' JavaScript files.');
