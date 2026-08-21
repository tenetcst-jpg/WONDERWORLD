import type { Clock } from '@wonder/clock';
import { hashRequest, tenantSession, type PostgresUnitOfWork, type WonderDatabase } from '@wonder/database';
import type { LearningPlanView } from '@wonder/domain-curriculum-planning';
import type { PublicMathProblemSet } from '@wonder/domain-math-kernel';
import type { IdGenerator } from '@wonder/identifiers';
import type { WonderRequestContext } from '@wonder/identity-context';
import { err, ok, wonderError, type Result } from '@wonder/result-types';
import { fromContext, type AuditWriter } from '@wonder/security-audit';
import { compileDailyJourney, compileWorksheet, continuityHash } from './compiler.js';
import type { DailyJourney, ParentInsightSummary, StoryWorld, StoryWorldSpecification, WorksheetPack } from './types.js';

interface PlanRow { id: string; compiled_plan: LearningPlanView['plan']; }
interface WorldRow { id:string; child_id:string; title:string; specification:StoryWorldSpecification; continuity_hash:string; version:number; status:'active'|'archived'; created_at:Date; updated_at:Date; }

export class LearningExperienceService {
  constructor(private readonly db: WonderDatabase, private readonly uow: PostgresUnitOfWork, private readonly audit: AuditWriter, private readonly ids: IdGenerator, private readonly clock: Clock) {}

  async dailyJourney(childId:string,date:string,context:WonderRequestContext):Promise<Result<DailyJourney>> {
    return this.uow.execute(context,async tx=>{
      const child=await tx.database.query(`SELECT 1 FROM family.children WHERE id=$1 AND status='active' AND deleted_at IS NULL`,[childId]);
      if(!child.rows[0])return err(wonderError('CHILD_NOT_FOUND','Child profile was not found.'));
      const existing=await tx.database.query<{compiled_journey:DailyJourney}>(`SELECT compiled_journey FROM experience.daily_journeys WHERE child_id=$1 AND journey_date=$2`,[childId,date]);
      if(existing.rows[0])return ok(existing.rows[0].compiled_journey);
      const planResult=await tx.database.query<PlanRow>(`SELECT id,compiled_plan FROM family.learning_plans WHERE child_id=$1 AND status='active' ORDER BY updated_at DESC LIMIT 1`,[childId]);
      const source=planResult.rows[0]?{planId:planResult.rows[0].id,plan:planResult.rows[0].compiled_plan}:undefined;
      const journey=compileDailyJourney(childId,date,source);
      const id=this.ids.next('journey');
      await tx.database.query(`INSERT INTO experience.daily_journeys(id,tenant_id,child_id,journey_date,source_plan_id,compiled_journey,content_hash) VALUES($1,$2,$3,$4,$5,$6,$7)`,[id,context.tenant.tenantId,childId,date,source?.planId??null,journey,journey.contentHash]);
      return ok(journey);
    });
  }

