import { err, ok, wonderError, type Result } from '@wonder/result-types';
import { getMathConcept, hasMathConcept } from './catalog.js';
import { rectangleArea, rectanglePerimeter, SHAPE_DEFINITIONS } from './geometry.js';
import { digitValueAtPlace } from './number-sense.js';
import { deterministicId, SeededRandom, stableHash } from './random.js';
import { literal, operation, Rational, rational } from './rational.js';
import { convertQuantity, formatQuantity, UNIT_DEFINITIONS } from './units.js';
import type {
  GenerateMathProblemSetInput,
  GeneratedMathProblem,
  GeneratedMathProblemSet,
  MathAgeBand,
  MathChoiceOption,
  MathConceptId,
  MathDifficulty,
  MathProblemMetadata,
  MathUnitId,
  WorkedSolutionStep
} from './types.js';

export const MATH_GENERATOR_VERSION = 'math-kernel-1.0.0';

export function generateMathProblemSet(input: GenerateMathProblemSetInput): Result<GeneratedMathProblemSet> {
  const validation = validateRequest(input);
  if (!validation.ok) return validation;
  const problemSetId = deterministicId('mset', `${input.childId}:${input.idempotencyKey}`);
  const rootRandom = new SeededRandom(`${input.seed}:${input.ageBand}:${input.difficulty}:${input.conceptIds.join('|')}`);
  const concepts = rootRandom.shuffle(input.conceptIds);
  const problems: GeneratedMathProblem[] = [];
  const signatures = new Set<string>();

  for (let index = 0; index < input.problemCount; index += 1) {
    const conceptId = concepts[index % concepts.length]!;
    let accepted: GeneratedMathProblem | undefined;
    for (let attempt = 0; attempt < 24; attempt += 1) {
      const seed = `${input.seed}:${conceptId}:${index}:${attempt}`;
      const generated = generateMathProblem(conceptId, input.ageBand, input.difficulty, seed, index);
      if (!generated.ok) return generated;
      if (!signatures.has(generated.value.signature)) {
        accepted = generated.value;
        signatures.add(generated.value.signature);
        break;
      }
    }
    if (!accepted) {
      return err(wonderError('MATH_GENERATION_EXHAUSTED', 'The requested problem set could not be generated without repetition.', true));
    }
    problems.push(accepted);
  }

  const contentHash = stableHash({
    generatorVersion: MATH_GENERATOR_VERSION,
    childId: input.childId,
    ageBand: input.ageBand,
    difficulty: input.difficulty,
    conceptIds: input.conceptIds,
    problems: problems.map(problem => ({ id: problem.problemId, signature: problem.signature }))
  });

  return ok({
    problemSetId,
    childId: input.childId,
    ageBand: input.ageBand,
    conceptIds: [...input.conceptIds],
    difficulty: input.difficulty,
    seed: input.seed,
    generatorVersion: MATH_GENERATOR_VERSION,
    problems,
    contentHash
  });
}

export function generateMathProblem(
  conceptId: MathConceptId,
  ageBand: MathAgeBand,
  difficulty: MathDifficulty,
  seed: string,
  sequenceIndex = 0
): Result<GeneratedMathProblem> {
  if (!hasMathConcept(conceptId)) return err(wonderError('MATH_CONCEPT_NOT_FOUND', 'The requested mathematics concept is not registered.'));
  const concept = getMathConcept(conceptId);
  if (!concept.ageBands.includes(ageBand)) {
    return err(wonderError('MATH_PROBLEM_INVALID', 'The selected concept is outside the requested age band.'));
  }
  const random = new SeededRandom(seed);
  const generated = generateByConcept(conceptId, ageBand, difficulty, random);
  const signature = stableHash({ conceptId, prompt: generated.prompt, answer: generated.answerSpec, visualModels: generated.visualModels });
  const problemId = deterministicId('mprob', `${conceptId}:${seed}:${sequenceIndex}:${signature}`);
  return ok({
    problemId,
    conceptId,
    ageBand,
    difficulty,
    seed: randomSeedNumber(seed),
    ...generated,
    signature
  });
}

type GeneratedBody = Omit<GeneratedMathProblem, 'problemId' | 'conceptId' | 'ageBand' | 'difficulty' | 'seed' | 'signature'>;

