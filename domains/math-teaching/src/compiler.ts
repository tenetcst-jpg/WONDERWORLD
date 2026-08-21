import { createHash } from 'node:crypto';
import { Rational, UNIT_DEFINITIONS, getMathConcept, type GeneratedMathProblem, type MathUnitId, type MathVisualModel, type RationalValue } from '@wonder/domain-math-kernel';
import { explanationStrategies } from './explanations.js';
import { createProfessorCogSession } from './professor-cog.js';
import type {
  CompileLessonInput,
  MathTeachingLesson,
  SceneAccess,
  TeachingRepresentation,
  TeachingTrack,
  WhiteboardNode,
  WhiteboardScene
} from './types.js';

export const MATH_TEACHING_COMPILER_VERSION = 'math-teaching-1.0.0';

export function compileMathTeachingLesson(input: CompileLessonInput): MathTeachingLesson {
  const concept = getMathConcept(input.problem.conceptId);
  const representationChoices = chooseRepresentations(input.problem, input.requestedRepresentation, input.adaptationPreference);
  const tracks = representationChoices.map(representation => compileTrack(input.problem, representation));
  const activeRepresentation = tracks[0]?.representation ?? 'symbolic';
  const base = {
    lessonId: input.lessonId,
    childId: input.childId,
    problemId: input.problem.problemId,
    problemSetId: input.problemSetId,
    conceptId: input.problem.conceptId,
    ageBand: input.problem.ageBand,
    difficulty: input.problem.difficulty,
    title: concept.title,
    learningGoal: concept.description,
    activeRepresentation,
    tracks,
    professor: createProfessorCogSession(),
    unlockLevel: 0 as const,
    compilerVersion: MATH_TEACHING_COMPILER_VERSION
  };
  return {
    ...base,
    contentHash: hashLesson(base)
  };
}

export function chooseRepresentations(
  problem: GeneratedMathProblem,
  requested?: TeachingRepresentation,
  adaptationPreference: 'default' | 'visual' | 'symbolic' | 'real_world' = 'default'
): TeachingRepresentation[] {
  const inferred = problem.visualModels.map(modelRepresentation);
  const strategies = explanationStrategies(problem).map(strategy => strategy.representation);
  const derived = deriveRepresentations(problem);
  const ordered = [
    ...(requested ? [requested] : []),
    ...(adaptationPreference === 'symbolic' ? ['symbolic' as const] : []),
    ...inferred,
    ...strategies,
    ...derived,
    'symbolic' as const
  ];
  return [...new Set(ordered)].slice(0, 3);
}

function compileTrack(problem: GeneratedMathProblem, representation: TeachingRepresentation): TeachingTrack {
  const source = sourceFor(problem, representation);
  const intro = scene(
    problem,
    representation,
    0,
    'See the idea',
    'Look closely before calculating. What do you notice?',
    'What do you notice first? There is no rush.',
    'initial',
    [
      textNode('intro-title', 6, 7, 88, 13, titleFor(representation), 'title', 'primary'),
      calloutNode('intro-callout', 12, 28, 76, 52, 'Find what stays the same and what changes.', 'notice')
    ],
    { type: 'predict', prompt: 'What do you think the picture is showing?' },
    `Introduction to ${titleFor(representation)}.`
  );

  const concrete = scene(
    problem,
    representation,
    1,
    'Build the picture',
    concreteNarration(problem, representation),
    'Let the picture carry part of the thinking.',
    'initial',
    nodesForModel(source, problem, representation),
    interactionFor(source, problem),
    altForModel(source, problem, representation)
  );

  const hintOne = scene(
    problem,
    representation,
    2,
    'Notice one useful relationship',
    firstHint(problem),
    'Tiny clue: look for what stays the same.',
    'hint_1',
    [
      ...nodesForModel(source, problem, representation),
      calloutNode('hint-one', 10, 72, 80, 18, firstHint(problem), 'idea')
    ],
    { type: 'inspect', prompt: 'Point to the part of the picture that supports the clue.' },
    `${altForModel(source, problem, representation)} ${firstHint(problem)}`
  );

  const hintTwo = scene(
    problem,
    representation,
    3,
    'Take one small step',
    secondHint(problem),
    'Bigger clue: split the thinking into visible parts.',
    'hint_2',
    [
      equationNode('prompt-equation', 8, 8, 84, 18, promptAsEquation(problem), 'on_request'),
      ...nodesForModel(source, problem, representation),
      calloutNode('hint-two', 10, 75, 80, 16, secondHint(problem), 'question')
    ],
    { type: 'predict', prompt: 'What should the next small step be?' },
    `${secondHint(problem)} The final answer is still hidden.`
  );

  const workedScenes = problem.workedSolution.slice(0, 3).map((step, index) =>
    scene(
      problem,
      representation,
      4 + index,
      `Worked step ${index + 1}`,
      step.explanation,
      index === problem.workedSolution.length - 1
        ? 'Connect the final step back to the picture.'
        : 'One step only. Keep the reason visible.',
      'worked_solution',
      [
        textNode(`worked-text-${index}`, 7, 7, 86, 20, step.explanation, 'instruction', 'ink'),
        ...(step.visualHint ? nodesForModel(step.visualHint, problem, representation) : nodesForModel(source, problem, representation)),
        ...(step.result ? [equationNode(`worked-result-${index}`, 15, 76, 70, 16, formatRational(step.result), 'after_attempt')] : [])
      ],
      { type: 'inspect', prompt: 'Explain why this step is allowed.' },
      step.explanation
    )
  );

  return {
    representation,
    label: titleFor(representation),
    whyUseful: whyUseful(representation),
    scenes: [intro, concrete, hintOne, hintTwo, ...workedScenes].slice(0, 8)
  };
}

