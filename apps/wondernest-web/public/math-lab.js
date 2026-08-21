const api = '/api/v1';
const NS = 'http://www.w3.org/2000/svg';
const mathState = { lesson: null, sceneIndex: 0, demo: false, paused: false, childId: '', speechTimer: null, lastSpokenMessage: '', fullscreenFallback: false };
const byId = id => document.getElementById(id);

const form = byId('math-lesson-form');
const openForm = byId('open-math-lesson-form');
const demoButton = byId('math-demo');
if (form && openForm && demoButton) initialize();

function initialize() {
  demoButton.addEventListener('click', () => {
    mathState.demo = true;
    mathState.lesson = demoLesson();
    mathState.sceneIndex = 0;
    mathState.paused = false;
    renderLesson();
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    if (!data.childId || !data.problemSetId || !data.problemId) return announce('Add the child, problem set, and problem IDs first.');
    try {
      await startLesson({
        childId: data.childId,
        problemSetId: data.problemSetId,
        problemId: data.problemId,
        idempotencyKey: crypto.randomUUID(),
        requestedRepresentation: data.requestedRepresentation
      });
    } catch (error) {
      announce(error.message);
    }
  });

  openForm.addEventListener('submit', async event => {
    event.preventDefault();
    const lessonId = new FormData(openForm).get('lessonId');
    const childId = new FormData(form).get('childId');
    if (!lessonId || !childId) return announce('Add the child ID and lesson ID first.');
    try {
      const value = await request(`${api}/children/${encodeURIComponent(childId)}/math/teaching/lessons/${encodeURIComponent(lessonId)}`);
      mathState.demo = false;
      mathState.childId = childId;
      mathState.lesson = value.data;
      mathState.sceneIndex = 0;
      renderLesson();
    } catch (error) {
      announce(error.message);
    }
  });

  byId('math-previous').addEventListener('click', () => moveScene(-1));
  byId('math-next').addEventListener('click', () => moveScene(1));
  byId('math-hint').addEventListener('click', () => lessonAction('hint_requested'));
  byId('math-another-way').addEventListener('click', () => lessonAction('another_way_requested'));
  byId('math-pause').addEventListener('click', () => lessonAction(mathState.paused ? 'lesson_resumed' : 'lesson_paused'));
  byId('math-whiteboard').addEventListener('keydown', event => {
    if (event.key === 'ArrowRight') moveScene(1);
    if (event.key === 'ArrowLeft') moveScene(-1);
    if (event.key.toLowerCase() === 'f') toggleMathFullscreen();
  });
  byId('math-fullscreen').addEventListener('click', toggleMathFullscreen);
  byId('math-professor-bubble').addEventListener('click', event => {
    const bubble = event.currentTarget;
    bubble.setAttribute('aria-expanded', String(bubble.getAttribute('aria-expanded') !== 'true'));
  });
  byId('replay-cog-line').addEventListener('click', () => speakProfessorMessage(byId('cog-message').textContent, true));
  document.addEventListener('fullscreenchange', syncFullscreenState);
  document.addEventListener('webkitfullscreenchange', syncFullscreenState);

  if (new URLSearchParams(location.search).get('mathDemo') === '1') {
    for (const section of document.querySelectorAll('main > section')) section.hidden = section.id !== 'math-lab';
    demoButton.click();
  }
}

async function startLesson(input) {
  const body = {
    problemSetId: input.problemSetId,
    problemId: input.problemId,
    idempotencyKey: input.idempotencyKey ?? crypto.randomUUID(),
    ...(input.requestedRepresentation ? { requestedRepresentation: input.requestedRepresentation } : {})
  };
  const value = await request(`${api}/children/${encodeURIComponent(input.childId)}/math/teaching/lessons`, { method: 'POST', body: JSON.stringify(body) });
  mathState.demo = false;
  mathState.childId = input.childId;
  mathState.lesson = value.data;
  mathState.sceneIndex = 0;
  mathState.paused = false;
  renderLesson();
  await recordEvent('lesson_started').catch(() => undefined);
  return value.data;
}

window.WonderMathLab = Object.freeze({ startLesson });

async function moveScene(delta) {
  const scenes = currentScenes();
  if (!scenes.length) return;
  mathState.sceneIndex = Math.max(0, Math.min(scenes.length - 1, mathState.sceneIndex + delta));
  renderLesson();
  if (!mathState.demo) await recordEvent('scene_viewed', scenes[mathState.sceneIndex]?.sceneId).catch(() => undefined);
}

async function lessonAction(eventType) {
  if (!mathState.lesson) return;
  if (mathState.demo) {
    updateDemo(eventType);
    renderLesson();
    return;
  }
  try {
    const value = await recordEvent(eventType);
    mathState.lesson = value.data;
    mathState.paused = value.data.professor.state === 'paused';
    mathState.sceneIndex = eventType === 'hint_requested' ? Math.max(0, currentScenes().length - 1) : 0;
    renderLesson();
  } catch (error) {
    announce(error.message);
  }
}

async function recordEvent(eventType, sceneId) {
  const lesson = mathState.lesson;
  return request(`${api}/children/${encodeURIComponent(mathState.childId)}/math/teaching/lessons/${encodeURIComponent(lesson.lessonId)}/events`, {
    method: 'POST',
    body: JSON.stringify({ eventType, ...(sceneId ? { sceneId } : {}), idempotencyKey: crypto.randomUUID() })
  });
}