function generateByConcept(conceptId: MathConceptId, ageBand: MathAgeBand, difficulty: MathDifficulty, random: SeededRandom): GeneratedBody {
  switch (conceptId) {
    case 'WE-MATH-COUNT-TO-10': return countObjects(random, 1, Math.min(10, 4 + difficulty));
    case 'WE-MATH-COUNT-TO-20': return countObjects(random, 6, Math.min(20, 10 + difficulty));
    case 'WE-MATH-COMPARE-QUANTITIES': return compareQuantitiesProblem(random, ageBand, difficulty);
    case 'WE-MATH-NUMBER-BEFORE-AFTER': return beforeAfter(random, ageBand, difficulty);
    case 'WE-MATH-ADD-WITHIN-10': return arithmeticProblem(random, 'add', 10, difficulty);
    case 'WE-MATH-ADD-WITHIN-20': return arithmeticProblem(random, 'add', 20, difficulty);
    case 'WE-MATH-SUBTRACT-WITHIN-10': return arithmeticProblem(random, 'subtract', 10, difficulty);
    case 'WE-MATH-SUBTRACT-WITHIN-20': return arithmeticProblem(random, 'subtract', 20, difficulty);
    case 'WE-MATH-PLACE-VALUE-TENS-ONES': return placeValueProblem(random, 2);
    case 'WE-MATH-PLACE-VALUE-HUNDREDS': return placeValueProblem(random, 3);
    case 'WE-MATH-MULTIPLY-EQUAL-GROUPS': return multiplicationProblem(random, Math.min(5, 2 + Math.ceil(difficulty / 2)), true);
    case 'WE-MATH-MULTIPLICATION-FACTS': return multiplicationProblem(random, Math.min(12, 4 + difficulty), false);
    case 'WE-MATH-DIVIDE-EQUAL-SHARES': return divisionProblem(random, Math.min(10, 3 + difficulty));
    case 'WE-MATH-FRACTION-IDENTIFY': return fractionIdentify(random, difficulty);
    case 'WE-MATH-FRACTION-COMPARE-COMMON-DENOMINATOR': return fractionCompare(random, difficulty);
    case 'WE-MATH-FRACTION-EQUIVALENT': return fractionEquivalent(random, difficulty);
    case 'WE-MATH-MEASURE-LENGTH-COMPARE': return measurementCompare(random, difficulty);
    case 'WE-MATH-METRIC-LENGTH-CONVERT': return measurementConvert(random, difficulty);
    case 'WE-MATH-TIME-HOUR-HALF-QUARTER': return clockRead(random, difficulty);
    case 'WE-MATH-MONEY-COIN-TOTALS': return moneyTotal(random, difficulty);
    case 'WE-MATH-GEOMETRY-SHAPE-ATTRIBUTES': return shapeAttributes(random, ageBand);
    case 'WE-MATH-GEOMETRY-RECTANGLE-PERIMETER': return rectangleMeasurement(random, 'perimeter', difficulty);
    case 'WE-MATH-GEOMETRY-RECTANGLE-AREA': return rectangleMeasurement(random, 'area', difficulty);
    case 'WE-MATH-PATTERN-NEXT-NUMBER': return numberPattern(random, difficulty);
    case 'WE-MATH-DATA-READ-BAR-CHART': return barChart(random, difficulty);
  }
}

function countObjects(random: SeededRandom, minimum: number, maximum: number): GeneratedBody {
  const count = random.integer(minimum, maximum);
  const objectName = random.pick(['stars', 'shells', 'buttons', 'leaves', 'lanterns']);
  return body({
    prompt: `How many ${objectName} are there?`,
    responseType: 'numeric',
    visualModels: [{ type: 'object-group', objectName, count }],
    answerSpec: rationalAnswer(count),
    workedSolution: [step(1, 'count-each-once', `Touch or point to each ${objectName.slice(0, -1)} once while counting.`, undefined, rational(count))],
    misconceptionTargets: ['off_by_one'],
    metadata: metadata('count-objects', 'count-visible-collection', [rational(count)], undefined, ['counting', 'one-to-one-correspondence'])
  });
}

function compareQuantitiesProblem(random: SeededRandom, ageBand: MathAgeBand, difficulty: MathDifficulty): GeneratedBody {
  const maximum = ageBand === '2-3' ? Math.min(10, 3 + difficulty) : ageBand === '4-5' ? Math.min(20, 6 + difficulty * 2) : Math.min(50, 8 + difficulty * 4);
  const left = random.integer(1, maximum);
  let right = random.integer(1, maximum);
  if (difficulty < 4 && right === left) right = right === maximum ? right - 1 : right + 1;
  const relation = left > right ? 'greater' : left < right ? 'less' : 'equal';
  const labels = relation === 'equal' ? ['They are equal', 'Left is greater', 'Right is greater'] : ['Left is greater', 'Right is greater', 'They are equal'];
  const correctLabel = relation === 'equal' ? 'They are equal' : relation === 'greater' ? 'Left is greater' : 'Right is greater';
  const choice = makeChoice(random, correctLabel, labels.filter(label => label !== correctLabel));
  return body({
    prompt: `Compare ${left} and ${right}. Which statement is true?`,
    responseType: 'choice',
    options: choice.options,
    answerSpec: { kind: 'choice', optionId: choice.correctOptionId },
    workedSolution: [step(1, 'compare-values', `Place both numbers on the same number line. ${Math.max(left, right)} is farther to the right${left === right ? ' at the same point' : ''}.`)],
    misconceptionTargets: ['reversed_operation', 'off_by_one'],
    metadata: metadata('compare-quantities', 'compare-two-whole-numbers', [rational(left), rational(right)], undefined, ['number-sense', relation])
  });
}

