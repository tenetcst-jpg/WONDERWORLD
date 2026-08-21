import type { ConceptEvidenceSnapshot, NormalizedAttemptEvidence, RawAttemptEvidence } from './types.js';

export const EVIDENCE_ENGINE_VERSION = 'math-evidence-1.0.0';

export function normalizeAttempt(raw: RawAttemptEvidence): NormalizedAttemptEvidence {
  const reasons: string[] = [];
  let validity: NormalizedAttemptEvidence['validity'] = 'valid';
  if (raw.interrupted) { validity = 'excluded'; reasons.push('SESSION_INTERRUPTED'); }
  if (raw.assistance === 'shown_solution') { validity = validity === 'excluded' ? validity : 'noisy'; reasons.push('SOLUTION_WAS_SHOWN'); }
  if (raw.retryOrdinal > 5) { validity = validity === 'excluded' ? validity : 'noisy'; reasons.push('MANY_RETRIES'); }
  if (raw.elapsedMs !== undefined && (raw.elapsedMs < 250 || raw.elapsedMs > 3_600_000)) { validity = validity === 'excluded' ? validity : 'noisy'; reasons.push('TIMING_OUTLIER'); }
  if (raw.readingSupportUsed) reasons.push('READING_SUPPORT_USED_NOT_MATH_WEAKNESS');
  if (raw.motorSupportUsed) reasons.push('MOTOR_SUPPORT_USED_NOT_MATH_WEAKNESS');
  const independenceWeight = raw.assistance === 'independent' ? 1 : raw.assistance === 'hint' ? 0.7 : raw.assistance === 'guided_steps' ? 0.35 : 0.1;
  const validityWeight = validity === 'valid' ? 1 : validity === 'noisy' ? 0.35 : 0;
  const evidenceWeight = round(independenceWeight * validityWeight);
  return {
    ...raw,
    validity,
    validityReasons: reasons,
    independenceWeight,
    evidenceWeight,
    successContribution: raw.correct ? evidenceWeight : 0,
    failureContribution: raw.correct ? 0 : round(validityWeight * Math.max(0.35, independenceWeight))
  };
}

export function buildConceptSnapshot(childId: string, conceptId: RawAttemptEvidence['conceptId'], attempts: readonly NormalizedAttemptEvidence[], version = 1): ConceptEvidenceSnapshot {
  const relevant = attempts.filter(item => item.childId === childId && item.conceptId === conceptId);
  const valid = relevant.filter(item => item.validity !== 'excluded');
  const independent = valid.filter(item => item.assistance === 'independent');
  const independentSuccesses = independent.filter(item => item.correct).length;
  const guidedSuccesses = valid.filter(item => item.correct && item.assistance !== 'independent').length;
  const transferSuccesses = valid.filter(item => item.correct && item.isTransfer && item.assistance === 'independent').length;
  const retentionSuccesses = valid.filter(item => item.correct && item.isRetention && item.assistance === 'independent').length;
  const successScore = round(valid.reduce((sum, item) => sum + item.successContribution, 0));
  const failureScore = round(valid.reduce((sum, item) => sum + item.failureContribution, 0));
  const evidenceBalance = round(successScore - failureScore);
  const distinct = new Set(valid.map(item => item.problemSignature)).size;
  const reasonCodes: string[] = [];
  let confidence: ConceptEvidenceSnapshot['confidence'] = 'insufficient';
  let stage: ConceptEvidenceSnapshot['stage'] = valid.length ? 'introduced' : 'unseen';
  if (guidedSuccesses > 0) stage = 'guided';
  if (independentSuccesses >= 2 && distinct >= 2 && evidenceBalance >= 1) { confidence = 'supported'; stage = 'independent'; reasonCodes.push('REPEATED_INDEPENDENT_SUCCESS'); }
  else if (valid.length >= 2) confidence = 'emerging';
  if (retentionSuccesses >= 1 && independentSuccesses >= 3) { stage = 'retained'; reasonCodes.push('RETENTION_CONFIRMED'); }
  if (transferSuccesses >= 1 && independentSuccesses >= 3) { stage = 'transferred'; reasonCodes.push('TRANSFER_CONFIRMED'); }
  if (stage === 'transferred' && evidenceBalance >= 2.5 && distinct >= 4) confidence = 'strong';
  if (failureScore >= successScore + 1.5 && valid.length >= 3) { confidence = 'disputed'; reasonCodes.push('CONFLICTING_OR_NEGATIVE_EVIDENCE'); }
  if (independentSuccesses === 1) reasonCodes.push('LUCKY_GUESS_PROTECTION_ACTIVE');
  if (valid.length < 3) reasonCodes.push('NOT_ENOUGH_EVIDENCE');
  const latest = [...valid].sort((a,b)=>a.occurredAt.localeCompare(b.occurredAt)).at(-1)?.occurredAt;
  return {
    childId, conceptId, version, confidence, stage,
    evidenceCount: relevant.length,
    validEvidenceCount: valid.length,
    independentAttempts: independent.length,
    independentSuccesses, guidedSuccesses, transferSuccesses, retentionSuccesses,
    distinctProblemSignatures: distinct,
    successScore, failureScore, evidenceBalance,
    ...(latest ? { latestEvidenceAt: latest } : {}),
    reasonCodes,
    evidenceIds: valid.slice(-30).map(item => item.evidenceId),
    snapshotVersion: EVIDENCE_ENGINE_VERSION
  };
}
function round(value: number): number { return Math.round(value * 1000) / 1000; }