function updateDemo(eventType) {
  const lesson = mathState.lesson;
  if (eventType === 'hint_requested') {
    lesson.unlockLevel = Math.min(3, lesson.unlockLevel + 1);
    lesson.professor.hintLevel = lesson.unlockLevel;
    lesson.professor.state = 'hinting';
    lesson.professor.lastMessage = lesson.unlockLevel === 1
      ? 'Tiny clue: make ten first.'
      : lesson.unlockLevel === 2
        ? 'Bigger clue: move three counters from five to complete the ten.'
        : 'Let’s connect the picture to 10 + 2, one step at a time.';
    mathState.sceneIndex = currentScenes().length - 1;
  } else if (eventType === 'another_way_requested') {
    const tracks = lesson.demoTracks;
    const index = tracks.findIndex(track => track.representation === lesson.activeRepresentation);
    lesson.activeRepresentation = tracks[(index + 1) % tracks.length].representation;
    lesson.professor.state = 'explore';
    lesson.professor.lastMessage = 'Same mathematics, different window. Which view makes the relationship clearest?';
    mathState.sceneIndex = 0;
  } else if (eventType === 'lesson_paused') {
    mathState.paused = true;
    lesson.professor.state = 'paused';
    lesson.professor.lastMessage = 'The lesson is safely paused. Wonder waits without taking anything away.';
  } else if (eventType === 'lesson_resumed') {
    mathState.paused = false;
    lesson.professor.state = 'notice';
    lesson.professor.lastMessage = 'Welcome back. Begin with what you already noticed.';
  }
}

function currentScenes() {
  if (!mathState.lesson) return [];
  if (mathState.demo) {
    const track = mathState.lesson.demoTracks.find(item => item.representation === mathState.lesson.activeRepresentation);
    return (track?.scenes ?? []).filter(scene => accessLevel(scene.access) <= mathState.lesson.unlockLevel);
  }
  return mathState.lesson.scenes ?? [];
}

function renderLesson() {
  const lesson = mathState.lesson;
  if (!lesson) return;
  const scenes = currentScenes();
  mathState.sceneIndex = Math.max(0, Math.min(mathState.sceneIndex, Math.max(0, scenes.length - 1)));
  const scene = scenes[mathState.sceneIndex];
  byId('whiteboard-empty').hidden = Boolean(scene);
  byId('math-controls').hidden = !scene;
  byId('math-scene-title').textContent = scene?.title ?? lesson.title;
  byId('math-scene-narration').textContent = scene?.narration ?? lesson.learningGoal;
  byId('math-scene-status').textContent = `Scene ${scene ? mathState.sceneIndex + 1 : 0} of ${scenes.length} · Hint level ${lesson.unlockLevel}`;
  byId('cog-message').textContent = lesson.professor.lastMessage;
  byId('bubble-cog-message').textContent = lesson.professor.lastMessage;
  byId('math-pause').textContent = mathState.paused ? 'Resume' : 'Pause';
  const currentLabel = (lesson.availableRepresentations ?? []).find(item => item.representation === lesson.activeRepresentation)?.label ?? labelFor(lesson.activeRepresentation);
  byId('math-representation-label').textContent = `Obsidian HoloSlate · ${currentLabel}`;
  renderTrackSwitcher(lesson);
  renderProfessorExperience(lesson, scene);
  renderWhiteboard(scene);
  byId('math-previous').disabled = mathState.sceneIndex === 0;
  byId('math-next').disabled = mathState.sceneIndex >= scenes.length - 1;
}

function renderTrackSwitcher(lesson) {
  const host = byId('math-track-switcher');
  host.replaceChildren();
  for (const item of lesson.availableRepresentations ?? []) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'track-chip';
    button.textContent = item.label;
    button.title = item.whyUseful;
    button.setAttribute('aria-pressed', String(item.representation === lesson.activeRepresentation));
    button.addEventListener('click', () => {
      if (item.representation === lesson.activeRepresentation) return;
      if (mathState.demo) {
        lesson.activeRepresentation = item.representation;
        mathState.sceneIndex = 0;
        renderLesson();
      } else {
        lessonAction('another_way_requested');
      }
    });
    host.append(button);
  }
}

function renderWhiteboard(scene) {
  const svg = byId('math-whiteboard');
  svg.replaceChildren();
  const title = svgElement('title');
  title.id = 'math-whiteboard-title';
  title.textContent = scene?.title ?? 'Visual mathematics lesson';
  const description = svgElement('desc');
  description.id = 'math-whiteboard-description';
  description.textContent = scene?.altSummary ?? 'No scene selected.';
  svg.append(title, description, definitions());
  if (!scene) return;
  const group = svgElement('g', { class: 'scene-enter' });
  scene.nodes.forEach((node, index) => renderNode(group, node, index, scene.nodes.length));
  svg.append(group);
}