function scene(
  problem: GeneratedMathProblem,
  representation: TeachingRepresentation,
  sequence: number,
  title: string,
  narration: string,
  professorCue: string,
  access: SceneAccess,
  nodes: WhiteboardNode[],
  interaction: WhiteboardScene['interaction'],
  altSummary: string
): WhiteboardScene {
  return {
    sceneId: deterministicId(`${problem.problemId}:${representation}:${sequence}:${access}`),
    sequence,
    title,
    narration,
    professorCue,
    access,
    nodes: nodes.slice(0, 160),
    interaction,
    altSummary,
    reducedMotionSafe: true
  };
}

function sourceFor(problem: GeneratedMathProblem, representation: TeachingRepresentation): MathVisualModel | undefined {
  const direct = problem.visualModels.find(model => modelRepresentation(model) === representation);
  if (direct) return direct;
  const metadata = problem.metadata;
  if (representation === 'number_line') {
    const operands = (metadata.operands ?? []).map(value => Number(value.numerator) / Number(value.denominator));
    const maximum = Math.max(10, ...operands.map(Math.abs));
    return { type: 'number-line', start: 0, end: Math.ceil(maximum + 4), step: 1, highlightedValues: operands.filter(Number.isFinite) };
  }
  if ((representation === 'equal_groups' || representation === 'array') && metadata.operands?.length) {
    const left = Number(metadata.operands[0]?.numerator ?? '2');
    const right = Number(metadata.operands[1]?.numerator ?? '2');
    return { type: 'equal-groups', groups: clamp(left, 1, 12), itemsPerGroup: clamp(right, 1, 12), objectName: 'counters' };
  }
  if (representation === 'counters' || representation === 'ten_frame') {
    const operands = metadata.operands ?? [];
    const count = operands.reduce((sum, value) => sum + Math.abs(Number(value.numerator) / Number(value.denominator)), 0);
    return { type: 'object-group', objectName: 'counters', count: clamp(Math.round(count || 6), 1, 24) };
  }
  return problem.visualModels[0];
}