function beforeAfter(random: SeededRandom, ageBand: MathAgeBand, difficulty: MathDifficulty): GeneratedBody {
  const maximum = ageBand === '4-5' ? 20 : Math.min(200, 30 + difficulty * 15);
  const number = random.integer(2, maximum - 1);
  const direction = random.boolean() ? 'before' : 'after';
  const answer = direction === 'before' ? number - 1 : number + 1;
  return body({
    prompt: `What number comes immediately ${direction} ${number}?`,
    responseType: 'numeric',
    visualModels: [{ type: 'number-line', start: number - 2, end: number + 2, step: 1, highlightedValues: [number], missingValue: answer }],
    answerSpec: rationalAnswer(answer),
    workedSolution: [step(1, direction === 'before' ? 'move-left-one' : 'move-right-one', `Move one step ${direction === 'before' ? 'left' : 'right'} on the number line.`, undefined, rational(answer))],
    misconceptionTargets: ['reversed_operation', 'off_by_one'],
    metadata: metadata('before-after', `number-${direction}`, [rational(number)], direction === 'before' ? 'subtract' : 'add', ['sequence', direction])
  });
}

function arithmeticProblem(random: SeededRandom, operator: 'add' | 'subtract', maximum: number, difficulty: MathDifficulty): GeneratedBody {
  let left: number;
  let right: number;
  if (operator === 'add') {
    const lower = difficulty <= 2 ? 0 : 1;
    left = random.integer(lower, Math.max(lower, maximum - lower));
    right = random.integer(lower, maximum - left);
    if (difficulty >= 6 && maximum >= 20) {
      const candidates = Array.from({ length: maximum + 1 }, (_, value) => value).filter(value => value >= 5 && value <= maximum - 5);
      left = random.pick(candidates);
      const possible = Array.from({ length: maximum - left + 1 }, (_, value) => value).filter(value => (left % 10) + (value % 10) >= 10);
      if (possible.length) right = random.pick(possible);
    }
  } else {
    left = random.integer(Math.max(1, Math.ceil(maximum / 3)), maximum);
    right = random.integer(0, left);
    if (difficulty >= 6 && maximum >= 20) {
      const possible = Array.from({ length: left + 1 }, (_, value) => value).filter(value => value > 0 && left % 10 < value % 10);
      if (possible.length) right = random.pick(possible);
    }
  }
  const answer = operator === 'add' ? left + right : left - right;
  const symbol = operator === 'add' ? '+' : '−';
  const expression = operation(operator, literal(left), literal(right));
  const explanation = operator === 'add'
    ? `Combine ${left} and ${right}. The total is ${answer}.`
    : `Start with ${left} and remove ${right}. ${answer} remain.`;
  return body({
    prompt: `${left} ${symbol} ${right} = ?`,
    responseType: 'numeric',
    answerSpec: rationalAnswer(answer),
    workedSolution: [step(1, operator === 'add' ? 'combine-parts' : 'remove-part', explanation, expression, rational(answer))],
    misconceptionTargets: operator === 'add' ? ['operation_confusion', 'ignored_regrouping', 'off_by_one'] : ['operation_confusion', 'reversed_operation', 'off_by_one'],
    metadata: metadata(operator === 'add' ? 'addition' : 'subtraction', `${operator}-whole-numbers`, [rational(left), rational(right)], operator, [operator, maximum === 10 ? 'within-10' : 'within-20'])
  });
}

function placeValueProblem(random: SeededRandom, digits: 2 | 3): GeneratedBody {
  const minimum = digits === 2 ? 10 : 100;
  const maximum = digits === 2 ? 99 : 999;
  const number = random.integer(minimum, maximum);
  const places = digits === 2 ? ([1, 10] as const) : ([1, 10, 100] as const);
  const place = random.pick(places);
  const answer = digitValueAtPlace(number, place);
  const placeName = place === 1 ? 'ones' : place === 10 ? 'tens' : 'hundreds';
  return body({
    prompt: `What is the value of the digit in the ${placeName} place in ${number}?`,
    responseType: 'numeric',
    visualModels: [{ type: 'place-value', hundreds: Math.floor(number / 100), tens: Math.floor(number / 10) % 10, ones: number % 10, highlightedPlace: placeName }],
    answerSpec: rationalAnswer(answer),
    workedSolution: [step(1, 'place-value-position', `The ${placeName} digit represents ${answer}.`, undefined, rational(answer))],
    misconceptionTargets: ['place_value_position_confusion'],
    metadata: metadata('place-value', `${digits}-digit-place-value`, [rational(number), rational(place)], undefined, ['place-value', placeName])
  });
}

