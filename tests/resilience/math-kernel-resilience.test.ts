import { describe, expect, it } from 'vitest';
import { generateMathProblem, MATH_CONCEPTS, Rational, verifyMathAnswer, type MathAnswerSpec, type SubmittedMathAnswer } from '@wonder/domain-math-kernel';

describe('Sprint 9 deterministic mathematics resilience', () => {
  it('replays 2,000 generated problems without invalid canonical answers or unstable signatures', () => {
    let count=0;
    outer: for(const concept of MATH_CONCEPTS){
      for(const ageBand of concept.ageBands){
        for(let sample=0;sample<100;sample+=1){
          const seed=`replay:${concept.id}:${ageBand}:${sample}`;
          const first=generateMathProblem(concept.id,ageBand,8,seed);
          const second=generateMathProblem(concept.id,ageBand,8,seed);
          if(!first.ok||!second.ok)throw new Error('generation failed');
          expect(first.value).toEqual(second.value);
          const check=verifyMathAnswer(first.value,canonical(first.value.answerSpec));
          if(!check.ok)throw new Error(check.error.message);
          expect(check.value.correct).toBe(true);
          count+=1;
          if(count>=2000)break outer;
        }
      }
    }
    expect(count).toBe(2000);
  });
});

function canonical(answer:MathAnswerSpec):SubmittedMathAnswer{
  if(answer.kind==='choice')return{kind:'choice',optionId:answer.optionId};
  if(answer.kind==='boolean')return{kind:'boolean',value:answer.value};
  const value=new Rational(BigInt(answer.value.numerator),BigInt(answer.value.denominator)).toString();
  return{kind:'numeric',value,...(answer.unitId?{unitId:answer.unitId}:{})};
}
