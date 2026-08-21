import { describe, expect, it } from 'vitest';
import { buildConceptSnapshot, normalizeAttempt, selectNextPractice, type RawAttemptEvidence } from '@wonder/domain-math-adaptation';

const make=(id:string,correct:boolean,overrides:Partial<RawAttemptEvidence>={}):RawAttemptEvidence=>({
  evidenceId:id,answerCheckId:`check_${id}`,childId:'child_r',conceptId:'WE-MATH-FRACTION-IDENTIFY',problemId:`p_${id}`,problemSignature:`sig_${id}`,
  difficulty:5,ageBand:'6-7',correct,assistance:'independent',hintCount:0,retryOrdinal:0,isTransfer:false,isRetention:false,
  readingSupportUsed:false,motorSupportUsed:false,interrupted:false,occurredAt:`2026-07-1${id}T12:00:00Z`,...overrides
});

describe('Sprint 10 adaptive mathematics resilience',()=>{
  it('does not let noisy or interrupted sessions snowball into negative adaptation',()=>{
    const evidence=[normalizeAttempt(make('1',false,{interrupted:true})),normalizeAttempt(make('2',false,{assistance:'shown_solution'}))];
    const snapshot=buildConceptSnapshot('child_r','WE-MATH-FRACTION-IDENTIFY',evidence);
    expect(snapshot.confidence).not.toBe('strong');
    expect(snapshot.failureScore).toBeLessThan(1);
  });

  it('selects a prerequisite probe when evidence is disputed and a prerequisite is unsupported',()=>{
    const evidence=[make('1',false),make('2',false),make('3',true)].map(normalizeAttempt);
    const snapshot=buildConceptSnapshot('child_r','WE-MATH-FRACTION-IDENTIFY',evidence);
    const disputed={...snapshot,confidence:'disputed' as const};
    const decision=selectNextPractice({childId:'child_r',ageBand:'6-7',requestedConceptId:disputed.conceptId,snapshots:[disputed],hypotheses:[],now:new Date('2026-07-17T12:00:00Z')});
    expect(decision.action).toBe('prerequisite_probe');
    expect(decision.selectedConceptId).toBe('WE-MATH-DIVIDE-EQUAL-SHARES');
  });
});