function multiplicationProblem(random: SeededRandom, maximumFactor: number, visual: boolean): GeneratedBody {
  const left = random.integer(2, maximumFactor);
  const right = random.integer(2, maximumFactor);
  const answer = left * right;
  return body({
    prompt: visual ? `There are ${left} equal groups with ${right} items in each group. How many items are there altogether?` : `${left} × ${right} = ?`,
    responseType: 'numeric',
    visualModels: visual ? [{ type: 'equal-groups', groups: left, itemsPerGroup: right, objectName: 'counters' }] : [],
    answerSpec: rationalAnswer(answer),
    workedSolution: [
      step(1, 'equal-groups', `${left} groups of ${right} means ${right} is added ${left} times.`, undefined, rational(answer)),
      step(2, 'multiply-factors', `${left} × ${right} = ${answer}.`, operation('multiply', literal(left), literal(right)), rational(answer))
    ],
    misconceptionTargets: ['operation_confusion', 'partial_fact', 'off_by_one'],
    metadata: metadata('multiplication', visual ? 'equal-groups' : 'multiplication-fact', [rational(left), rational(right)], 'multiply', ['multiplication', 'fact-family'])
  });
}

function divisionProblem(random: SeededRandom, maximumFactor: number): GeneratedBody {
  const groups = random.integer(2, maximumFactor);
  const each = random.integer(2, maximumFactor);
  const total = groups * each;
  const askGroups = random.boolean();
  const divisor = askGroups ? each : groups;
  const answer = askGroups ? groups : each;
  const prompt = askGroups
    ? `${total} counters are placed into groups of ${each}. How many equal groups are made?`
    : `${total} counters are shared equally among ${groups} groups. How many counters are in each group?`;
  return body({
    prompt,
    responseType: 'numeric',
    visualModels: [{ type: 'equal-groups', groups, itemsPerGroup: each, objectName: 'counters' }],
    answerSpec: rationalAnswer(answer),
    workedSolution: [step(1, 'use-fact-family', `Because ${groups} × ${each} = ${total}, ${total} ÷ ${divisor} = ${answer}.`, operation('divide', literal(total), literal(divisor)), rational(answer))],
    misconceptionTargets: ['reversed_operation', 'operation_confusion', 'partial_fact'],
    metadata: metadata('division', askGroups ? 'measurement-division' : 'sharing-division', [rational(total), rational(divisor)], 'divide', ['division', 'no-remainder', 'fact-family'])
  });
}

function fractionIdentify(random: SeededRandom, difficulty: MathDifficulty): GeneratedBody {
  const denominators = difficulty <= 3 ? [2, 3, 4] : difficulty <= 7 ? [2, 3, 4, 5, 6, 8] : [3, 4, 5, 6, 8, 10, 12];
  const denominator = random.pick(denominators);
  const numerator = random.integer(1, denominator - 1);
  const answer = new Rational(BigInt(numerator), BigInt(denominator));
  return body({
    prompt: 'What fraction of the bar is shaded?',
    responseType: 'numeric',
    visualModels: [{ type: 'fraction-bar', numerator, denominator, labelled: false }],
    answerSpec: { kind: 'rational', value: answer.toValue(), acceptedEquivalentForms: true },
    workedSolution: [step(1, 'fraction-parts', `There are ${denominator} equal parts and ${numerator} are shaded, so the fraction is ${numerator}/${denominator}.`, undefined, answer.toValue())],
    misconceptionTargets: ['fraction_numerator_only', 'fraction_denominator_only'],
    metadata: metadata('fraction-identify', 'identify-shaded-fraction', [rational(numerator), rational(denominator)], undefined, ['fraction', 'part-whole'])
  });
}

function fractionCompare(random: SeededRandom, difficulty: MathDifficulty): GeneratedBody {
  const denominator = random.integer(3, Math.min(12, 4 + difficulty));
  const leftNumerator = random.integer(1, denominator - 1);
  let rightNumerator = random.integer(1, denominator - 1);
  if (difficulty < 5 && rightNumerator === leftNumerator) rightNumerator = rightNumerator === denominator - 1 ? rightNumerator - 1 : rightNumerator + 1;
  const left = new Rational(BigInt(leftNumerator), BigInt(denominator));
  const right = new Rational(BigInt(rightNumerator), BigInt(denominator));
  const comparison = left.compare(right);
  const correctLabel = comparison > 0 ? '>' : comparison < 0 ? '<' : '=';
  const choice = makeChoice(random, correctLabel, ['>', '<', '='].filter(label => label !== correctLabel));
  return body({
    prompt: `Choose the symbol that makes this true: ${leftNumerator}/${denominator} __ ${rightNumerator}/${denominator}`,
    responseType: 'choice',
    options: choice.options,
    visualModels: [
      { type: 'fraction-bar', numerator: leftNumerator, denominator, labelled: true },
      { type: 'fraction-bar', numerator: rightNumerator, denominator, labelled: true }
    ],
    answerSpec: { kind: 'choice', optionId: choice.correctOptionId },
    workedSolution: [step(1, 'compare-common-denominators', `The denominators are equal, so compare ${leftNumerator} and ${rightNumerator}.`, undefined, rational(comparison))],
    misconceptionTargets: ['fraction_numerator_only', 'reversed_operation'],
    metadata: metadata('fraction-compare', 'compare-common-denominator', [left.toValue(), right.toValue()], undefined, ['fraction', 'comparison', correctLabel])
  });
}

