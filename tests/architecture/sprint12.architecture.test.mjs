import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(process.cwd());
const read = path => readFileSync(resolve(root, path), 'utf8');
const packageJson = JSON.parse(read('package.json'));
const html = read('apps/wondernest-web/public/index.html');
const app = read('apps/wondernest-web/public/app.js');
const manifest = JSON.parse(read('apps/wondernest-web/public/manifest.webmanifest'));
const serviceWorker = read('apps/wondernest-web/public/sw.js');
const founderHtml = read('apps/founder-command-center/public/index.html');
const storySafety = read('domains/story-os/src/quality.ts');
const amendment = read('packages/database/src/migrations/0036_sprint12_candidate_source_amendment.sql');
const lock = read('codex/locks/WE-S12-WONDER-WORLD-FOUNDATION-v1.0.lock.md');

if (Number(packageJson.version.split('.')[1]) < 12) throw new Error('Repository version must retain the Sprint 12 baseline or later.');
for (const [content, label] of [[html, 'family shell'], [manifest.name, 'manifest'], [founderHtml, 'Founder shell']]) {
  if (!content.includes('Wonder World')) throw new Error(`${label} is not branded Wonder World.`);
  if (content.includes('WonderNest')) throw new Error(`${label} still exposes the retired WonderNest name.`);
}
for (const marker of ['id="story-library"', 'id="profile-summary"', 'Open Professor Cog demo']) {
  if (!html.includes(marker)) throw new Error(`Sprint 12 family experience marker missing: ${marker}`);
}
for (const marker of ['renderLibrary', 'rememberStory', 'familyName', 'childName']) {
  if (!app.includes(marker)) throw new Error(`Sprint 12 local continuity behavior missing: ${marker}`);
}
for (const marker of ['wonder-world-static-v3', 'wonder-world-stories-v3']) {
  if (!serviceWorker.includes(marker)) throw new Error(`Wonder World offline cache marker missing: ${marker}`);
}
for (const marker of ['do not tell (?:an adult|your family|your parents?)', 'only i understand you']) {
  if (!storySafety.includes(marker)) throw new Error(`Story dependency-language protection missing: ${marker}`);
}
for (const hashFile of [
  'domains/math-kernel/SOURCE_HASH.txt',
  'domains/math-adaptation/SOURCE_HASH.txt',
  'domains/math-teaching/SOURCE_HASH.txt'
]) {
  const hash = read(hashFile).trim();
  if (!amendment.includes(hash)) throw new Error(`Sprint 12 amendment is missing ${hashFile}.`);
}
for (const deferred of ['GAW', 'CIOS', 'School Bridge']) {
  if (!lock.includes(`${deferred} remains deferred`)) throw new Error(`${deferred} deferral is not locked.`);
}
for (const area of ['apps', 'domains']) {
  const names = readdirSync(resolve(root, area)).map(value => value.toLowerCase());
  if (names.some(name => name === 'gaw')) throw new Error('GAW 3D must remain deferred.');
  if (Number(packageJson.version.split('.')[1]) < 18 && names.some(name => name === 'cios')) throw new Error('CIOS must not be activated before the final sprint.');
}

process.stdout.write('Sprint 12 architecture check passed (Wonder World foundation locked).\n');