function nodesForModel(
  model: MathVisualModel | undefined,
  problem: GeneratedMathProblem,
  representation: TeachingRepresentation
): WhiteboardNode[] {
  if (representation === 'measurement') return [measurementNode(problem)];
  if (!model) {
    return [equationNode('symbolic-main', 10, 28, 80, 34, promptAsEquation(problem), 'always')];
  }
  switch (model.type) {
    case 'object-group':
      if (representation === 'ten_frame') {
        const count = clamp(model.count, 0, 20);
        return [{
          type: 'ten-frame', id: 'ten-frame', box: box(8, 18, 84, 60), count,
          frameCapacity: 10, frameCount: count > 10 ? 2 : 1,
          ...(model.groups?.[0] !== undefined ? { groupedAt: clamp(model.groups[0], 0, count) } : {}),
          tone: 'primary', altText: `${count} counters arranged in ${count > 10 ? 'two ten frames' : 'one ten frame'}.`
        }];
      }
      return [{
        type: 'counter-cloud', id: 'counter-cloud', box: box(8, 18, 84, 60), count: model.count,
        groups: model.groups ?? [], objectName: model.objectName, tone: 'primary',
        altText: `${model.count} ${model.objectName}, arranged for one-to-one counting.`
      }];
    case 'number-line':
      return [{
        type: 'number-line', id: 'number-line', box: box(6, 24, 88, 50), start: model.start, end: model.end,
        step: model.step, highlightedValues: model.highlightedValues, ...(model.missingValue !== undefined ? { missingValue: model.missingValue } : {}),
        tone: 'primary', altText: `A number line from ${model.start} to ${model.end} in steps of ${model.step}.`
      }];
    case 'fraction-bar':
      return [{
        type: 'fraction-strip', id: 'fraction-strip', box: box(10, 28, 80, 36), numerator: model.numerator,
        denominator: model.denominator, labelled: model.labelled, tone: 'accent',
        altText: `${model.numerator} of ${model.denominator} equal parts are selected.`
      }];
    case 'equal-groups':
      return [{
        type: 'equal-groups', id: 'equal-groups', box: box(7, 16, 86, 62), groups: model.groups,
        itemsPerGroup: model.itemsPerGroup, objectName: model.objectName,
        layout: representation === 'array' ? 'array' : 'circles', tone: 'secondary',
        altText: `${model.groups} equal groups with ${model.itemsPerGroup} ${model.objectName} in each group.`
      }];
    case 'place-value':
      return [{
        type: 'place-value-blocks', id: 'place-value', box: box(6, 14, 88, 66), hundreds: model.hundreds,
        tens: model.tens, ones: model.ones, ...(model.highlightedPlace ? { highlightedPlace: model.highlightedPlace } : {}),
        tone: 'primary', altText: `${model.hundreds} hundreds, ${model.tens} tens, and ${model.ones} ones.`
      }];
    case 'clock-face':
      return [{ type: 'clock', id: 'clock', box: box(25, 10, 50, 70), hour: model.hour, minute: model.minute, tone: 'primary', altText: `An analogue clock showing ${clockText(model.hour, model.minute)}.` }];
    case 'coins':
      return [{ type: 'coins', id: 'coins', box: box(8, 20, 84, 56), values: model.coinValues, tone: 'accent', altText: `Coins with values ${model.coinValues.join(', ')} cents.` }];
    case 'shape':
      return [{ type: 'shape', id: 'shape', box: box(22, 13, 56, 66), shapeId: model.shapeId, ...(model.measurements ? { measurements: model.measurements } : {}), tone: 'secondary', altText: `${model.shapeId} with ${model.measurements ? 'labelled measurements' : 'visible attributes'}.` }];
    case 'bar-chart':
      return [{ type: 'bar-chart', id: 'bar-chart', box: box(7, 10, 86, 70), title: model.title, categories: model.categories, unitLabel: model.unitLabel, tone: 'primary', altText: `${model.title}. ${model.categories.map(item => `${item.label}: ${item.value} ${model.unitLabel}`).join('; ')}.` }];
  }
}