function fractionEquivalent(random: SeededRandom, difficulty: MathDifficulty): GeneratedBody {
  const denominator = random.integer(2, Math.min(8, 3 + Math.ceil(difficulty / 2)));
  const numerator = random.integer(1, denominator - 1);
  const factor = random.integer(2, difficulty >= 7 ? 5 : 3);
  const missingNumerator = numerator * factor;
  const expandedDenominator = denominator * factor;
  return body({
    prompt: `Complete the equivalent fraction: ${numerator}/${denominator} = ?/${expandedDenominator}`,
    responseType: 'numeric',
    visualModels: [{ type: 'fraction-bar', numerator, denominator, labelled: true }],
    answerSpec: rationalAnswer(missingNumerator),
    workedSolution: [
      step(1, 'find-scale-factor', `${denominator} was multiplied by ${factor} to make ${expandedDenominator}.`, operation('multiply', literal(denominator), literal(factor)), rational(expandedDenominator)),
      step(2, 'scale-numerator-too', `Multiply the numerator by the same factor: ${numerator} × ${factor} = ${missingNumerator}.`, operation('multiply', literal(numerator), literal(factor)), rational(missingNumerator))
    ],
    misconceptionTargets: ['fraction_scale_factor_missed', 'fraction_numerator_only'],
    metadata: metadata('fraction-equivalent', 'missing-equivalent-numerator', [rational(numerator), rational(denominator), rational(factor)], 'multiply', ['fraction', 'equivalence'])
  });
}

function measurementCompare(random: SeededRandom, difficulty: MathDifficulty): GeneratedBody {
  const useMixedUnits = difficulty >= 4 && random.boolean(0.7);
  const leftUnit: MathUnitId = random.pick(['centimetre', 'metre']);
  const rightUnit: MathUnitId = useMixedUnits ? (leftUnit === 'centimetre' ? 'metre' : 'centimetre') : leftUnit;
  const baseCentimetres = random.integer(1, Math.min(20, 4 + difficulty * 2)) * 100;
  const offset = random.pick([-100, -50, 0, 50, 100]);
  const leftBase = baseCentimetres;
  const rightBase = Math.max(1, baseCentimetres + offset);
  const leftValue = leftUnit === 'metre' ? new Rational(BigInt(leftBase), 100n) : new Rational(BigInt(leftBase));
  const rightValue = rightUnit === 'metre' ? new Rational(BigInt(rightBase), 100n) : new Rational(BigInt(rightBase));
  const comparison = leftBase > rightBase ? 'Left is longer' : leftBase < rightBase ? 'Right is longer' : 'They are equal';
  const choice = makeChoice(random, comparison, ['Left is longer', 'Right is longer', 'They are equal'].filter(label => label !== comparison));
  const leftQuantity = { value: leftValue.toValue(), unitId: leftUnit };
  const rightQuantity = { value: rightValue.toValue(), unitId: rightUnit };
  return body({
    prompt: `Compare ${formatQuantity(leftQuantity)} and ${formatQuantity(rightQuantity)}.`,
    responseType: 'choice',
    options: choice.options,
    answerSpec: { kind: 'choice', optionId: choice.correctOptionId },
    workedSolution: [step(1, 'convert-common-unit', `Convert both lengths to the same unit before comparing them.`)],
    misconceptionTargets: ['unit_conversion_omitted', 'unit_dimension_mismatch'],
    metadata: {
      ...metadata('measurement-compare', 'compare-compatible-lengths', [leftValue.toValue(), rightValue.toValue()], undefined, ['measurement', 'length', comparison]),
      sourceUnitId: rightUnit,
      expectedUnitId: leftUnit
    }
  });
}

