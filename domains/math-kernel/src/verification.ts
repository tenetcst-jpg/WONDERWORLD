import { err, ok, wonderError, type Result } from '@wonder/result-types';
import { Rational } from './rational.js';
import { convertQuantity, hasMathUnit, UNIT_DEFINITIONS } from './units.js';
import type {
  GeneratedMathProblem,
  MathAnswerCheck,
  MathAnswerSpec,
  MathMistakeClassification,
  MathUnitId,
  SubmittedMathAnswer
} from './types.js';

export const MATH_VERIFICATION_VERSION = 'math-verifier-1.0.0';

export function verifyMathAnswer(
  problem: GeneratedMathProblem,
  submitted: SubmittedMathAnswer,
  revealSolution = false
): Result<MathAnswerCheck> {
  if (problem.answerSpec.kind === 'choice') {
    if (submitted.kind !== 'choice') return ok(unsupported(revealSolution, problem));
    const correct = submitted.optionId === problem.answerSpec.optionId;
    return ok({
      correct,
      normalizedSubmittedAnswer: { kind: 'choice', optionId: submitted.optionId },
      feedbackCode: correct ? 'correct' : 'try_again',
      ...(!correct ? { mistake: unclassified('The selected option does not match the verified option.') } : {}),
      ...(revealSolution ? { workedSolution: problem.workedSolution } : {}),
      verificationVersion: MATH_VERIFICATION_VERSION
    });
  }

  if (problem.answerSpec.kind === 'boolean') {
    if (submitted.kind !== 'boolean') return ok(unsupported(revealSolution, problem));
    const correct = submitted.value === problem.answerSpec.value;
    return ok({
      correct,
      normalizedSubmittedAnswer: { kind: 'boolean', value: submitted.value },
      feedbackCode: correct ? 'correct' : 'try_again',
      ...(!correct ? { mistake: unclassified('The true-or-false choice does not match the verified result.') } : {}),
      ...(revealSolution ? { workedSolution: problem.workedSolution } : {}),
      verificationVersion: MATH_VERIFICATION_VERSION
    });
  }

  if (submitted.kind !== 'numeric') return ok(unsupported(revealSolution, problem));
  if (submitted.unitId && !hasMathUnit(String(submitted.unitId))) {
    return ok({
      correct: false,
      feedbackCode: 'wrong_unit',
      mistake: {
        code: 'unit_dimension_mismatch',
        confidence: 1,
        evidence: ['The submitted unit is not registered in the certified unit catalog.'],
        alternativeExplanations: ['The unit may have been typed or selected incorrectly.']
      },
      ...(revealSolution ? { workedSolution: problem.workedSolution } : {}),
      verificationVersion: MATH_VERIFICATION_VERSION
    });
  }
  const parsed = Rational.parse(submitted.value);
  if (!parsed.ok) {
    return ok({
      correct: false,
      feedbackCode: 'invalid_format',
      ...(revealSolution ? { workedSolution: problem.workedSolution } : {}),
      verificationVersion: MATH_VERIFICATION_VERSION
    });
  }

  const expected = Rational.from(problem.answerSpec.value);
  let normalized = parsed.value;
  let normalizedUnit = submitted.unitId ?? problem.answerSpec.unitId;

  if (problem.answerSpec.unitId && submitted.unitId && submitted.unitId !== problem.answerSpec.unitId) {
    const sourceDefinition = UNIT_DEFINITIONS[submitted.unitId];
    const targetDefinition = UNIT_DEFINITIONS[problem.answerSpec.unitId];
    if (sourceDefinition.dimension !== targetDefinition.dimension) {
      return ok({
        correct: false,
        normalizedSubmittedAnswer: { kind: 'rational', value: normalized.toValue(), unitId: submitted.unitId, acceptedEquivalentForms: true },
        feedbackCode: 'wrong_unit',
        mistake: {
          code: 'unit_dimension_mismatch',
          confidence: 1,
          evidence: [`Submitted ${sourceDefinition.dimension}; expected ${targetDefinition.dimension}.`],
          alternativeExplanations: []
        },
        ...(revealSolution ? { workedSolution: problem.workedSolution } : {}),
        verificationVersion: MATH_VERIFICATION_VERSION
      });
    }
    const converted = convertQuantity({ value: normalized.toValue(), unitId: submitted.unitId }, problem.answerSpec.unitId);
    if (!converted.ok) return err(wonderError('MATH_UNIT_INCOMPATIBLE', 'The submitted unit cannot be converted.'));
    normalized = Rational.from(converted.value.value);
    normalizedUnit = problem.answerSpec.unitId;
  }

  const tolerance = problem.answerSpec.tolerance ? Rational.from(problem.answerSpec.tolerance) : Rational.zero();
  const correct = normalized.subtract(expected).abs().compare(tolerance) <= 0;
  const normalizedAnswer: MathAnswerSpec = {
    kind: 'rational',
    value: normalized.toValue(),
    ...(normalizedUnit ? { unitId: normalizedUnit } : {}),
    acceptedEquivalentForms: true
  };

  return ok({
    correct,
    normalizedSubmittedAnswer: normalizedAnswer,
    feedbackCode: correct ? 'correct' : 'try_again',
    ...(!correct ? { mistake: classifyMathMistake(problem, normalized, submitted.unitId) } : {}),
    ...(revealSolution ? { workedSolution: problem.workedSolution } : {}),
    verificationVersion: MATH_VERIFICATION_VERSION
  });
}