function measurementNode(problem: GeneratedMathProblem): WhiteboardNode {
  const operands = problem.metadata.operands ?? [];
  const sourceUnit = problem.metadata.sourceUnitId;
  const expectedUnit = problem.metadata.expectedUnitId;
  const isConversion = problem.metadata.generatorId === 'measurement-convert';

  if (isConversion && sourceUnit && expectedUnit) {
    const sourceValue = rationalNumber(operands[0]);
    const unitScale = Math.abs(rationalNumber(operands[1])) || 1;
    const sourceDefinition = UNIT_DEFINITIONS[sourceUnit];
    const targetDefinition = UNIT_DEFINITIONS[expectedUnit];
    return {
      type: 'measurement-beam', id: 'measurement-conversion', box: box(7, 18, 86, 60), mode: 'convert',
      quantities: [{ label: 'Starting length', displayValue: sourceValue, unitLabel: sourceDefinition.symbol, normalizedLength: Math.max(1, Math.abs(sourceValue)) }],
      targetUnitLabel: targetDefinition.symbol, unitScale, tone: 'secondary',
      altText: `${sourceValue} ${sourceDefinition.symbol} shown on a ruler, with each ${sourceDefinition.singular} divided into ${unitScale} ${targetDefinition.plural}.`
    };
  }

  const leftUnit = expectedUnit ?? sourceUnit ?? 'centimetre';
  const rightUnit = sourceUnit ?? expectedUnit ?? leftUnit;
  const leftValue = rationalNumber(operands[0]);
  const rightValue = rationalNumber(operands[1]);
  const leftBase = toBaseLength(operands[0], leftUnit);
  const rightBase = toBaseLength(operands[1], rightUnit);
  const maximum = Math.max(1, Math.abs(leftBase), Math.abs(rightBase));
  return {
    type: 'measurement-beam', id: 'measurement-comparison', box: box(7, 18, 86, 60), mode: 'compare',
    quantities: [
      { label: 'First length', displayValue: leftValue, unitLabel: UNIT_DEFINITIONS[leftUnit].symbol, normalizedLength: Math.abs(leftBase) / maximum },
      { label: 'Second length', displayValue: rightValue, unitLabel: UNIT_DEFINITIONS[rightUnit].symbol, normalizedLength: Math.abs(rightBase) / maximum }
    ],
    tone: 'secondary',
    altText: `Two lengths compared on a shared scale: ${leftValue} ${UNIT_DEFINITIONS[leftUnit].symbol} and ${rightValue} ${UNIT_DEFINITIONS[rightUnit].symbol}.`
  };
}

function rationalNumber(value: RationalValue | undefined): number {
  return value ? Rational.from(value).toNumber() : 0;
}

function toBaseLength(value: RationalValue | undefined, unitId: MathUnitId): number {
  if (!value) return 0;
  return Rational.from(value).multiply(Rational.from(UNIT_DEFINITIONS[unitId].toBaseMultiplier)).toNumber();
}

function interactionFor(model: MathVisualModel | undefined, problem: GeneratedMathProblem): WhiteboardScene['interaction'] {
  if (model?.type === 'object-group') return { type: 'count-along', target: model.count };
  if (model?.type === 'equal-groups') return { type: 'tap-groups', groups: model.groups };
  return { type: 'inspect', prompt: problem.prompt };
}

function modelRepresentation(model: MathVisualModel): TeachingRepresentation {
  switch (model.type) {
    case 'object-group': return 'counters';
    case 'number-line': return 'number_line';
    case 'fraction-bar': return 'fraction_bar';
    case 'equal-groups': return 'equal_groups';
    case 'place-value': return 'place_value_blocks';
    case 'clock-face': return 'clock';
    case 'coins': return 'coins';
    case 'shape': return 'shape_lab';
    case 'bar-chart': return 'bar_chart';
  }
}

function deriveRepresentations(problem: GeneratedMathProblem): TeachingRepresentation[] {
  const domain = getMathConcept(problem.conceptId).domain;
  const byDomain: Record<string, TeachingRepresentation[]> = {
    counting: ['counters', 'ten_frame'],
    'number-sense': ['number_line', 'counters'],
    addition: ['counters', 'number_line', 'ten_frame'],
    subtraction: ['number_line', 'counters'],
    'place-value': ['place_value_blocks', 'symbolic'],
    multiplication: ['equal_groups', 'array'],
    division: ['equal_groups', 'array'],
    fractions: ['fraction_bar', 'symbolic'],
    measurement: ['measurement', 'number_line'],
    time: ['clock', 'number_line'],
    money: ['coins', 'counters'],
    geometry: ['shape_lab', 'symbolic'],
    patterns: ['number_line', 'symbolic'],
    data: ['bar_chart', 'symbolic']
  };
  return byDomain[domain] ?? ['symbolic'];
}

