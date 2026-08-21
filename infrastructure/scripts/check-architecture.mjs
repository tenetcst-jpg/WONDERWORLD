import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

const root = resolve('.');
const violations = [];
const walk = (directory) => readdirSync(directory).flatMap((name) => {
  const path = join(directory, name);
  if (['node_modules', 'dist', '.local'].includes(name)) return [];
  return statSync(path).isDirectory() ? walk(path) : [path];
});
const files = walk(root).filter((file) => /\.(ts|tsx|js|mjs)$/.test(file));
const importPattern = /(?:from\s+|import\s*\()?['"]([^'"]+)['"]/g;

for (const file of files) {
  const relativePath = relative(root, file).split(sep).join('/');
  const imports = [...readFileSync(file, 'utf8').matchAll(importPattern)].map((match) => match[1]);
  const reject = (pattern, message) => imports.forEach((value) => {
    if (value && pattern.test(value)) violations.push(`${relativePath}: ${message} (${value})`);
  });
  if (/^domains\/[^/]+\/src\//.test(relativePath)) {
    reject(/^(express|drizzle-orm|pg|ioredis|bullmq)/, 'domain imports infrastructure');
  }
  if (relativePath.startsWith('apps/wondernest-web/')) {
    reject(/@wonder\/database|drizzle-orm|pg$/, 'web imports persistence');
  }
  if (/^packages\//.test(relativePath)) {
    reject(/^@wonder\/domain-/, 'shared package imports a domain');
  }
}

if (violations.length) {
  process.stderr.write(`${violations.join('\n')}\n`);
  process.exit(1);
}
process.stdout.write(`Architecture check passed (${files.length} files).\n`);