function renderNode(parent, node, index = 0, total = 1) {
  const b = scaleBox(node.box);
  const projectionClass = node.box.x + node.box.width / 2 < 42 ? 'projection-left' : node.box.x + node.box.width / 2 > 58 ? 'projection-right' : 'projection-center';
  const group = svgElement('g', { class: `math-node-${node.tone ?? 'primary'} ${projectionClass}`, 'aria-label': node.altText, role: 'img', style: `--projection-delay:${Math.min(360, index * Math.max(45, 280 / Math.max(1, total)))}ms` });
  switch (node.type) {
    case 'text':
      addWrappedText(group, node.text, b.x + b.width / 2, b.y + 28, Math.max(16, b.width / 22), node.role === 'title' ? 'math-svg-title' : 'math-svg-label', b.width);
      break;
    case 'equation':
      addWrappedText(group, node.expression, b.x + b.width / 2, b.y + b.height / 2, 34, 'math-svg-equation', b.width);
      break;
    case 'callout':
      group.append(svgElement('rect', { x: b.x, y: b.y, width: b.width, height: b.height, rx: 24, fill: 'var(--node2,#f2dcff)', opacity: .5, stroke: 'var(--node,#7451d6)', 'stroke-width': 2 }));
      addWrappedText(group, `${icon(node.icon)} ${node.text}`, b.x + b.width / 2, b.y + 28, 18, 'math-svg-label', b.width - 32);
      break;
    case 'counter-cloud': renderCounters(group, node, b); break;
    case 'number-line': renderNumberLine(group, node, b); break;
    case 'ten-frame': renderTenFrame(group, node, b); break;
    case 'measurement-beam': renderMeasurement(group, node, b); break;
    case 'fraction-strip': renderFraction(group, node, b); break;
    case 'equal-groups': renderGroups(group, node, b); break;
    case 'place-value-blocks': renderPlaceValue(group, node, b); break;
    case 'clock': renderClock(group, node, b); break;
    case 'coins': renderCoins(group, node, b); break;
    case 'shape': renderShape(group, node, b); break;
    case 'bar-chart': renderBarChart(group, node, b); break;
  }
  parent.append(group);
}

function renderCounters(group, node, b) {
  const columns = Math.min(10, Math.max(3, Math.ceil(Math.sqrt(node.count * 1.4))));
  const rows = Math.ceil(node.count / columns);
  const spacingX = b.width / columns;
  const spacingY = b.height / Math.max(1, rows);
  const radius = Math.min(24, spacingX * .27, spacingY * .28);
  for (let index = 0; index < node.count; index += 1) {
    const cx = b.x + spacingX * (index % columns + .5);
    const cy = b.y + spacingY * (Math.floor(index / columns) + .5);
    group.append(svgElement('circle', { cx, cy, r: radius, class: 'math-counter' }));
    const number = svgElement('text', { x: cx, y: cy + 6, 'text-anchor': 'middle', class: 'math-svg-label', 'font-size': 15, fill: '#fff' });
    number.textContent = String(index + 1);
    group.append(number);
  }
}

function renderNumberLine(group, node, b) {
  const y = b.y + b.height * .55;
  group.append(svgElement('line', { x1: b.x, y1: y, x2: b.x + b.width, y2: y, stroke: 'var(--node,#7451d6)', 'stroke-width': 7, 'stroke-linecap': 'round' }));
  const values = [];
  for (let value = node.start; value <= node.end; value += node.step) values.push(value);
  for (const value of values) {
    const x = b.x + ((value - node.start) / Math.max(1, node.end - node.start)) * b.width;
    group.append(svgElement('line', { x1: x, y1: y - 16, x2: x, y2: y + 16, stroke: '#4a416a', 'stroke-width': 3 }));
    const text = svgElement('text', { x, y: y + 43, 'text-anchor': 'middle', class: 'math-svg-label', 'font-size': 17 });
    text.textContent = node.missingValue === value ? '?' : String(value);
    group.append(text);
    if (node.highlightedValues.includes(value)) group.append(svgElement('circle', { cx: x, cy: y, r: 14, fill: 'var(--node2,#9b83ef)', stroke: '#fff', 'stroke-width': 4 }));
  }
}

function renderTenFrame(group, node, b) {
  const gap = 22;
  const frameCount = Math.max(1, Math.min(2, node.frameCount));
  const frameWidth = (b.width - gap * (frameCount - 1)) / frameCount;
  let counterIndex = 0;
  for (let frame = 0; frame < frameCount; frame += 1) {
    const frameX = b.x + frame * (frameWidth + gap);
    const cellWidth = frameWidth / 5;
    const cellHeight = b.height / 2;
    group.append(svgElement('rect', { x: frameX, y: b.y, width: frameWidth, height: b.height, rx: 18, fill: '#fff', stroke: 'var(--node,#7451d6)', 'stroke-width': 5 }));
    for (let cell = 0; cell < 10; cell += 1) {
      const column = cell % 5;
      const row = Math.floor(cell / 5);
      const x = frameX + column * cellWidth;
      const y = b.y + row * cellHeight;
      group.append(svgElement('rect', { x, y, width: cellWidth, height: cellHeight, fill: 'none', stroke: '#a9a2bc', 'stroke-width': 1.5 }));
      if (counterIndex < node.count) {
        const firstGroup = node.groupedAt === undefined || counterIndex < node.groupedAt;
        group.append(svgElement('circle', {
          cx: x + cellWidth / 2, cy: y + cellHeight / 2,
          r: Math.min(cellWidth, cellHeight) * .28,
          fill: firstGroup ? 'var(--node,#7451d6)' : 'var(--node2,#ef72b8)',
          stroke: '#fff', 'stroke-width': 3, filter: 'url(#softShadow)'
        }));
      }
      counterIndex += 1;
    }
  }
}

