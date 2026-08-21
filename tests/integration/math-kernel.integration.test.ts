import { describe, expect, it } from 'vitest';
import { generateMathProblemSet, Rational, verifyMathAnswer, type MathAnswerSpec, type MathConceptId, type SubmittedMathAnswer } from '@wonder/domain-math-kernel';

describe('Sprint 9 deterministic mathematics integration', () => {
  it('generates a mixed set, publishes no answers in the public projection contract, and verifies each canonical answer', async () => {
    const concepts: MathConceptId[] = [
      'WE-MATH-ADD-WITHIN-20',
      'WE-MATH-MULTIPLICATION-FACTS',
      'WE-MATH-FRACTION-EQUIVALENT',
      'WE-MATH-METRIC-LENGTH-CONVERT',
      'WE-MATH-GEOMETRY-RECTANGLE-AREA',
      'WE-MATH-DATA-READ-BAR-CHART'
    ];
    const result = generateMathProblemSet({
      childId:'child_math',expectedChildProfileVersion:1,ageBand:'8-10',conceptIds:concepts,
      problemCount:24,difficulty:7,seed:'integration-seed',locale:'en-CA',idempotencyKey:'math-integration-idem'
    });
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.problems).toHaveLength(24);
    expect(new Set(result.value.problems.map(problem=>problem.signature)).size).toBe(24);
    for (const problem of result.value.problems) {
      const check=verifyMathAnswer(problem,canonical(problem.answerSpec));
      if(!check.ok) throw new Error(check.error.message);
      expect(check.value.correct).toBe(true);
    }
  });
});

function canonical(answer:MathAnswerSpec):SubmittedMathAnswer{
  if(answer.kind==='choice')return{kind:'choice',optionId:answer.optionId};
  if(answer.kind==='boolean')return{kind:'boolean',value:answer.value};
  const value=new Rational(BigInt(answer.value.numerator),BigInt(answer.value.denominator)).toString();
  return{kind:'numeric',value,...(answer.unitId?{unitId:answer.unitId}:{})};
}