function measurementConvert(random: SeededRandom, difficulty: MathDifficulty): GeneratedBody {
  const conversions: Array<{ from: MathUnitId; to: MathUnitId; factor: number }> = [
    { from: 'metre', to: 'centimetre', factor: 100 },
    { from: 'centimetre', to: 'millimetre', factor: 10 },
    { from: 'kilometre', to: 'metre', factor: 1000 }
  ];
  const conversion = random.pick(difficulty < 6 ? conversions.slice(0, 2) : conversions);
  const sourceValue = random.integer(1, Math.min(20, 3 + difficulty * 2));
  const source = { value: rational(sourceValue), unitId: conversion.from };
  const converted = convertQuantity(source, conversion.to);
  if (!converted.ok) throw new Error('Registered conversion is invalid.');
  return body({
    prompt: `Convert ${formatQuantity(source)} to ${UNIT_DEFINITIONS[conversion.to].plural}.`,
    responseType: 'numeric',
    answerSpec: { kind: 'rational', value: converted.value.value, unitId: conversion.to, acceptedEquivalentForms: true },
    workedSolution: [step(1, 'apply-unit-scale', `Each ${UNIT_DEFINITIONS[conversion.from].singular} contains ${conversion.factor} ${UNIT_DEFINITIONS[conversion.to].plural}. Multiply ${sourceValue} by ${conversion.factor}.`, operation('multiply', literal(sourceValue), literal(conversion.factor)), converted.value.value)],
    misconceptionTargets: ['unit_conversion_omitted', 'unit_dimension_mismatch'],
    metadata: {
      ...metadata('measurement-convert', `${conversion.from}-to-${conversion.to}`, [rational(sourceValue), rational(conversion.factor)], 'multiply', ['measurement', 'conversion']),
      sourceUnitId: conversion.from,
      expectedUnitId: conversion.to
    }
  });
}

function clockRead(random: SeededRandom, difficulty: MathDifficulty): GeneratedBody {
  const minutes = difficulty <= 3 ? ([0, 30] as const) : ([0, 15, 30, 45] as const);
  const hour = random.integer(1, 12);
  const minute = random.pick(minutes);
  const correctLabel = `${hour}:${minute.toString().padStart(2, '0')}`;
  const distractors = new Set<string>();
  for (const delta of [15, 30, 60, -15, -30]) {
    const total = (hour * 60 + minute + delta + 12 * 60) % (12 * 60);
    const candidateHour = Math.floor(total / 60) || 12;
    const candidateMinute = total % 60;
    distractors.add(`${candidateHour}:${candidateMinute.toString().padStart(2, '0')}`);
  }
  distractors.delete(correctLabel);
  const choice = makeChoice(random, correctLabel, [...distractors].slice(0, 3));
  return body({
    prompt: 'What time does the clock show?',
    responseType: 'choice',
    options: choice.options,
    visualModels: [{ type: 'clock-face', hour, minute }],
    answerSpec: { kind: 'choice', optionId: choice.correctOptionId },
    workedSolution: [step(1, 'read-minute-hand', `The minute hand shows ${minute} minutes.`), step(2, 'read-hour-hand', `The hour hand shows hour ${hour}.`)],
    misconceptionTargets: ['reversed_operation', 'off_by_one'],
    metadata: metadata('clock-read', 'analogue-clock', [rational(hour), rational(minute)], undefined, ['time', correctLabel])
  });
}

function moneyTotal(random: SeededRandom, difficulty: MathDifficulty): GeneratedBody {
  const allowed = difficulty <= 3 ? [1, 5, 10] : difficulty <= 7 ? [1, 5, 10, 25] : [1, 5, 10, 25, 50, 100];
  const count = random.integer(2, Math.min(8, 3 + difficulty));
  const coinValues = Array.from({ length: count }, () => random.pick(allowed));
  const total = coinValues.reduce((sum, value) => sum + value, 0);
  return body({
    prompt: 'What is the total value of these coins? Enter the answer in cents.',
    responseType: 'numeric',
    visualModels: [{ type: 'coins', currency: 'generic', coinValues }],
    answerSpec: { kind: 'rational', value: rational(total), unitId: 'money-cent', acceptedEquivalentForms: true },
    workedSolution: [step(1, 'add-coin-values', `Add the coin values: ${coinValues.join(' + ')} = ${total} cents.`, undefined, rational(total))],
    misconceptionTargets: ['operation_confusion', 'off_by_one', 'unit_conversion_omitted'],
    metadata: { ...metadata('money-total', 'coin-total-cents', coinValues.map(value => rational(value)), 'add', ['money', 'coins']), expectedUnitId: 'money-cent' }
  });
}