function renderMeasurement(group, node, b) {
  if (node.mode === 'convert') {
    const quantity = node.quantities[0];
    const rulerY = b.y + b.height * .48;
    group.append(svgElement('rect', { x: b.x, y: rulerY - 22, width: b.width, height: 44, rx: 14, fill: '#fff', stroke: 'var(--node,#2dbdcc)', 'stroke-width': 4 }));
    const divisions = Math.max(2, Math.min(20, Math.round(node.unitScale ?? 10)));
    for (let index = 0; index <= divisions; index += 1) {
      const x = b.x + (index / divisions) * b.width;
      const height = index % 5 === 0 ? 28 : 16;
      group.append(svgElement('line', { x1: x, y1: rulerY - 22, x2: x, y2: rulerY - 22 + height, stroke: '#514768', 'stroke-width': index % 5 === 0 ? 3 : 1.5 }));
    }
    addWrappedText(group, `${quantity.displayValue} ${quantity.unitLabel}`, b.x + b.width / 2, b.y + 28, 28, 'math-svg-equation', b.width);
    addWrappedText(group, `Each ${quantity.unitLabel} is partitioned into ${node.unitScale} ${node.targetUnitLabel}`, b.x + b.width / 2, b.y + b.height - 12, 17, 'math-svg-label', b.width - 30);
    return;
  }

  const rows = Math.max(1, node.quantities.length);
  const rowHeight = b.height / rows;
  node.quantities.forEach((quantity, index) => {
    const y = b.y + index * rowHeight + rowHeight * .22;
    const width = Math.max(10, b.width * Math.max(.05, Math.min(1, quantity.normalizedLength)));
    group.append(svgElement('rect', { x: b.x, y, width, height: rowHeight * .36, rx: 16, fill: index === 0 ? 'var(--node,#2dbdcc)' : 'var(--node2,#7ce6ea)', opacity: .78, stroke: '#fff', 'stroke-width': 3 }));
    const label = svgElement('text', { x: b.x + 10, y: y - 8, class: 'math-svg-label', 'font-size': 17 });
    label.textContent = `${quantity.label}: ${quantity.displayValue} ${quantity.unitLabel}`;
    group.append(label);
  });
}

function renderFraction(group, node, b) {
  const width = b.width / node.denominator;
  for (let index = 0; index < node.denominator; index += 1) {
    const selected = index < node.numerator;
    group.append(svgElement('rect', { x: b.x + index * width, y: b.y + b.height * .18, width, height: b.height * .55, fill: selected ? 'var(--node,#ef72b8)' : '#fff', stroke: '#514768', 'stroke-width': 2 }));
  }
  const text = svgElement('text', { x: b.x + b.width / 2, y: b.y + b.height, 'text-anchor': 'middle', class: 'math-svg-equation', 'font-size': 28 });
  text.textContent = node.labelled ? `${node.numerator}/${node.denominator}` : `${node.numerator} selected of ${node.denominator}`;
  group.append(text);
}

function renderGroups(group, node, b) {
  const cols = node.layout === 'array' ? node.groups : Math.ceil(Math.sqrt(node.groups));
  const rows = Math.ceil(node.groups / cols);
  const cellW = b.width / cols;
  const cellH = b.height / rows;
  for (let g = 0; g < node.groups; g += 1) {
    const gx = b.x + (g % cols) * cellW + 7;
    const gy = b.y + Math.floor(g / cols) * cellH + 7;
    group.append(svgElement('rect', { x: gx, y: gy, width: cellW - 14, height: cellH - 14, rx: node.layout === 'array' ? 10 : 30, fill: 'var(--node2,#7ce6ea)', opacity: .25, stroke: 'var(--node,#2dbdcc)', 'stroke-width': 2 }));
    const itemCols = Math.ceil(Math.sqrt(node.itemsPerGroup));
    for (let item = 0; item < node.itemsPerGroup; item += 1) {
      const cx = gx + (item % itemCols + .5) * ((cellW - 14) / itemCols);
      const cy = gy + (Math.floor(item / itemCols) + .65) * ((cellH - 14) / Math.ceil(node.itemsPerGroup / itemCols));
      group.append(svgElement('circle', { cx, cy, r: Math.min(12, cellW / 14, cellH / 12), class: 'math-counter' }));
    }
  }
}

function renderPlaceValue(group, node, b) {
  const columnW = b.width / 3;
  const data = [['Hundreds', node.hundreds, 'hundreds'], ['Tens', node.tens, 'tens'], ['Ones', node.ones, 'ones']];
  data.forEach(([label, count, key], index) => {
    const x = b.x + index * columnW;
    const highlighted = node.highlightedPlace === key;
    group.append(svgElement('rect', { x: x + 5, y: b.y, width: columnW - 10, height: b.height, rx: 18, fill: highlighted ? 'var(--node2,#9b83ef)' : '#fff', opacity: highlighted ? .4 : .7, stroke: highlighted ? 'var(--node,#7451d6)' : '#bcb4ce', 'stroke-width': highlighted ? 4 : 2 }));
    const heading = svgElement('text', { x: x + columnW / 2, y: b.y + 28, 'text-anchor': 'middle', class: 'math-svg-label', 'font-size': 17 }); heading.textContent = label; group.append(heading);
    for (let item = 0; item < count; item += 1) group.append(svgElement('rect', { x: x + 20 + (item % 3) * 24, y: b.y + 48 + Math.floor(item / 3) * 24, width: 18, height: 18, rx: 4, fill: 'var(--node,#7451d6)' }));
    const value = svgElement('text', { x: x + columnW / 2, y: b.y + b.height - 15, 'text-anchor': 'middle', class: 'math-svg-equation', 'font-size': 25 }); value.textContent = String(count); group.append(value);
  });
}

