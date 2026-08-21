import { describe, expect, it } from 'vitest';
import { buildConceptSnapshot, normalizeAttempt } from './evidence.js';
import { validateKnowledgeGraph } from './knowledge-graph.js';
import { buildMisconceptionHypotheses } from './misconception.js';
import { selectNextPractice } from './selector.js';
import type { RawAttemptEvidence } from './types.js';
const base=(id:string,correct:boolean,overrides:Partial<RawAttemptEvidence>={}):RawAttemptEvidence=>({evidenceId:id,answerCheckId:`check_${id}`,childId:'child_1',conceptId:'WE-MATH-ADD-WITHIN-20',problemId:`problem_${id}`,problemSignature:`signature_${id}`,difficulty:5,ageBand:'6-7',correct,assistance:'independent',hintCount:0,retryOrdinal:0,isTransfer:false,isRetention:false,readingSupportUsed:false,motorSupportUsed:false,interrupted:false,occurredAt:`2026-07-${String(10+Number(id.replace(/\D/g,'')||0)).padStart(2,'0')}T12:00:00.000Z`,...overrides});
describe('adaptive math engine',()=>{
 it('has an acyclic prerequisite graph',()=>expect(validateKnowledgeGraph().valid).toBe(true));
 it('does not convert a single correct answer into mastery',()=>{const snapshot=buildConceptSnapshot('child_1','WE-MATH-ADD-WITHIN-20',[normalizeAttempt(base('1',true))]);expect(snapshot.confidence).toBe('insufficient');expect(snapshot.reasonCodes).toContain('LUCKY_GUESS_PROTECTION_ACTIVE');});
 it('supports a concept only after repeated distinct independent evidence',()=>{const attempts=[base('1',true),base('2',true),base('3',true,{isTransfer:true})].map(normalizeAttempt);const snapshot=buildConceptSnapshot('child_1','WE-MATH-ADD-WITHIN-20',attempts);expect(['supported','strong']).toContain(snapshot.confidence);expect(snapshot.stage).toBe('transferred');});
 it('excludes interrupted attempts from adaptation',()=>{const attempt=normalizeAttempt(base('1',false,{interrupted:true}));expect(attempt.validity).toBe('excluded');expect(attempt.evidenceWeight).toBe(0);});
 it('requires repeated mistake patterns on distinct problems before support',()=>{const mistake={code:'operation_confusion' as const,confidence:.8,evidence:['x'],alternativeExplanations:['y']};const one=[normalizeAttempt(base('1',false,{mistake}))];expect(buildMisconceptionHypotheses('child_1','WE-MATH-ADD-WITHIN-20',one,new Date('2026-07-17')).at(0)?.status).toBe('provisional');const two=[...one,normalizeAttempt(base('2',false,{mistake}))];expect(buildMisconceptionHypotheses('child_1','WE-MATH-ADD-WITHIN-20',two,new Date('2026-07-17')).at(0)?.status).toBe('supported');});
 it('chooses a transfer check before advancing',()=>{const attempts=[base('1',true),base('2',true),base('3',true)].map(normalizeAttempt);const snapshot=buildConceptSnapshot('child_1','WE-MATH-ADD-WITHIN-20',attempts);const d=selectNextPractice({childId:'child_1',ageBand:'6-7',requestedConceptId:snapshot.conceptId,snapshots:[snapshot],hypotheses:[],now:new Date('2026-07-17')});expect(d.action).toBe('transfer_check');});
 it('does not treat reading support as mathematical weakness',()=>{const a=normalizeAttempt(base('1',true,{readingSupportUsed:true}));expect(a.validity).toBe('valid');expect(a.validityReasons).toContain('READING_SUPPORT_USED_NOT_MATH_WEAKNESS');});
});
