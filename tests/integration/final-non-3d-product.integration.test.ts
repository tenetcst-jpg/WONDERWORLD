import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { compileDailyJourney, compileMathGame, compileWorksheet } from '@wonder/domain-learning-experience';
import { selectCiosActivity } from '@wonder/domain-cios';
import type { PublicMathProblemSet } from '@wonder/domain-math-kernel';

const set:PublicMathProblemSet={problemSetId:'set_final',childId:'child_final',ageBand:'8-10',conceptIds:['WE-MATH-GEOMETRY-RECTANGLE-AREA'],difficulty:5,generatorVersion:'math-kernel-1.0.0',contentHash:'b'.repeat(64),problems:[{problemId:'problem_final',conceptId:'WE-MATH-GEOMETRY-RECTANGLE-AREA',ageBand:'8-10',difficulty:5,prompt:'A rectangle is 4 by 3. What is its area?',responseType:'numeric',options:[],visualModels:[]}]};

describe('final non-3D product integration',()=>{
  it('connects a pressure-free journey to explainable CIOS selection',()=>{const journey=compileDailyJourney('child_final','2026-08-18');const candidates=journey.missions.map((mission,index)=>({type:mission.kind,referenceId:mission.missionId,priority:10-index,available:true,reasonCode:'DAILY_JOURNEY_OPTION'}));const decision=selectCiosActivity('child_final','2026-08-18',candidates,false);expect(journey.missions.map(item=>item.missionId)).toContain(decision.selectedReference.referenceId);expect(decision.reasonCodes).toContain('NO_ENGAGEMENT_MAXIMIZATION');});
  it('derives games and worksheets from the same answer-redacted Math Kernel projection',()=>{const game=compileMathGame(set);const worksheet=compileWorksheet(set);expect(game.problemSetId).toBe(worksheet.problemSetId);expect(JSON.stringify({game,worksheet})).not.toContain('answerSpec');expect(game.rules).toContain('Scores are not shared or ranked.');});
  it('exposes every completed parent and child flow through governed APIs',async()=>{const api=await readFile(new URL('../../apps/wondernest-api/src/app.ts',import.meta.url),'utf8');for(const route of ['/journey/:date','journey/missions/:missionId/events','/story-worlds','/math/worksheets','/math/games','/math/worksheet-captures','/parent-insights','/school-bridge','/cios/decision'])expect(api).toContain(route);expect(api).toContain('requireTenantHuman(request,response)');});
});