  async recordMission(childId:string,journeyDate:string,missionId:string,eventType:'started'|'completed'|'skipped'|'paused',reasonCode:string|undefined,context:WonderRequestContext):Promise<Result<{recorded:true}>> {
    return this.uow.execute(context,async tx=>{
      const journey=await tx.database.query<{id:string;compiled_journey:DailyJourney}>(`SELECT id,compiled_journey FROM experience.daily_journeys WHERE child_id=$1 AND journey_date=$2`,[childId,journeyDate]);
      const row=journey.rows[0]; if(!row)return err(wonderError('RESOURCE_NOT_FOUND','Daily journey was not found.'));
      if(!row.compiled_journey.missions.some(item=>item.missionId===missionId))return err(wonderError('RESOURCE_NOT_FOUND','Mission was not found in this journey.'));
      const now=this.clock.now();
      await tx.database.query(`INSERT INTO experience.mission_events(id,tenant_id,child_id,journey_id,mission_id,event_type,reason_code,occurred_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[this.ids.next('mevt'),context.tenant.tenantId,childId,row.id,missionId,eventType,reasonCode??null,now]);
      await this.audit.write(fromContext(context,{id:this.ids.next('audit'),eventType:'MissionProgressRecorded',action:'experience.mission.record',resourceType:'daily_mission',resourceId:missionId,result:'completed',reasonCodes:[],occurredAt:now.toISOString()}),tx.database);
      return ok({recorded:true});
    });
  }

  async createWorld(childId:string,specification:StoryWorldSpecification,idempotencyKey:string,context:WonderRequestContext):Promise<Result<StoryWorld>> {
    const requestHash=hashRequest({childId,specification});
    return this.uow.execute(context,async tx=>{
      const child=await tx.database.query(`SELECT 1 FROM family.children WHERE id=$1 AND status='active' AND deleted_at IS NULL`,[childId]);
      if(!child.rows[0])return err(wonderError('CHILD_NOT_FOUND','Child profile was not found.'));
      const prior=await tx.database.query<WorldRow>(`SELECT id,child_id,title,specification,continuity_hash,version,status,created_at,updated_at FROM experience.story_worlds WHERE child_id=$1 AND created_by_actor_id=$2 AND title=$3`,[childId,context.actor.actorId,specification.title]);
      if(prior.rows[0])return ok(worldView(prior.rows[0]));
      const now=this.clock.now(),id=this.ids.next('world'),hash=continuityHash(specification);
      await tx.database.query(`INSERT INTO experience.story_worlds(id,tenant_id,child_id,title,specification,continuity_hash,created_by_actor_id,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8)`,[id,context.tenant.tenantId,childId,specification.title,specification,hash,context.actor.actorId,now]);
      await tx.saveIdempotency({id:this.ids.next('idem'),operationName:'CreateStoryWorld',key:idempotencyKey,requestHash,status:'completed',response:{worldId:id},expiresAt:new Date(now.getTime()+90*86_400_000)});
      return ok({worldId:id,childId,version:1,status:'active',continuityHash:hash,createdAt:now.toISOString(),updatedAt:now.toISOString(),...specification});
    });
  }

  async listWorlds(childId:string,context:WonderRequestContext):Promise<Result<StoryWorld[]>> {
    const client=await this.db.pool.connect();try{await client.query('BEGIN');const session=tenantSession(client);await session.query("SELECT set_config('app.tenant_id',$1,true)",[context.tenant.tenantId]);const rows=await session.query<WorldRow>(`SELECT id,child_id,title,specification,continuity_hash,version,status,created_at,updated_at FROM experience.story_worlds WHERE child_id=$1 AND status='active' ORDER BY updated_at DESC`,[childId]);await client.query('COMMIT');return ok(rows.rows.map(worldView));}catch{await client.query('ROLLBACK').catch(()=>undefined);return err(wonderError('DATABASE_UNAVAILABLE','Story worlds could not be loaded.',true));}finally{client.release();}
  }

  async saveWorksheet(problemSet:PublicMathProblemSet,context:WonderRequestContext):Promise<Result<WorksheetPack>> {
    const worksheet=compileWorksheet(problemSet);
    return this.uow.execute(context,async tx=>{await tx.database.query(`INSERT INTO experience.worksheet_packs(id,tenant_id,child_id,problem_set_id,worksheet,content_hash,created_by_actor_id) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(tenant_id,problem_set_id) DO NOTHING`,[worksheet.worksheetId,context.tenant.tenantId,worksheet.childId,worksheet.problemSetId,worksheet,worksheet.contentHash,context.actor.actorId]);return ok(worksheet);});
  }

  async registerWorksheetCapture(input:{childId:string;objectKey:string;contentType:string;byteSize:number;checksum:string;quarantined:boolean},context:WonderRequestContext):Promise<Result<{captureId:string;status:'quarantined'|'awaiting_parent_review'}>> {
    return this.uow.execute(context,async tx=>{const id=this.ids.next('capture'),status=input.quarantined?'quarantined' as const:'awaiting_parent_review' as const;await tx.database.query(`INSERT INTO experience.worksheet_captures(id,tenant_id,child_id,object_key,content_type,byte_size,checksum,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[id,context.tenant.tenantId,input.childId,input.objectKey,input.contentType,input.byteSize,input.checksum,status]);return ok({captureId:id,status});});
  }

  async confirmWorksheetCapture(input:{captureId:string;childId:string;transcription:Record<string,unknown>},context:WonderRequestContext):Promise<Result<{confirmed:true}>> {
    return this.uow.execute(context,async tx=>{const updated=await tx.database.query(`UPDATE experience.worksheet_captures SET status='confirmed',parent_transcription=$3,confirmed_by_actor_id=$4,confirmed_at=$5 WHERE id=$1 AND child_id=$2 AND status='awaiting_parent_review' RETURNING id`,[input.captureId,input.childId,input.transcription,context.actor.actorId,this.clock.now()]);return updated.rows[0]?ok({confirmed:true}):err(wonderError('RESOURCE_NOT_FOUND','Worksheet capture awaiting parent review was not found.'));});
  }

  async insights(childId:string,context:WonderRequestContext):Promise<Result<ParentInsightSummary>> {
    const client=await this.db.pool.connect();try{await client.query('BEGIN');const session=tenantSession(client);await session.query("SELECT set_config('app.tenant_id',$1,true)",[context.tenant.tenantId]);const result=await session.query<{stories:string;missions:string;attempts:string;correct:string;words:string;recent:Date|null}>(`SELECT
      (SELECT count(*) FROM reading.sessions WHERE child_id=$1 AND status='completed') stories,
      (SELECT count(*) FROM experience.mission_events WHERE child_id=$1 AND event_type='completed') missions,
      (SELECT count(*) FROM math.answer_checks WHERE child_id=$1) attempts,
      (SELECT count(*) FROM math.answer_checks WHERE child_id=$1 AND is_correct=true) correct,
      (SELECT count(*) FROM reading.known_words WHERE child_id=$1 AND status='known') words,
      (SELECT max(at) FROM (SELECT max(occurred_at) at FROM experience.mission_events WHERE child_id=$1 UNION ALL SELECT max(created_at) FROM math.answer_checks WHERE child_id=$1 UNION ALL SELECT max(updated_at) FROM reading.sessions WHERE child_id=$1) activity) recent`,[childId]);await client.query('COMMIT');const row=result.rows[0]!;const attempts=Number(row.attempts);return ok({childId,generatedAt:this.clock.now().toISOString(),completedStories:Number(row.stories),completedMissions:Number(row.missions),mathAttempts:attempts,independentCorrectMathAttempts:Number(row.correct),knownWords:Number(row.words),recentActivityAt:row.recent?.toISOString()??null,observations:[attempts?'Mathematics evidence is available across completed attempts.':'No mathematics attempts have been recorded yet.',Number(row.stories)?'Completed reading sessions are available to revisit.':'No completed reading session has been recorded yet.'],nextChoices:['Continue the approved parent plan at a comfortable pace.','Choose a story, visual mathematics activity, or rest.'],boundaryNotice:'This summary describes recent activity, not ability, potential, rank, or a permanent trait.'});}catch{return err(wonderError('DATABASE_UNAVAILABLE','Parent insights could not be prepared.',true));}finally{client.release();}
  }
}

function worldView(row:WorldRow):StoryWorld{return{worldId:row.id,childId:row.child_id,version:row.version,status:row.status,continuityHash:row.continuity_hash,createdAt:row.created_at.toISOString(),updatedAt:row.updated_at.toISOString(),...row.specification};}
