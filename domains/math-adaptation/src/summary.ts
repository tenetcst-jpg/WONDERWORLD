import { getMathConcept } from '@wonder/domain-math-kernel';
import type { MathematicalDnaProfile, ParentMathSummary } from './types.js';
export function buildParentSummary(profile: MathematicalDnaProfile): ParentMathSummary {
 const strong=profile.concepts.filter(x=>x.confidence==='strong'||x.confidence==='supported'); const uncertain=profile.concepts.filter(x=>x.confidence==='disputed'); const emerging=profile.concepts.filter(x=>x.confidence==='emerging');
 const observations:string[]=[]; const nextSteps:string[]=[];
 if(strong.length) observations.push(`Recent evidence supports growing independence in ${strong.slice(0,3).map(x=>getMathConcept(x.conceptId).title).join(', ')}.`);
 if(emerging.length) observations.push(`The system is still gathering evidence for ${emerging.slice(0,3).map(x=>getMathConcept(x.conceptId).title).join(', ')}.`);
 if(uncertain.length) nextSteps.push(`Use a different representation for ${uncertain.slice(0,2).map(x=>getMathConcept(x.conceptId).title).join(' and ')} before drawing a conclusion.`);
 const hypothesis=profile.activeHypotheses.find(x=>x.status==='supported'); if(hypothesis) nextSteps.push(hypothesis.explanation);
 if(!observations.length) observations.push('There is not enough reliable evidence yet to summarize a learning pattern.');
 if(!nextSteps.length) nextSteps.push('Continue with short, varied practice and let the system gather independent evidence.');
 return {childId:profile.childId,generatedAt:profile.generatedAt,headline:strong.length?'Math understanding is growing through evidence':'The Math Lab is still learning what support is useful',observations,nextSteps,uncertaintyNotice:'This summary describes recent evidence, not a permanent ability, diagnosis, or prediction.'};
}