function renderClock(group, node, b) {
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2, r = Math.min(b.width, b.height) * .43;
  group.append(svgElement('circle', { cx, cy, r, fill: '#fff', stroke: 'var(--node,#7451d6)', 'stroke-width': 6 }));
  for (let number = 1; number <= 12; number += 1) {
    const angle = number * Math.PI / 6 - Math.PI / 2;
    const text = svgElement('text', { x: cx + Math.cos(angle) * r * .78, y: cy + Math.sin(angle) * r * .78 + 6, 'text-anchor': 'middle', class: 'math-svg-label', 'font-size': 18 }); text.textContent = String(number); group.append(text);
  }
  const minuteAngle = node.minute * Math.PI / 30 - Math.PI / 2;
  const hourAngle = ((node.hour % 12) + node.minute / 60) * Math.PI / 6 - Math.PI / 2;
  group.append(svgElement('line', { x1: cx, y1: cy, x2: cx + Math.cos(hourAngle) * r * .48, y2: cy + Math.sin(hourAngle) * r * .48, stroke: '#302943', 'stroke-width': 10, 'stroke-linecap': 'round' }));
  group.append(svgElement('line', { x1: cx, y1: cy, x2: cx + Math.cos(minuteAngle) * r * .68, y2: cy + Math.sin(minuteAngle) * r * .68, stroke: 'var(--node,#7451d6)', 'stroke-width': 6, 'stroke-linecap': 'round' }));
  group.append(svgElement('circle', { cx, cy, r: 9, fill: '#302943' }));
}

function renderCoins(group, node, b) {
  const spacing = b.width / Math.max(1, node.values.length);
  node.values.forEach((value, index) => {
    const cx = b.x + spacing * (index + .5), cy = b.y + b.height / 2;
    const r = Math.min(46, spacing * .34, b.height * .3);
    group.append(svgElement('circle', { cx, cy, r, fill: 'url(#coinGradient)', stroke: '#a76d22', 'stroke-width': 3 }));
    const text = svgElement('text', { x: cx, y: cy + 8, 'text-anchor': 'middle', class: 'math-svg-equation', 'font-size': Math.min(25, r * .65) }); text.textContent = `${value}¢`; group.append(text);
  });
}

function renderShape(group, node, b) {
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  let shape;
  if (node.shapeId === 'circle') shape = svgElement('circle', { cx, cy, r: Math.min(b.width, b.height) * .37 });
  else if (node.shapeId === 'rectangle' || node.shapeId === 'square') {
    const width = node.shapeId === 'square' ? Math.min(b.width, b.height) * .7 : b.width * .75;
    const height = node.shapeId === 'square' ? width : b.height * .55;
    shape = svgElement('rect', { x: cx - width / 2, y: cy - height / 2, width, height, rx: 8 });
  } else {
    const sides = { triangle: 3, pentagon: 5, hexagon: 6 }[node.shapeId] ?? 4;
    const radius = Math.min(b.width, b.height) * .38;
    const points = Array.from({ length: sides }, (_, index) => {
      const angle = index * Math.PI * 2 / sides - Math.PI / 2;
      return `${cx + Math.cos(angle) * radius},${cy + Math.sin(angle) * radius}`;
    }).join(' ');
    shape = svgElement('polygon', { points });
  }
  shape.setAttribute('fill', 'var(--node2,#7ce6ea)'); shape.setAttribute('fill-opacity', '.45'); shape.setAttribute('stroke', 'var(--node,#2dbdcc)'); shape.setAttribute('stroke-width', '6'); group.append(shape);
  if (node.measurements) addWrappedText(group, Object.entries(node.measurements).map(([key, value]) => `${key}: ${value}`).join(' · '), cx, b.y + b.height - 10, 18, 'math-svg-label', b.width);
}

function renderBarChart(group, node, b) {
  const max = Math.max(1, ...node.categories.map(item => item.value));
  const slot = b.width / node.categories.length;
  node.categories.forEach((item, index) => {
    const height = (item.value / max) * b.height * .68;
    const x = b.x + index * slot + slot * .18;
    const y = b.y + b.height * .76 - height;
    group.append(svgElement('rect', { x, y, width: slot * .64, height, rx: 8, fill: 'var(--node,#7451d6)' }));
    const value = svgElement('text', { x: x + slot * .32, y: y - 8, 'text-anchor': 'middle', class: 'math-svg-label', 'font-size': 16 }); value.textContent = String(item.value); group.append(value);
    const label = svgElement('text', { x: x + slot * .32, y: b.y + b.height * .84, 'text-anchor': 'middle', class: 'math-svg-label', 'font-size': 14 }); label.textContent = item.label; group.append(label);
  });
}

function definitions() {
  const defs = svgElement('defs');
  const filter = svgElement('filter', { id: 'softShadow', x: '-30%', y: '-30%', width: '160%', height: '160%' });
  filter.append(svgElement('feDropShadow', { dx: 0, dy: 5, stdDeviation: 5, 'flood-color': '#45366f', 'flood-opacity': .23 }));
  const holoGlow = svgElement('filter', { id: 'holoGlow', x: '-70%', y: '-70%', width: '240%', height: '240%' });
  holoGlow.append(svgElement('feDropShadow', { dx: 0, dy: 0, stdDeviation: 7, 'flood-color': '#69efff', 'flood-opacity': .72 }));
  holoGlow.append(svgElement('feDropShadow', { dx: 0, dy: 5, stdDeviation: 5, 'flood-color': '#4d3f99', 'flood-opacity': .45 }));
  const gradient = svgElement('linearGradient', { id: 'coinGradient', x1: 0, y1: 0, x2: 1, y2: 1 });
  gradient.append(svgElement('stop', { offset: 0, 'stop-color': '#fff2a6' }), svgElement('stop', { offset: .5, 'stop-color': '#e7b04b' }), svgElement('stop', { offset: 1, 'stop-color': '#b96f22' }));
  defs.append(filter, holoGlow, gradient);
  return defs;
}

