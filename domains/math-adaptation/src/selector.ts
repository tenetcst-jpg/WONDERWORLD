import { createHash } from 'node:crypto';
import { getMathConcept, type MathAgeBand, type MathConceptId, type MathDifficulty } from '@wonder/domain-math-kernel';
import { dependentsOf, prerequisitesOf } from './knowledge-graph.js';
import { isReviewDue } from './scheduler.js';
import type { AdaptationDecision, ConceptEvidenceSnapshot, MisconceptionHypothesis } from './types.js';
export const SELECTOR_VERSION = 'math-selector-1.0.0';

export interface SelectNextInput { childId:string; ageBand:MathAgeBand; requestedConceptId?:MathConceptId; snapshots:ConceptEvidenceSnapshot[]; hypotheses:MisconceptionHypothesis[]; now:Date; }
export function selectNextPractice(input: SelectNextInput): AdaptationDecision {
  const byId = new Map(input.snapshots.map(item=>[item.conceptId,item]));
  const selected = input.requestedConceptId ?? chooseFoundation(input.ageBand, byId);
  const snapshot = byId.get(selected);
  const activeHypotheses = input.hypotheses.filter(item=>item.conceptId===selected && item.status==='supported');
  let action: AdaptationDecision['action']='introduce'; let concept=selected; let difficulty:MathDifficulty=3; let representation:AdaptationDecision['representationPreference']='default'; const reasons:string[]=[];
  if (snapshot) {
    difficulty = clampDifficulty(3 + Math.floor(snapshot.evidenceBalance));
    if (activeHypotheses.length) { action='alternate_representation'; representation='visual'; difficulty=clampDifficulty(difficulty-1); reasons.push('SUPPORTED_MISCONCEPTION_HYPOTHESIS'); }
    else if (snapshot.confidence==='disputed') {
      const unmet=prerequisitesOf(selected).find(id => !isSupported(byId.get(id)));
      if (unmet) { action='prerequisite_probe'; concept=unmet; difficulty=clampDifficulty(difficulty-2); reasons.push('PREREQUISITE_EVIDENCE_NEEDED'); }
      else { action='alternate_representation'; representation='visual'; reasons.push('CONFLICTING_EVIDENCE'); }
    }
    else if (isReviewDue(snapshot,input.now)) { action='retention_review'; reasons.push('SPACED_REVIEW_DUE'); }
    else if (snapshot.confidence==='supported' && snapshot.transferSuccesses===0) { action='transfer_check'; representation='real_world'; reasons.push('TRANSFER_NOT_YET_CONFIRMED'); }
    else if (snapshot.confidence==='strong') {
      const next=dependentsOf(selected,input.ageBand).find(id=>!isSupported(byId.get(id)));
      if (next) { action='advance'; concept=next; difficulty=clampDifficulty(difficulty+1); reasons.push('PREREQUISITES_SUPPORTED'); }
      else { action='no_action'; reasons.push('CURRENT_PATHWAY_HAS_NO_UNSUPPORTED_DEPENDENT'); }
    }
    else if (snapshot.guidedSuccesses>0 && snapshot.independentSuccesses<2) { action='repeat_similar'; reasons.push('INDEPENDENCE_NOT_YET_CONFIRMED'); }
    else if (snapshot.validEvidenceCount>0) { action='repeat_similar'; reasons.push('MORE_DISTINCT_EVIDENCE_REQUIRED'); }
  } else reasons.push('NO_PRIOR_EVIDENCE');
  const evidenceIds=snapshot?.evidenceIds.slice(-10)??[]; const hypothesisIds=activeHypotheses.map(x=>x.hypothesisId);
  const basis=`${input.childId}:${concept}:${action}:${difficulty}:${evidenceIds.join(',')}:${hypothesisIds.join(',')}:${SELECTOR_VERSION}`;
  return {
    decisionId:`mdec_${createHash('sha256').update(basis).digest('hex').slice(0,24)}`,
    childId:input.childId, selectedConceptId:concept, ...(input.requestedConceptId?{requestedConceptId:input.requestedConceptId}:{}), action, targetDifficulty:difficulty, representationPreference:representation,
    reasonCodes:reasons, evidenceIds, hypothesisIds,
    explanation:explain(action,concept), validUntil:new Date(input.now.getTime()+24*3_600_000).toISOString(), selectorVersion:SELECTOR_VERSION
  };
}
function isSupported(value?:ConceptEvidenceSnapshot):boolean{return value?.confidence==='supported'||value?.confidence==='strong';}
function clampDifficulty(value:number):MathDifficulty{return Math.max(1,Math.min(10,value)) as MathDifficulty;}
function chooseFoundation(ageBand:MathAgeBand, byId:Map<MathConceptId,ConceptEvidenceSnapshot>):MathConceptId {
 const candidates:MathConceptId[]=ageBand==='2-3'?['WE-MATH-COUNT-TO-10','WE-MATH-GEOMETRY-SHAPE-ATTRIBUTES']:ageBand==='4-5'?['WE-MATH-COUNT-TO-20','WE-MATH-ADD-WITHIN-10']:ageBand==='6-7'?['WE-MATH-ADD-WITHIN-20','WE-MATH-PLACE-VALUE-TENS-ONES']:['WE-MATH-PLACE-VALUE-HUNDREDS','WE-MATH-MULTIPLICATION-FACTS'];
 return candidates.find(id=>!isSupported(byId.get(id)))??candidates[0]!;
}
function explain(action:AdaptationDecision['action'],concept:MathConceptId):string{const title=getMathConcept(concept).title; const map:Record<AdaptationDecision['action'],string>={introduce:`Introduce ${title} with a clear, low-pressure first problem.`,repeat_similar:`Use another distinct ${title} problem to confirm independent understanding.`,alternate_representation:`Teach ${title} through a different representation before checking again.`,prerequisite_probe:`Check a prerequisite that may be affecting ${title}.`,transfer_check:`Check whether ${title} transfers to a different context.`,retention_review:`Revisit ${title} after a spacing interval.`,advance:`Move forward because prerequisite evidence is supported.`,pause:'Pause adaptation because reliable evidence is unavailable.',no_action:'No additional intervention is needed in this pathway right now.'};return map[action];}
