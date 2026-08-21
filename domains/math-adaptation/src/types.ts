import type { MathAgeBand, MathConceptId, MathDifficulty, MathMistakeClassification } from '@wonder/domain-math-kernel';

export type AssistanceLevel = 'independent' | 'hint' | 'guided_steps' | 'shown_solution';
export type EvidenceValidity = 'valid' | 'noisy' | 'excluded';
export type EvidenceConfidence = 'insufficient' | 'emerging' | 'supported' | 'strong' | 'disputed';
export type LearningStage = 'unseen' | 'introduced' | 'guided' | 'independent' | 'retained' | 'transferred';
export type AdaptationAction =
  | 'introduce'
  | 'repeat_similar'
  | 'alternate_representation'
  | 'prerequisite_probe'
  | 'transfer_check'
  | 'retention_review'
  | 'advance'
  | 'pause'
  | 'no_action';

export interface RawAttemptEvidence {
  evidenceId: string;
  answerCheckId: string;
  childId: string;
  conceptId: MathConceptId;
  problemId: string;
  problemSignature: string;
  difficulty: MathDifficulty;
  ageBand: MathAgeBand;
  correct: boolean;
  assistance: AssistanceLevel;
  hintCount: number;
  retryOrdinal: number;
  elapsedMs?: number;
  isTransfer: boolean;
  isRetention: boolean;
  readingSupportUsed: boolean;
  motorSupportUsed: boolean;
  interrupted: boolean;
  mistake?: MathMistakeClassification;
  occurredAt: string;
}

export interface NormalizedAttemptEvidence extends RawAttemptEvidence {
  validity: EvidenceValidity;
  validityReasons: string[];
  independenceWeight: number;
  evidenceWeight: number;
  successContribution: number;
  failureContribution: number;
}

export interface ConceptEvidenceSnapshot {
  childId: string;
  conceptId: MathConceptId;
  version: number;
  confidence: EvidenceConfidence;
  stage: LearningStage;
  evidenceCount: number;
  validEvidenceCount: number;
  independentAttempts: number;
  independentSuccesses: number;
  guidedSuccesses: number;
  transferSuccesses: number;
  retentionSuccesses: number;
  distinctProblemSignatures: number;
  successScore: number;
  failureScore: number;
  evidenceBalance: number;
  latestEvidenceAt?: string;
  nextReviewAt?: string;
  reasonCodes: string[];
  evidenceIds: string[];
  snapshotVersion: string;
}

export interface MisconceptionHypothesis {
  hypothesisId: string;
  childId: string;
  conceptId: MathConceptId;
  code: MathMistakeClassification['code'];
  status: 'provisional' | 'supported' | 'disputed' | 'superseded';
  confidence: number;
  supportingEvidenceIds: string[];
  counterEvidenceIds: string[];
  distinctProblemSignatures: number;
  explanation: string;
  expiresAt: string;
  hypothesisVersion: string;
}

export interface AdaptationDecision {
  decisionId: string;
  childId: string;
  selectedConceptId: MathConceptId;
  requestedConceptId?: MathConceptId;
  action: AdaptationAction;
  targetDifficulty: MathDifficulty;
  representationPreference: 'default' | 'visual' | 'symbolic' | 'real_world';
  reasonCodes: string[];
  evidenceIds: string[];
  hypothesisIds: string[];
  explanation: string;
  validUntil: string;
  selectorVersion: string;
}

export interface MathematicalDnaProfile {
  childId: string;
  generatedAt: string;
  profileVersion: string;
  concepts: ConceptEvidenceSnapshot[];
  activeHypotheses: MisconceptionHypothesis[];
  notices: string[];
}

export interface ParentMathSummary {
  childId: string;
  generatedAt: string;
  headline: string;
  observations: string[];
  nextSteps: string[];
  uncertaintyNotice: string;
}

export interface AttemptContextInput {
  assistance: AssistanceLevel;
  hintCount: number;
  retryOrdinal: number;
  elapsedMs?: number;
  isTransfer?: boolean;
  isRetention?: boolean;
  readingSupportUsed?: boolean;
  motorSupportUsed?: boolean;
  interrupted?: boolean;
}

export interface RecordAnswerEvidenceInput extends AttemptContextInput {
  answerCheckId: string;
  childId: string;
  idempotencyKey: string;
}


export interface ResetMathAdaptationInput {
  childId: string;
  conceptId: MathConceptId;
  reason: string;
  idempotencyKey: string;
}

export interface RequestNextPracticeInput {
  childId: string;
  ageBand: MathAgeBand;
  requestedConceptId?: MathConceptId;
  idempotencyKey: string;
}