function addWrappedText(group, content, x, y, fontSize, className, maximumWidth) {
  const text = svgElement('text', { x, y, 'text-anchor': 'middle', class: className, 'font-size': fontSize });
  const words = String(content).split(/\s+/);
  const lineLength = Math.max(12, Math.floor(maximumWidth / (fontSize * .58)));
  let line = '', lines = [];
  for (const word of words) {
    if (`${line} ${word}`.trim().length > lineLength && line) { lines.push(line); line = word; } else line = `${line} ${word}`.trim();
  }
  if (line) lines.push(line);
  lines.slice(0, 5).forEach((value, index) => {
    const span = svgElement('tspan', { x, dy: index === 0 ? 0 : fontSize * 1.3 });
    span.textContent = value;
    text.append(span);
  });
  group.append(text);
}

function svgElement(name, attributes = {}) {
  const element = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  return element;
}

function scaleBox(box) { return { x: box.x * 10, y: box.y * 6.2, width: box.width * 10, height: box.height * 6.2 }; }
function accessLevel(access) { return ({ initial: 0, hint_1: 1, hint_2: 2, worked_solution: 3 })[access] ?? 0; }
function icon(value) { return ({ notice: '◎', question: '?', idea: '✦', celebrate: '★' })[value] ?? '✦'; }
function labelFor(value) { return String(value ?? 'visual').replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase()); }


const PROFESSOR_OBJECTS = {
  counters: { key: 'number-gears', symbol: '⚙', name: 'Number Gears', gesture: 'group' },
  ten_frame: { key: 'numerium-compass', symbol: '✦', name: 'Numerium Core Compass', gesture: 'group' },
  number_line: { key: 'measure-beam', symbol: '↗', name: 'Measure Beam', gesture: 'measure' },
  equal_groups: { key: 'equation-rings', symbol: '◎', name: 'Equation Rings', gesture: 'group' },
  array: { key: 'graph-loom', symbol: '▦', name: 'Graph Loom', gesture: 'group' },
  place_value_blocks: { key: 'place-value-forge', symbol: '▥', name: 'Place-Value Forge', gesture: 'point' },
  fraction_bar: { key: 'fraction-splitter', symbol: '½', name: 'Fraction Splitter', gesture: 'group' },
  clock: { key: 'time-dial', symbol: '◷', name: 'Chrono Time Dial', gesture: 'measure' },
  coins: { key: 'value-lens', symbol: '¤', name: 'Value Lens', gesture: 'point' },
  measurement: { key: 'measure-beam', symbol: '↔', name: 'Precision Measure Beam', gesture: 'measure' },
  shape_lab: { key: 'shape-prism', symbol: '⬡', name: 'Shape Prism', gesture: 'point' },
  bar_chart: { key: 'graph-loom', symbol: '▥', name: 'Graph Loom', gesture: 'measure' },
  symbolic: { key: 'equation-rings', symbol: '∑', name: 'Equation Rings', gesture: 'point' }
};

function renderProfessorExperience(lesson, scene) {
  const state = lesson.professor?.state ?? 'notice';
  const representation = lesson.activeRepresentation ?? 'symbolic';
  const object = PROFESSOR_OBJECTS[representation] ?? PROFESSOR_OBJECTS.symbolic;
  const stage = byId('professor-stage');
  const dialogue = byId('cog-dialogue');
  const holoslate = byId('math-holoslate');
  stage.dataset.professorState = state;
  stage.dataset.gesture = state === 'paused' ? 'pause' : state === 'welcome' ? 'greet' : state === 'hinting' ? 'point' : state === 'celebrate' || state === 'complete' ? 'greet' : object.gesture;
  dialogue.dataset.dialogueState = state;
  holoslate.dataset.representation = representation;
  byId('dialogue-state-label').textContent = labelFor(state);
  byId('professor-object-name').textContent = object.name;
  for (const dock of document.querySelectorAll('.professor-object-dock')) {
    dock.dataset.object = object.key;
    const symbol = dock.querySelector('.professor-object-symbol');
    if (symbol) symbol.textContent = object.symbol;
  }
  byId('bubble-object').textContent = object.symbol;
  byId('math-professor-bubble').dataset.gesture = stage.dataset.gesture;
  if (scene?.professorCue || lesson.professor?.lastMessage) speakProfessorMessage(lesson.professor.lastMessage ?? scene.professorCue);
}

function speakProfessorMessage(message, force = false) {
  if (!message || (!force && message === mathState.lastSpokenMessage)) return;
  mathState.lastSpokenMessage = message;
  clearTimeout(mathState.speechTimer);
  const avatars = [byId('professor-cog-primary'), byId('math-professor-bubble')].filter(Boolean);
  avatars.forEach(element => element.classList.add('is-speaking'));
  byId('lip-sync-status').textContent = 'Estimated word-timed lip movement';
  const duration = Math.max(900, Math.min(6500, message.split(/\s+/).length * 260));
  mathState.speechTimer = setTimeout(() => {
    avatars.forEach(element => element.classList.remove('is-speaking'));
    byId('lip-sync-status').textContent = 'Visual speech ready';
  }, duration);
}