function shapeAttributes(random: SeededRandom, ageBand: MathAgeBand): GeneratedBody {
  const candidates = ageBand === '2-3'
    ? (['circle', 'triangle', 'square'] as const)
    : ageBand === '4-5'
      ? (['circle', 'triangle', 'square', 'rectangle'] as const)
      : (['circle', 'triangle', 'square', 'rectangle', 'pentagon', 'hexagon'] as const);
  const shapeId = random.pick(candidates);
  const shape = SHAPE_DEFINITIONS[shapeId];
  const clue = shapeId === 'circle'
    ? 'I have no straight sides and one curved edge.'
    : shapeId === 'square'
      ? 'I have 4 equal straight sides and 4 right angles.'
      : shapeId === 'rectangle'
        ? 'I have 4 straight sides and 4 right angles, but not all my sides must be equal.'
        : `I have ${shape.sides} straight sides and ${shape.vertices} vertices.`;
  const distractors = random.shuffle(candidates.filter(candidate => candidate !== shapeId)).slice(0, 3);
  const choice = makeChoice(random, shapeId, distractors);
  return body({
    prompt: `${clue} Which shape am I?`,
    responseType: 'choice',
    options: choice.options.map(option => ({ ...option, label: capitalize(option.label) })),
    answerSpec: { kind: 'choice', optionId: choice.correctOptionId },
    workedSolution: [step(1, 'match-shape-attributes', `A ${shapeId} matches all of those attributes.`)],
    misconceptionTargets: ['unclassified'],
    metadata: { ...metadata('shape-attributes', 'identify-shape-from-clues', [], undefined, ['geometry', 'shape-attributes']), shapeId }
  });
}

function rectangleMeasurement(random: SeededRandom, mode: 'perimeter' | 'area', difficulty: MathDifficulty): GeneratedBody {
  const length = random.integer(2, Math.min(20, 5 + difficulty * 2));
  const width = random.integer(2, Math.max(2, Math.min(length, 3 + difficulty)));
  const lengthQuantity = { value: rational(length), unitId: 'centimetre' as const };
  const widthQuantity = { value: rational(width), unitId: 'centimetre' as const };
  const answer = mode === 'perimeter' ? rectanglePerimeter(lengthQuantity, widthQuantity) : rectangleArea(lengthQuantity, widthQuantity);
  const expression = mode === 'perimeter'
    ? operation('multiply', operation('add', literal(length), literal(width)), literal(2))
    : operation('multiply', literal(length), literal(width));
  return body({
    prompt: `A rectangle is ${length} cm long and ${width} cm wide. What is its ${mode}?`,
    responseType: 'numeric',
    visualModels: [{ type: 'shape', shapeId: 'rectangle', measurements: { length, width } }],
    answerSpec: { kind: 'rational', value: answer.value, unitId: answer.unitId, acceptedEquivalentForms: true },
    workedSolution: [step(1, mode === 'perimeter' ? 'add-all-sides' : 'multiply-length-width', mode === 'perimeter' ? `Perimeter = 2 × (${length} + ${width}) = ${Rational.from(answer.value).toString()} cm.` : `Area = ${length} × ${width} = ${Rational.from(answer.value).toString()} cm².`, expression, answer.value)],
    misconceptionTargets: ['perimeter_area_confusion', 'operation_confusion'],
    metadata: {
      ...metadata(mode === 'perimeter' ? 'rectangle-perimeter' : 'rectangle-area', `rectangle-${mode}`, [rational(length), rational(width)], mode === 'perimeter' ? 'add' : 'multiply', ['geometry', mode]),
      shapeId: 'rectangle',
      expectedUnitId: answer.unitId,
      dimensions: { length: rational(length), width: rational(width) }
    }
  });
}

function numberPattern(random: SeededRandom, difficulty: MathDifficulty): GeneratedBody {
  const ruleTypes = difficulty >= 8 ? (['add', 'subtract', 'multiply'] as const) : (['add', 'subtract'] as const);
  const rule = random.pick(ruleTypes);
  const amount = rule === 'multiply' ? random.integer(2, 3) : random.integer(1, Math.min(10, 2 + difficulty));
  let current = rule === 'subtract' ? random.integer(amount * 5 + 5, amount * 8 + 20) : random.integer(0, 10);
  const sequence: number[] = [];
  for (let index = 0; index < 4; index += 1) {
    sequence.push(current);
    current = rule === 'add' ? current + amount : rule === 'subtract' ? current - amount : current * amount;
  }
  const actualNext = current;
  return body({
    prompt: `What number comes next? ${sequence.join(', ')}, __`,
    responseType: 'numeric',
    answerSpec: rationalAnswer(actualNext),
    workedSolution: [step(1, 'identify-pattern-rule', `The rule is to ${rule} ${amount} each time.`), step(2, 'apply-pattern-rule', `Apply the same rule to ${sequence.at(-1)!} to get ${actualNext}.`, undefined, rational(actualNext))],
    misconceptionTargets: ['pattern_rule_misapplied', 'off_by_one'],
    metadata: { ...metadata('number-pattern', `${rule}-pattern`, sequence.map(value => rational(value)), rule, ['pattern', rule]), sequenceRule: { type: rule, amount: rational(amount) } }
  });
}

