import { describe, expect, it } from 'vitest';
import {
  buildConceptSnapshot,
  buildMisconceptionHypotheses,
  buildParentSummary,
  normalizeAttempt,
  selectNextPractice,
  type MathematicalDnaProfile,
  type RawAttemptEvidence
} from '@wonder/domain-math-adaptation';

function attempt(id:string, correct:boolean, overrides:Partial<RawAttemptEvidence>={}):RawAttemptEvidence {
  return {
    evidenceId:`e_${id}`,answerCheckId:`c_${id}`,childId:'child_adaptive',conceptId:'WE-MATH-PLACE-VALUE-TENS-ONES',
    problemId:`p_${id}`,problemSignature:`sig_${id}`,difficulty:5,ageBand:'6-7',correct,assistance:'independent',hintCount:0,retryOrdinal:0,
    isTransfer:false,isRetention:false,readingSupportUsed:false,motorSupportUsed:false,interrupted:false,
    occurredAt:`2026-07-${String(10+Number(id)).padStart(2,'0')}T12:00:00.000Z`,...overrides
  };
}

describe('Sprint 10 adaptive mathematics integration',()=>{
  it('moves from insufficient evidence to transfer check without creating a permanent label',()=>{
    const first=buildConceptSnapshot('child_adaptive','WE-MATH-PLACE-VALUE-TENS-ONES',[normalizeAttempt(attempt('1',true))]);
    expect(first.confidence).toBe('insufficient');
    const evidence=[attempt('1',true),attempt('2',true),attempt('3',true)].map(normalizeAttempt);
    const supported=buildConceptSnapshot('child_adaptive','WE-MATH-PLACE-VALUE-TENS-ONES',evidence);
    const decision=selectNextPractice({childId:'child_adaptive',ageBand:'6-7',requestedConceptId:supported.conceptId,snapshots:[supported],hypotheses:[],now:new Date('2026-07-17T12:00:00Z')});
    expect(decision.action).toBe('transfer_check');
    expect(decision.reasonCodes).toContain('TRANSFER_NOT_YET_CONFIRMED');
  });

  it('uses repeated distinct evidence for a hypothesis and communicates uncertainty safely',()=>{
    const mistake={code:'place_value_position_confusion' as const,confidence:.8,evidence:['digit moved'],alternativeExplanations:['Use place-value blocks.']};
    const evidence=[attempt('1',false,{mistake}),attempt('2',false,{mistake}),attempt('3',true)].map(normalizeAttempt);
    const snapshot=buildConceptSnapshot('child_adaptive','WE-MATH-PLACE-VALUE-TENS-ONES',evidence);
    const hypotheses=buildMisconceptionHypotheses('child_adaptive',snapshot.conceptId,evidence,new Date('2026-07-17T12:00:00Z'));
    const profile:MathematicalDnaProfile={childId:'child_adaptive',generatedAt:'2026-07-17T12:00:00.000Z',profileVersion:'mathematical-dna-1.0.0',concepts:[snapshot],activeHypotheses:hypotheses,notices:[]};
    const summary=buildParentSummary(profile);
    expect(summary.uncertaintyNotice).toContain('not a permanent ability');
    expect(summary.nextSteps.join(' ')).toContain('place-value');
  });
});
