import { createHash } from 'node:crypto';
import type { Clock } from '@wonder/clock';
import type { PostgresUnitOfWork } from '@wonder/database';
import type { IdGenerator } from '@wonder/identifiers';
import type { WonderRequestContext } from '@wonder/identity-context';
import { ok, type Result } from '@wonder/result-types';

export type CiosActivityType='story'|'mathematics'|'conversation'|'real_world'|'school_assignment'|'rest';
export interface CiosCandidate{type:CiosActivityType;referenceId:string;priority:number;available:boolean;reasonCode:string;}
export interface CiosDecision{decisionId:string;childId:string;decisionDate:string;selectedActivityType:CiosActivityType;selectedReference:{referenceId:string};reasonCodes:string[];sourceVersions:Record<string,string>;contentHash:string;}

export function selectCiosActivity(childId:string,date:string,candidates:CiosCandidate[],recentlyDeclined:boolean):Omit<CiosDecision,'decisionId'>{
  const eligible=candidates.filter(item=>item.available).sort((a,b)=>b.priority-a.priority||a.referenceId.localeCompare(b.referenceId));
  const chosen=recentlyDeclined?{type:'rest' as const,referenceId:'rest-choice',reasonCode:'CHILD_DECLINE_RESPECTED'}:(eligible[0]??{type:'rest' as const,referenceId:'rest-choice',reasonCode:'NO_ACTIVITY_REQUIRED'});
  const base={childId,decisionDate:date,selectedActivityType:chosen.type,selectedReference:{referenceId:chosen.referenceId},reasonCodes:[chosen.reasonCode,'EXPLAINABLE_DETERMINISTIC_SELECTION','NO_ENGAGEMENT_MAXIMIZATION'],sourceVersions:{cios:'cios-non-3d-1.0.0'}};
  return{...base,contentHash:createHash('sha256').update(JSON.stringify(base)).digest('hex')};
}

export class CiosService{constructor(private readonly uow:PostgresUnitOfWork,private readonly ids:IdGenerator,private readonly clock:Clock){}
  async decide(childId:string,date:string,candidates:CiosCandidate[],recentlyDeclined:boolean,context:WonderRequestContext):Promise<Result<CiosDecision>>{return this.uow.execute(context,async tx=>{const existing=await tx.database.query<{id:string;selected_activity_type:CiosActivityType;selected_reference:{referenceId:string};reason_codes:string[];source_versions:Record<string,string>;content_hash:string}>(`SELECT id,selected_activity_type,selected_reference,reason_codes,source_versions,content_hash FROM cios.activity_decisions WHERE child_id=$1 AND decision_date=$2`,[childId,date]);if(existing.rows[0]){const row=existing.rows[0];return ok({decisionId:row.id,childId,decisionDate:date,selectedActivityType:row.selected_activity_type,selectedReference:row.selected_reference,reasonCodes:row.reason_codes,sourceVersions:row.source_versions,contentHash:row.content_hash});}const compiled=selectCiosActivity(childId,date,candidates,recentlyDeclined),id=this.ids.next('cios');await tx.database.query(`INSERT INTO cios.activity_decisions(id,tenant_id,child_id,decision_date,selected_activity_type,selected_reference,reason_codes,source_versions,content_hash,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[id,context.tenant.tenantId,childId,date,compiled.selectedActivityType,compiled.selectedReference,compiled.reasonCodes,compiled.sourceVersions,compiled.contentHash,this.clock.now()]);return ok({decisionId:id,...compiled});});}
  async record(childId:string,decisionId:string,eventType:'presented'|'started'|'paused'|'completed'|'skipped'|'child_declined'|'adult_override',payload:Record<string,unknown>,context:WonderRequestContext):Promise<Result<{recorded:true}>>{return this.uow.execute(context,async tx=>{await tx.database.query(`INSERT INTO cios.interaction_events(id,tenant_id,child_id,decision_id,event_type,payload,occurred_at) VALUES($1,$2,$3,$4,$5,$6,$7)`,[this.ids.next('ciosevt'),context.tenant.tenantId,childId,decisionId,eventType,payload,this.clock.now()]);return ok({recorded:true});});}
}
