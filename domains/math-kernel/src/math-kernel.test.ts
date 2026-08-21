import { describe, expect, it } from 'vitest';
import { MATH_CONCEPTS } from './catalog.js';
import { generateMathProblem, generateMathProblemSet } from './generators.js';
import { rectangleArea, rectanglePerimeter } from './geometry.js';
import { Rational, evaluateExpression, literal, operation, rational } from './rational.js';
import { convertQuantity } from './units.js';
import { verifyMathAnswer } from './verification.js';
import type { MathAgeBand, MathAnswerSpec, MathConceptId, SubmittedMathAnswer } from './types.js';

describe('Wonder Math deterministic kernel', () => {
  it('normalizes exact fractions and decimals without floating-point drift', () => {
    expect(Rational.parse('0.1').ok).toBe(true);
    const tenth = Rational.parse('0.1');
    const fifth = Rational.parse('1/5');
    if (!tenth.ok || !fifth.ok) throw new Error('parse failed');
    expect(tenth.value.add(fifth.value).toString()).toBe('3/10');
    expect(new Rational(2n, 4n).toString()).toBe('1/2');
  });

  it('evaluates expression trees exactly and blocks division by zero', () => {
    const expression = operation('divide', operation('add', literal(1), literal(2)), literal(4));
    expect(evaluateExpression(expression)).toEqual({ ok: true, value: { numerator: '3', denominator: '4' } });
    expect(evaluateExpression(operation('divide', literal(5), literal(0))).ok).toBe(false);
  });

  it('converts compatible units exactly and rejects incompatible dimensions', () => {
    expect(convertQuantity({ value: rational(2), unitId: 'metre' }, 'centimetre')).toEqual({
      ok: true,
      value: { value: rational(200), unitId: 'centimetre' }
    });
    expect(convertQuantity({ value: rational(2), unitId: 'metre' }, 'gram').ok).toBe(false);
  });

  it('computes rectangle perimeter and area with distinct units', () => {
    const length = { value: rational(7), unitId: 'centimetre' as const };
    const width = { value: rational(4), unitId: 'centimetre' as const };
    expect(rectanglePerimeter(length, width)).toEqual({ value: rational(22), unitId: 'centimetre' });
    expect(rectangleArea(length, width)).toEqual({ value: rational(28), unitId: 'square-centimetre' });
  });

  it('generates the same problem set for the same seed and inputs', () => {
    const input = {
      childId: 'child_test', expectedChildProfileVersion: 1, ageBand: '8-10' as const,
      conceptIds: ['WE-MATH-ADD-WITHIN-20', 'WE-MATH-FRACTION-EQUIVALENT', 'WE-MATH-GEOMETRY-RECTANGLE-AREA'] as MathConceptId[],
      problemCount: 12, difficulty: 7 as const, seed: 'repeatable-seed', locale: 'en-CA', idempotencyKey: 'idem-repeatable'
    };
    const first = generateMathProblemSet(input);
    const second = generateMathProblemSet(input);
    expect(first).toEqual(second);
  });

  it('does not repeat a problem signature inside a generated set', () => {
    const result = generateMathProblemSet({
      childId: 'child_test', expectedChildProfileVersion: 1, ageBand: '8-10',
      conceptIds: ['WE-MATH-MULTIPLICATION-FACTS', 'WE-MATH-FRACTION-IDENTIFY', 'WE-MATH-DATA-READ-BAR-CHART'],
      problemCount: 30, difficulty: 8, seed: 'unique-problems', locale: 'en-CA', idempotencyKey: 'idem-unique'
    });
    if (!result.ok) throw new Error(result.error.message);
    expect(new Set(result.value.problems.map(problem => problem.signature)).size).toBe(result.value.problems.length);
  });

  it('accepts every generated canonical answer across all registered concepts', () => {
    for (const concept of MATH_CONCEPTS) {
      for (const ageBand of concept.ageBands) {
        for (let sample = 0; sample < 20; sample += 1) {
          const generated = generateMathProblem(concept.id, ageBand, 6, `${concept.id}:${ageBand}:${sample}`);
          if (!generated.ok) throw new Error(generated.error.message);
          const answer = canonicalSubmission(generated.value.answerSpec);
          const checked = verifyMathAnswer(generated.value, answer);
          if (!checked.ok) throw new Error(checked.error.message);
          expect(checked.value.correct, `${concept.id} sample ${sample}`).toBe(true);
        }
      }
    }
  });

  it('never generates division by zero, negative elementary subtraction, or duplicate choices', () => {
    const concepts: MathConceptId[] = ['WE-MATH-SUBTRACT-WITHIN-20', 'WE-MATH-DIVIDE-EQUAL-SHARES', 'WE-MATH-FRACTION-COMPARE-COMMON-DENOMINATOR'];
    for (const conceptId of concepts) {
      const ageBand: MathAgeBand = conceptId.includes('FRACTION') ? '8-10' : '6-7';
      for (let sample = 0; sample < 250; sample += 1) {
        const generated = generateMathProblem(conceptId, ageBand, 9, `${conceptId}:${sample}`);
        if (!generated.ok) throw new Error(generated.error.message);
        const problem = generated.value;
        if (problem.answerSpec.kind === 'rational') expect(BigInt(problem.answerSpec.value.denominator)).not.toBe(0n);
        if (conceptId.includes('SUBTRACT') && problem.answerSpec.kind === 'rational') expect(BigInt(problem.answerSpec.value.numerator)).toBeGreaterThanOrEqual(0n);
        expect(new Set(problem.options.map(option => option.label)).size).toBe(problem.options.length);
      }
    }
  });

  it('classifies common deterministic misconception patterns without labelling the child', () => {
    const generated = generateMathProblem('WE-MATH-GEOMETRY-RECTANGLE-AREA', '8-10', 6, 'area-vs-perimeter');
    if (!generated.ok) throw new Error(generated.error.message);
    const dimensions = generated.value.metadata.operands?.map(value => Rational.from(value));
    if (!dimensions?.[0] || !dimensions[1]) throw new Error('missing dimensions');
    const perimeter = dimensions[0].add(dimensions[1]).multiply(new Rational(2n));
    const checked = verifyMathAnswer(generated.value, { kind: 'numeric', value: perimeter.toString(), unitId: 'square-centimetre' });
    if (!checked.ok) throw new Error(checked.error.message);
    expect(checked.value.correct).toBe(false);
    expect(checked.value.mistake?.code).toBe('perimeter_area_confusion');
    expect(checked.value.mistake?.alternativeExplanations.length).toBeGreaterThan(0);
  });

  it('rejects age-incompatible concepts instead of silently lowering the standard', () => {
    expect(generateMathProblem('WE-MATH-GEOMETRY-RECTANGLE-AREA', '4-5', 4, 'too-young').ok).toBe(false);
  });
});

function canonicalSubmission(answer: MathAnswerSpec): SubmittedMathAnswer {
  if (answer.kind === 'choice') return { kind: 'choice', optionId: answer.optionId };
  if (answer.kind === 'boolean') return { kind: 'boolean', value: answer.value };
  const value = new Rational(BigInt(answer.value.numerator), BigInt(answer.value.denominator)).toString();
  return { kind: 'numeric', value, ...(answer.unitId ? { unitId: answer.unitId } : {}) };
}
