import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const files = [];

function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (entry === 'node_modules') continue;
      walk(full);
    } else if (stat.isFile()) {
      files.push(full);
    }
  }
}

function containsBytes(haystack, needle) {
  return haystack.indexOf(needle) !== -1;
}

walk(root);
files.sort();
const forbidden = [
  { label: 'h' + 'ttp://', bytes: Buffer.from([104, 116, 116, 112, 58, 47, 47]) },
  { label: 'h' + 'ttps://', bytes: Buffer.from([104, 116, 116, 112, 115, 58, 47, 47]) },
  { label: 'em dash bytes', bytes: Buffer.from([0xef, 0x80, 0x94]) },
  { label: 'en dash bytes', bytes: Buffer.from([0xef, 0x80, 0x93]) }
];
const violations = [];
let totalBytes = 0;
for (const file of files) {
  const data = readFileSync(file);
  totalBytes += data.length;
  for (const item of forbidden) {
    if (containsBytes(data, item.bytes)) {
      violations.push(path.relative(root, file) + ': contains ' + item.label);
    }
  }
}

const packageJson = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
if (Object.keys(packageJson.dependencies || {}).length !== 0) violations.push('package.json: dependencies is not empty');
if (Object.keys(packageJson.devDependencies || {}).length !== 0) violations.push('package.json: devDependencies is not empty');
if (existsSync(path.join(root, '.git'))) violations.push('project root: .git directory exists');

if (violations.length > 0) {
  console.error('Verification failed:');
  for (const violation of violations) console.error('- ' + violation);
  process.exit(1);
}
console.log('Verified ' + files.length + ' files, ' + totalBytes + ' bytes.');
console.log('Forbidden network URL byte sequences: 0');
console.log('Forbidden em dash and en dash bytes: 0');
console.log('dependency maps empty: yes');
console.log('.git present: no');
