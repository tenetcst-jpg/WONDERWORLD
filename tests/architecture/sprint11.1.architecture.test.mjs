import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const read = path => readFileSync(resolve(root, path), 'utf8');
const html = read('apps/wondernest-web/public/index.html');
const css = read('apps/wondernest-web/public/styles.css');
const js = read('apps/wondernest-web/public/math-lab.js');
const experience = read('domains/professor-experience/src/experience.ts');
const genome = read('domains/professor-experience/src/genome.ts');
const lock = read('codex/locks/WE-S11.1-PROFESSOR-EXPERIENCE-HOLOSLATE-v1.0.lock.md');

const required = [
  [html, 'id="math-fullscreen"', 'full-screen control'],
  [html, 'id="math-professor-bubble"', 'Professor companion bubble'],
  [html, 'emitter-left', 'left hologram emitter'],
  [html, 'emitter-right', 'right hologram emitter'],
  [html, 'premium-dialogue', 'premium dialogue capsule'],
  [html, 'cog-arm arm-left', 'left professor arm'],
  [html, 'cog-mouth', 'professor mouth'],
  [css, '.obsidian-holoslate', 'dark HoloSlate styling'],
  [css, '.visual-workshop:fullscreen', 'full-screen layout'],
  [css, '.professor-bubble', 'bubble styling'],
  [css, 'body.reduced-motion', 'reduced-motion path'],
  [js, 'toggleMathFullscreen', 'full-screen behaviour'],
  [js, 'speakProfessorMessage', 'lip movement behaviour'],
  [js, 'PROFESSOR_OBJECTS', 'automatic object switching'],
  [experience, "correctnessPolicy: 'verified_blueprint_only'", 'verified blueprint law'],
  [experience, "particlePolicy: 'bounded_and_optional'", 'bounded effects law'],
  [genome, 'PROFESSOR_COG_GENOME', 'Professor Genome'],
  [lock, 'When spectacle and clarity conflict, clarity wins.', 'Codex clarity law']
];

for (const [content, marker, label] of required) {
  if (!content.includes(marker)) throw new Error(`Sprint 11.1 architecture missing ${label}: ${marker}`);
}

if (/Math\.random\s*\(/.test(js) || /Math\.random\s*\(/.test(experience)) {
  throw new Error('Professor experience may not use decorative randomness.');
}

console.log(`Sprint 11.1 architecture check passed (${required.length} invariants).`);