function barChart(random: SeededRandom, difficulty: MathDifficulty): GeneratedBody {
  const labels = random.shuffle(['Red', 'Blue', 'Green', 'Gold', 'Purple']).slice(0, difficulty >= 6 ? 4 : 3);
  const categories = labels.map(label => ({ label, value: random.integer(1, Math.min(20, 5 + difficulty * 2)) }));
  const target = random.pick(categories);
  return body({
    prompt: `How many votes did ${target.label} receive?`,
    responseType: 'numeric',
    visualModels: [{ type: 'bar-chart', title: 'Favourite colours', categories, unitLabel: 'votes' }],
    answerSpec: rationalAnswer(target.value),
    workedSolution: [step(1, 'read-bar-height', `Find the ${target.label} bar and read its height: ${target.value} votes.`, undefined, rational(target.value))],
    misconceptionTargets: ['off_by_one', 'unclassified'],
    metadata: metadata('bar-chart', 'read-single-category', categories.map(item => rational(item.value)), undefined, ['data', target.label])
  });
}

function body(input: {
  prompt: string;
  responseType: GeneratedBody['responseType'];
  options?: MathChoiceOption[];
  visualModels?: GeneratedBody['visualModels'];
  answerSpec: GeneratedBody['answerSpec'];
  workedSolution: WorkedSolutionStep[];
  misconceptionTargets: string[];
  metadata: MathProblemMetadata;
}): GeneratedBody {
  return {
    prompt: input.prompt,
    responseType: input.responseType,
    options: input.options ?? [],
    visualModels: input.visualModels ?? [],
    answerSpec: input.answerSpec,
    workedSolution: input.workedSolution,
    misconceptionTargets: input.misconceptionTargets,
    metadata: input.metadata
  };
}

function rationalAnswer(value: number): GeneratedBody['answerSpec'] {
  return { kind: 'rational', value: rational(value), acceptedEquivalentForms: true };
}

function makeChoice(random: SeededRandom, correctLabel: string, distractors: string[]): { options: MathChoiceOption[]; correctOptionId: string } {
  const labels = [...new Set([correctLabel, ...distractors])];
  if (labels.length < 2) throw new Error('A choice problem requires at least two unique options.');
  const shuffled = random.shuffle(labels).slice(0, 4);
  if (!shuffled.includes(correctLabel)) shuffled[shuffled.length - 1] = correctLabel;
  const options = shuffled.map((label, index) => ({ id: `option-${index + 1}`, label }));
  return { options, correctOptionId: options.find(option => option.label === correctLabel)!.id };
}

function step(
  stepNumber: number,
  explanationKey: string,
  explanation: string,
  expression?: WorkedSolutionStep['expression'],
  result?: WorkedSolutionStep['result']
): WorkedSolutionStep {
  return {
    stepNumber,
    explanationKey,
    explanation,
    ...(expression ? { expression } : {}),
    ...(result ? { result } : {})
  };
}

function metadata(
  generatorId: string,
  templateId: string,
  operands: MathProblemMetadata['operands'],
  operator: MathProblemMetadata['operator'] | undefined,
  tags: string[]
): MathProblemMetadata {
  return {
    generatorId,
    generatorVersion: MATH_GENERATOR_VERSION,
    templateId,
    ...(operands && operands.length ? { operands } : {}),
    ...(operator ? { operator } : {}),
    tags
  };
}

function validateRequest(input: GenerateMathProblemSetInput): Result<void> {
  if (!input.childId.trim() || input.expectedChildProfileVersion < 1 || !Number.isInteger(input.expectedChildProfileVersion)) {
    return err(wonderError('SCHEMA_INVALID', 'Child and profile-version details are invalid.'));
  }
  if (!Number.isInteger(input.problemCount) || input.problemCount < 1 || input.problemCount > 50) {
    return err(wonderError('MATH_PROBLEM_INVALID', 'A problem set must contain between 1 and 50 problems.'));
  }
  if (input.conceptIds.length < 1 || input.conceptIds.length > 12 || new Set(input.conceptIds).size !== input.conceptIds.length) {
    return err(wonderError('MATH_PROBLEM_INVALID', 'Choose between 1 and 12 unique registered concepts.'));
  }
  for (const conceptId of input.conceptIds) {
    if (!hasMathConcept(conceptId)) return err(wonderError('MATH_CONCEPT_NOT_FOUND', 'A requested concept is not registered.'));
    if (!getMathConcept(conceptId).ageBands.includes(input.ageBand)) {
      return err(wonderError('MATH_PROBLEM_INVALID', `${conceptId} is outside the requested age band.`));
    }
  }
  if (!input.seed.trim() || input.seed.length > 200 || !input.idempotencyKey.trim() || input.idempotencyKey.length > 200) {
    return err(wonderError('SCHEMA_INVALID', 'Seed or idempotency key is invalid.'));
  }
  return ok(undefined);
}

function randomSeedNumber(seed: string): number {
  return Number.parseInt(stableHash(seed).slice(0, 8), 16) >>> 0;
}

function capitalize(value: string): string { return value.charAt(0).toUpperCase() + value.slice(1); }