async function toggleMathFullscreen() {
  const workshop = byId('visual-workshop');
  const active = document.fullscreenElement || document.webkitFullscreenElement;
  try {
    if (active) {
      if (document.exitFullscreen) await document.exitFullscreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
    } else if (workshop.requestFullscreen) {
      await workshop.requestFullscreen();
    } else if (workshop.webkitRequestFullscreen) {
      workshop.webkitRequestFullscreen();
    } else {
      mathState.fullscreenFallback = !mathState.fullscreenFallback;
      workshop.classList.toggle('fullscreen-fallback', mathState.fullscreenFallback);
      document.body.classList.toggle('math-fullscreen-fallback', mathState.fullscreenFallback);
      syncFullscreenState();
    }
  } catch {
    mathState.fullscreenFallback = !mathState.fullscreenFallback;
    workshop.classList.toggle('fullscreen-fallback', mathState.fullscreenFallback);
    document.body.classList.toggle('math-fullscreen-fallback', mathState.fullscreenFallback);
    syncFullscreenState();
  }
}

function syncFullscreenState() {
  const active = Boolean(document.fullscreenElement || document.webkitFullscreenElement || mathState.fullscreenFallback);
  const button = byId('math-fullscreen');
  button.setAttribute('aria-pressed', String(active));
  button.textContent = active ? '↙ Exit full screen' : '⛶ Full screen';
  byId('math-professor-bubble').setAttribute('aria-expanded', String(active));
}

async function request(url, options = {}) {
  const response = await fetch(url, { credentials: 'include', headers: { 'content-type': 'application/json', ...(options.headers ?? {}) }, ...options });
  const value = await response.json().catch(() => ({ error: { message: 'The server returned an unreadable response.' } }));
  if (!response.ok) throw new Error(value.error?.message ?? 'The visual lesson request failed safely.');
  return value;
}

function announce(message) {
  byId('cog-message').textContent = message;
  byId('bubble-cog-message').textContent = message;
  byId('math-scene-narration').textContent = message;
  speakProfessorMessage(message);
}

function node(type, id, box, extra = {}) { return { type, id, box, tone: 'primary', altText: extra.altText ?? '', ...extra }; }
function scene(id, sequence, title, narration, access, nodes, altSummary) { return { sceneId: id, sequence, title, narration, professorCue: narration, access, nodes, interaction: { type: 'inspect', prompt: narration }, altSummary, reducedMotionSafe: true }; }