export function classifyMathMistake(
  problem: GeneratedMathProblem,
  submitted: Rational,
  submittedUnitId?: MathUnitId
): MathMistakeClassification {
  const operands = problem.metadata.operands?.map(value => Rational.from(value)) ?? [];
  const expected = problem.answerSpec.kind === 'rational' ? Rational.from(problem.answerSpec.value) : undefined;
  if (!expected) return unclassified('The answer type does not support numeric mistake classification.');

  if (submitted.subtract(expected).abs().equals(Rational.one())) {
    return classification('off_by_one', 0.78, ['Submitted answer is exactly one away from the verified answer.'], ['Counting slip', 'Motor-entry slip']);
  }

  const [left, right, third] = operands;
  if (left && right && problem.metadata.operator) {
    const operationConfusions: Rational[] = [];
    if (problem.metadata.operator !== 'add') operationConfusions.push(left.add(right));
    if (problem.metadata.operator !== 'subtract') operationConfusions.push(left.subtract(right), right.subtract(left));
    if (problem.metadata.operator !== 'multiply') operationConfusions.push(left.multiply(right));
    if (problem.metadata.operator !== 'divide' && right.numerator !== 0n) operationConfusions.push(left.divide(right));
    if (operationConfusions.some(value => value.equals(submitted))) {
      return classification('operation_confusion', 0.86, ['Submitted value matches a different operation applied to the same operands.'], ['Prompt-reading error']);
    }
  }

  if (problem.metadata.operator === 'add' && left?.isInteger() && right?.isInteger()) {
    const a = Number(left.numerator);
    const b = Number(right.numerator);
    const withoutCarry = (Math.floor(a / 10) + Math.floor(b / 10)) * 10 + ((a % 10 + b % 10) % 10);
    if (submitted.equals(new Rational(BigInt(withoutCarry)))) {
      return classification('ignored_regrouping', 0.92, ['The ones digits were added without carrying the new ten.'], ['Place-value confusion']);
    }
  }

  if (problem.metadata.operator === 'multiply' && left && right) {
    if (submitted.equals(left.add(right))) {
      return classification('operation_confusion', 0.92, ['The factors were added instead of multiplied.'], ['Symbol-reading error']);
    }
    if (submitted.equals(left.multiply(right.subtract(Rational.one()))) || submitted.equals(right.multiply(left.subtract(Rational.one())))) {
      return classification('partial_fact', 0.82, ['The answer matches one fewer equal group.'], ['Counting one group twice or skipping one group']);
    }
  }

  if (problem.metadata.operator === 'divide' && left && right) {
    if (submitted.equals(left.multiply(right))) {
      return classification('reversed_operation', 0.9, ['The dividend and divisor were multiplied instead of divided.'], ['Fact-family confusion']);
    }
    if (left.numerator !== 0n && submitted.equals(right.divide(left))) {
      return classification('reversed_operation', 0.88, ['The dividend and divisor appear to have been reversed.'], ['Prompt-reading error']);
    }
  }

  if (problem.conceptId === 'WE-MATH-FRACTION-IDENTIFY' && left && right) {
    if (submitted.equals(left)) return classification('fraction_numerator_only', 0.94, ['Only the shaded-part count was entered.'], ['Fraction notation not yet secure']);
    if (submitted.equals(right)) return classification('fraction_denominator_only', 0.94, ['Only the total-part count was entered.'], ['Fraction notation not yet secure']);
  }

  if (problem.conceptId === 'WE-MATH-FRACTION-EQUIVALENT' && left && right && third) {
    if (submitted.equals(left)) return classification('fraction_scale_factor_missed', 0.93, ['The denominator was scaled but the numerator was left unchanged.'], ['Equivalent-fraction rule not applied to both parts']);
    if (submitted.equals(left.add(third))) return classification('operation_confusion', 0.76, ['The scale factor was added instead of multiplied.'], ['Symbol or procedure confusion']);
  }

  if (problem.metadata.expectedUnitId && problem.metadata.sourceUnitId && submittedUnitId === problem.metadata.sourceUnitId) {
    if (left && submitted.equals(left)) {
      return classification('unit_conversion_omitted', 0.96, ['The numerical value was copied without applying the unit scale.'], ['Unit label overlooked']);
    }
  }

  if ((problem.conceptId === 'WE-MATH-GEOMETRY-RECTANGLE-PERIMETER' || problem.conceptId === 'WE-MATH-GEOMETRY-RECTANGLE-AREA') && left && right) {
    const otherMeasure = problem.conceptId.endsWith('PERIMETER')
      ? left.multiply(right)
      : left.add(right).multiply(new Rational(2n));
    if (submitted.equals(otherMeasure)) {
      return classification('perimeter_area_confusion', 0.97, ['The submitted value matches the other rectangle measure.'], ['Formula-selection error']);
    }
  }

  if (problem.metadata.generatorId === 'place-value' && left && right) {
    const number = Number(left.numerator);
    const place = Number(right.numerator);
    const digitOnly = Math.floor(number / place) % 10;
    if (submitted.equals(new Rational(BigInt(digitOnly)))) {
      return classification('place_value_position_confusion', 0.95, ['The digit was entered instead of its place value.'], ['Prompt interpretation']);
    }
  }

  if (problem.metadata.sequenceRule && left) {
    const rule = problem.metadata.sequenceRule;
    const amount = Rational.from(rule.amount);
    const lastOperand = operands.at(-1);
    if (lastOperand) {
      const opposite = rule.type === 'add' ? lastOperand.subtract(amount) : rule.type === 'subtract' ? lastOperand.add(amount) : lastOperand.add(amount);
      if (submitted.equals(opposite)) {
        return classification('pattern_rule_misapplied', 0.83, ['The detected pattern rule appears to have been applied in the opposite way.'], ['Sequence-reading error']);
      }
    }
  }

  return unclassified('The submitted value does not match a registered misconception pattern.');
}

function unsupported(revealSolution: boolean, problem: GeneratedMathProblem): MathAnswerCheck {
  return {
    correct: false,
    feedbackCode: 'unsupported_answer_type',
    ...(revealSolution ? { workedSolution: problem.workedSolution } : {}),
    verificationVersion: MATH_VERIFICATION_VERSION
  };
}

function classification(
  code: MathMistakeClassification['code'],
  confidence: number,
  evidence: string[],
  alternativeExplanations: string[]
): MathMistakeClassification {
  return { code, confidence, evidence, alternativeExplanations };
}

function unclassified(evidence: string): MathMistakeClassification {
  return {
    code: 'unclassified',
    confidence: 0.25,
    evidence: [evidence],
    alternativeExplanations: ['The child may have guessed, misread, mistyped, or used an unregistered strategy.']
  };
}