function titleFor(representation: TeachingRepresentation): string {
  const labels: Record<TeachingRepresentation, string> = {
    counters: 'Counter Constellation', number_line: 'Number-Line Trail', ten_frame: 'Ten-Frame Window',
    equal_groups: 'Equal-Group Garden', array: 'Array Observatory', place_value_blocks: 'Place-Value City',
    fraction_bar: 'Fraction Light Bar', clock: 'Time Observatory', coins: 'Coin Workshop',
    measurement: 'Measurement Beam', shape_lab: 'Shape Laboratory', bar_chart: 'Data Skyline', symbolic: 'Equation Lens'
  };
  return labels[representation];
}

function whyUseful(representation: TeachingRepresentation): string {
  const reasons: Record<TeachingRepresentation, string> = {
    counters: 'Makes each quantity touchable and countable.', number_line: 'Turns operations into visible movement.',
    ten_frame: 'Shows five-and-ten structure at a glance.', equal_groups: 'Separates the number of groups from items in each group.',
    array: 'Makes multiplication structure orderly and countable.', place_value_blocks: 'Keeps hundreds, tens, and ones in separate visual places.',
    fraction_bar: 'Shows equal parts and equivalent size.', clock: 'Connects hand position with elapsed parts of an hour.',
    coins: 'Keeps each value visible while totals are combined.', measurement: 'Aligns quantities against a shared scale.',
    shape_lab: 'Makes sides, vertices, area, and perimeter visible.', bar_chart: 'Turns category values into comparable heights.',
    symbolic: 'Connects the visual idea to standard mathematical notation.'
  };
  return reasons[representation];
}

function concreteNarration(problem: GeneratedMathProblem, representation: TeachingRepresentation): string {
  return `${whyUseful(representation)} Use the picture to interpret: ${problem.prompt}`;
}

function firstHint(problem: GeneratedMathProblem): string {
  return explanationStrategies(problem)[0]?.prompt ?? 'Name the known information before choosing an operation.';
}

function secondHint(problem: GeneratedMathProblem): string {
  const step = problem.workedSolution[0]?.explanation;
  return step ? `Begin with this relationship: ${step}` : 'Break the problem into one visible step.';
}

function altForModel(model: MathVisualModel | undefined, problem: GeneratedMathProblem, representation: TeachingRepresentation): string {
  return model ? nodesForModel(model, problem, representation).map(node => node.altText).join(' ') : `A symbolic view of ${problem.prompt}`;
}

function promptAsEquation(problem: GeneratedMathProblem): string {
  const operands = problem.metadata.operands?.map(formatRational) ?? [];
  const symbols = { add: '+', subtract: '−', multiply: '×', divide: '÷' } as const;
  if (operands.length >= 2 && problem.metadata.operator) return `${operands[0]} ${symbols[problem.metadata.operator]} ${operands[1]} = ?`;
  return problem.prompt;
}

function formatRational(value: { numerator: string; denominator: string }): string {
  return value.denominator === '1' ? value.numerator : `${value.numerator}/${value.denominator}`;
}

function textNode(id: string, x: number, y: number, width: number, height: number, text: string, role: 'title' | 'instruction' | 'label' | 'equation' | 'caption', tone: WhiteboardNode['tone']): WhiteboardNode {
  return { type: 'text', id, box: box(x, y, width, height), text, role, tone, altText: text };
}
function equationNode(id: string, x: number, y: number, width: number, height: number, expression: string, reveal: 'always' | 'after_attempt' | 'on_request'): WhiteboardNode {
  return { type: 'equation', id, box: box(x, y, width, height), expression, reveal, tone: 'ink', altText: `Equation: ${expression}` };
}
function calloutNode(id: string, x: number, y: number, width: number, height: number, text: string, icon: 'notice' | 'question' | 'idea' | 'celebrate'): WhiteboardNode {
  return { type: 'callout', id, box: box(x, y, width, height), text, icon, tone: icon === 'celebrate' ? 'success' : 'accent', altText: text };
}
function box(x: number, y: number, width: number, height: number) { return { x, y, width, height }; }
function clamp(value: number, minimum: number, maximum: number): number { return Math.max(minimum, Math.min(maximum, Math.round(value))); }
function clockText(hour: number, minute: number): string { return `${hour}:${String(minute).padStart(2, '0')}`; }
function deterministicId(input: string): string { return `scene_${createHash('sha256').update(input).digest('hex').slice(0, 20)}`; }
function hashLesson(value: unknown): string { return createHash('sha256').update(JSON.stringify(value)).digest('hex'); }