function demoLesson() {
  const counterTracks = [
    scene('demo-counter-intro', 0, 'A counter constellation', 'Seven violet counters and five pink counters are waiting to be combined.', 'initial', [
      node('text', 'title', { x: 8, y: 8, width: 84, height: 12 }, { text: '7 + 5', role: 'title', tone: 'primary', altText: 'Seven plus five.' }),
      node('counter-cloud', 'seven', { x: 8, y: 24, width: 42, height: 54 }, { count: 7, groups: [], objectName: 'violet counters', tone: 'primary', altText: 'Seven counters in the first collection.' }),
      node('counter-cloud', 'five', { x: 54, y: 24, width: 38, height: 54 }, { count: 5, groups: [], objectName: 'pink counters', tone: 'accent', altText: 'Five counters in the second collection.' })
    ], 'Two visible collections: seven counters and five counters.'),
    scene('demo-counter-build', 1, 'Make a friendly ten', 'Move three of the five counters beside seven. Seven and three make ten.', 'hint_1', [
      node('counter-cloud', 'ten', { x: 8, y: 18, width: 62, height: 55 }, { count: 10, groups: [7, 3], objectName: 'counters', tone: 'primary', altText: 'Ten counters formed by combining seven and three.' }),
      node('counter-cloud', 'two-left', { x: 74, y: 26, width: 18, height: 38 }, { count: 2, groups: [], objectName: 'remaining counters', tone: 'accent', altText: 'Two counters remain.' }),
      node('callout', 'make-ten', { x: 20, y: 78, width: 60, height: 14 }, { text: '7 + 3 makes 10. Two are still waiting.', icon: 'idea', tone: 'accent', altText: 'Seven plus three makes ten, with two remaining.' })
    ], 'Ten counters are grouped together and two remain.'),
    scene('demo-counter-equation', 2, 'Connect picture and equation', 'The picture has become ten and two.', 'hint_2', [
      node('equation', 'equation-one', { x: 10, y: 24, width: 80, height: 22 }, { expression: '7 + 5 = 10 + 2', reveal: 'on_request', tone: 'ink', altText: 'Seven plus five is the same as ten plus two.' }),
      node('counter-cloud', 'twelve', { x: 18, y: 50, width: 64, height: 38 }, { count: 12, groups: [10, 2], objectName: 'counters', tone: 'secondary', altText: 'Twelve counters arranged as ten and two.' })
    ], 'The counter arrangement represents ten plus two.'),
    scene('demo-counter-answer', 3, 'The structure reveals the total', 'Ten and two more make twelve.', 'worked_solution', [
      node('equation', 'answer', { x: 10, y: 27, width: 80, height: 28 }, { expression: '10 + 2 = 12', reveal: 'after_attempt', tone: 'ink', altText: 'Ten plus two equals twelve.' }),
      node('callout', 'celebrate', { x: 22, y: 63, width: 56, height: 18 }, { text: 'You used make-ten thinking.', icon: 'celebrate', tone: 'success', altText: 'You used the make-ten strategy.' })
    ], 'Ten plus two equals twelve.')
  ];
  const numberLineTracks = [
    scene('demo-line-intro', 0, 'A number-line journey', 'Begin at seven. Addition means moving forward.', 'initial', [
      node('number-line', 'line-one', { x: 7, y: 25, width: 86, height: 50 }, { start: 0, end: 14, step: 1, highlightedValues: [7], tone: 'secondary', altText: 'A number line from zero to fourteen with seven highlighted.' }),
      node('callout', 'line-note', { x: 22, y: 8, width: 56, height: 14 }, { text: 'Start at 7', icon: 'notice', tone: 'accent', altText: 'Start at seven.' })
    ], 'A number line from zero to fourteen, starting at seven.'),
    scene('demo-line-five', 1, 'Jump five spaces', 'Count five forward jumps: eight, nine, ten, eleven, twelve.', 'hint_1', [
      node('number-line', 'line-two', { x: 7, y: 25, width: 86, height: 50 }, { start: 0, end: 14, step: 1, highlightedValues: [7, 8, 9, 10, 11, 12], tone: 'secondary', altText: 'A number line showing five forward steps from seven to twelve.' })
    ], 'Five forward steps lead from seven to twelve.'),
    scene('demo-line-ten', 2, 'Pause at ten', 'The third jump lands on ten. Two more jumps remain.', 'hint_2', [
      node('number-line', 'line-three', { x: 7, y: 24, width: 86, height: 50 }, { start: 0, end: 14, step: 1, highlightedValues: [7, 10, 12], tone: 'primary', altText: 'Seven, ten, and twelve are highlighted on a number line.' }),
      node('equation', 'line-equation', { x: 20, y: 75, width: 60, height: 15 }, { expression: '7 + 3 + 2', reveal: 'on_request', tone: 'ink', altText: 'Seven plus three plus two.' })
    ], 'The journey is split into three jumps to ten and two more to twelve.'),
    scene('demo-line-answer', 3, 'Arrive at twelve', 'Five forward moves from seven land on twelve.', 'worked_solution', [
      node('equation', 'line-answer', { x: 12, y: 30, width: 76, height: 30 }, { expression: '7 + 5 = 12', reveal: 'after_attempt', tone: 'ink', altText: 'Seven plus five equals twelve.' })
    ], 'The endpoint is twelve.')
  ];
  const frameTracks = [
    scene('demo-frame-intro', 0, 'A ten-frame window', 'A full frame helps your eyes recognize ten without recounting everything.', 'initial', [
      node('ten-frame', 'frame-seven', { x: 8, y: 22, width: 40, height: 55 }, { count: 7, frameCapacity: 10, frameCount: 1, groupedAt: 7, tone: 'primary', altText: 'A ten frame holding seven counters.' }),
      node('ten-frame', 'frame-five', { x: 52, y: 22, width: 40, height: 55 }, { count: 5, frameCapacity: 10, frameCount: 1, groupedAt: 5, tone: 'accent', altText: 'A second ten frame holding five counters.' })
    ], 'Two arrays show seven and five.'),
    scene('demo-frame-fill', 1, 'Fill the first frame', 'Three counters fill the first group to ten, leaving two.', 'hint_1', [
      node('ten-frame', 'frame-ten', { x: 10, y: 18, width: 56, height: 58 }, { count: 10, frameCapacity: 10, frameCount: 1, groupedAt: 7, tone: 'primary', altText: 'A full ten frame, with seven original counters and three moved counters.' }),
      node('counter-cloud', 'frame-two', { x: 72, y: 30, width: 18, height: 32 }, { count: 2, groups: [], objectName: 'counters', tone: 'accent', altText: 'Two counters remain.' })
    ], 'A complete group of ten and two extra counters.'),
    scene('demo-frame-bridge', 2, 'Bridge through ten', 'The visual structure is ten plus two.', 'hint_2', [
      node('equation', 'frame-bridge', { x: 15, y: 28, width: 70, height: 25 }, { expression: '7 + 5 → 10 + 2', reveal: 'on_request', tone: 'ink', altText: 'Seven plus five is reorganized as ten plus two.' }),
      node('callout', 'frame-clue', { x: 20, y: 63, width: 60, height: 18 }, { text: 'Reorganizing does not change the total.', icon: 'idea', tone: 'accent', altText: 'Reorganizing the counters does not change their total.' })
    ], 'The same total is reorganized into ten and two.'),
    scene('demo-frame-answer', 3, 'Read the full structure', 'One full ten and two more make twelve.', 'worked_solution', [
      node('equation', 'frame-answer', { x: 12, y: 27, width: 76, height: 28 }, { expression: '10 + 2 = 12', reveal: 'after_attempt', tone: 'ink', altText: 'Ten plus two equals twelve.' })
    ], 'One ten and two ones represent twelve.')
  ];
  const tracks = [
    { representation: 'counters', label: 'Counter Constellation', whyUseful: 'Makes both quantities touchable and countable.', scenes: counterTracks },
    { representation: 'number_line', label: 'Number-Line Trail', whyUseful: 'Turns addition into visible movement.', scenes: numberLineTracks },
    { representation: 'ten_frame', label: 'Ten-Frame Window', whyUseful: 'Makes the structure of ten immediately visible.', scenes: frameTracks }
  ];
  return {
    lessonId: 'demo_visual_7_plus_5', childId: 'demo_child', problemId: 'demo_problem', problemSetId: 'demo_set',
    conceptId: 'WE-MATH-ADD-WITHIN-20', ageBand: '6-7', difficulty: 4, title: 'Add within 20',
    learningGoal: 'See seven plus five through multiple equivalent visual structures.', activeRepresentation: 'counters',
    availableRepresentations: tracks.map(({ representation, label, whyUseful }) => ({ representation, label, whyUseful })),
    demoTracks: tracks, unlockLevel: 0, compilerVersion: 'math-teaching-demo-1.0.0', contentHash: 'demo',
    professor: { state: 'welcome', hintLevel: 0, attemptsObserved: 0, lastMessage: 'Hello, explorer. Let’s make 7 + 5 visible in three different ways.', suggestedAction: 'observe', messageVersion: 'professor-cog-demo-1.0.0' }
  };
}
