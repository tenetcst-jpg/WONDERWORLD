import { createHash } from 'node:crypto';
import type { MathMistakeClassification } from '@wonder/domain-math-kernel';
import type { MisconceptionHypothesis, NormalizedAttemptEvidence } from './types.js';
export const HYPOTHESIS_ENGINE_VERSION = 'math-hypothesis-1.0.0';

export function buildMisconceptionHypotheses(childId: string, conceptId: NormalizedAttemptEvidence['conceptId'], attempts: readonly NormalizedAttemptEvidence[], now: Date): MisconceptionHypothesis[] {
  const relevant = attempts.filter(item => item.childId === childId && item.conceptId === conceptId && item.validity !== 'excluded');
  const codes = new Set(relevant.flatMap(item => item.mistake ? [item.mistake.code] : []));
  const result: MisconceptionHypothesis[] = [];
  for (const code of [...codes].sort()) {
    const support = relevant.filter(item => !item.correct && item.mistake?.code === code);
    const counter = relevant.filter(item => item.correct && item.assistance === 'independent');
    const signatures = new Set(support.map(item => item.problemSignature)).size;
    const confidence = Math.max(0.1, Math.min(0.95, 0.25 + support.length * 0.22 + Math.max(0, signatures - 1) * 0.12 - counter.slice(-3).length * 0.12));
    const status: MisconceptionHypothesis['status'] = support.length >= 2 && signatures >= 2 && confidence >= 0.6 ? 'supported' : counter.length >= 3 && support.length <= 1 ? 'disputed' : 'provisional';
    result.push({
      hypothesisId: `mhyp_${createHash('sha256').update(`${childId}:${conceptId}:${code}:${support.map(x=>x.evidenceId).join(',')}:${counter.map(x=>x.evidenceId).join(',')}:${status}`).digest('hex').slice(0,24)}`,
      childId, conceptId, code, status, confidence: Math.round(confidence*1000)/1000,
      supportingEvidenceIds: support.map(item => item.evidenceId),
      counterEvidenceIds: counter.slice(-5).map(item => item.evidenceId),
      distinctProblemSignatures: signatures,
      explanation: explanation(code),
      expiresAt: new Date(now.getTime()+30*86_400_000).toISOString(),
      hypothesisVersion: HYPOTHESIS_ENGINE_VERSION
    });
  }
  return result;
}
function explanation(code: MathMistakeClassification['code']): string {
  const text: Record<MathMistakeClassification['code'],string> = {
    off_by_one:'Recent answers may reflect an off-by-one pattern. The next questions should distinguish counting from calculation.',
    operation_confusion:'Recent answers may reflect confusion about which operation the question is asking for.',
    ignored_regrouping:'Recent answers may need a place-value or regrouping representation.',
    reversed_operation:'Recent answers may reflect reversing the order of a non-commutative operation.',
    partial_fact:'The child may know part of the fact family but needs another representation.',
    fraction_numerator_only:'Recent fraction answers may focus on the numerator without considering the whole.',
    fraction_denominator_only:'Recent fraction answers may focus on the number of parts without the selected parts.',
    fraction_scale_factor_missed:'Equivalent-fraction scaling may need a visual model.',
    unit_conversion_omitted:'Recent answers may omit a required unit conversion.',
    unit_dimension_mismatch:'The selected unit may not match the measured dimension.',
    perimeter_area_confusion:'Area and perimeter may need contrasting visual examples.',
    place_value_position_confusion:'Digit value may need place-value blocks or expanded form.',
    pattern_rule_misapplied:'The pattern rule may need to be stated and checked one step at a time.',
    unclassified:'There is a repeated answer pattern, but there is not enough evidence to name it.'
  };
  return text[code];
}
