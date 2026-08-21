import { ulid } from 'ulid';

export type Brand<T, B extends string> = T & { readonly __brand: B };
export type TenantId = Brand<string, 'TenantId'>;
export type ActorId = Brand<string, 'ActorId'>;
export type UserId = Brand<string, 'UserId'>;
export type SessionId = Brand<string, 'SessionId'>;
export type FamilyId = Brand<string, 'FamilyId'>;
export type ChildId = Brand<string, 'ChildId'>;
export type ConsentId = Brand<string, 'ConsentId'>;
export type PolicyDecisionId = Brand<string, 'PolicyDecisionId'>;
export type RequestId = Brand<string, 'RequestId'>;
export type CorrelationId = Brand<string, 'CorrelationId'>;
export type EventId = Brand<string, 'EventId'>;

export interface IdGenerator {
  next(prefix?: string): string;
}

export class UlidGenerator implements IdGenerator {
  next(prefix?: string): string {
    const id = ulid().toLowerCase();
    return prefix ? `${prefix}_${id}` : id;
  }
}

export const asTenantId = (v: string): TenantId => v as TenantId;
export const asActorId = (v: string): ActorId => v as ActorId;
export const asUserId = (v: string): UserId => v as UserId;
export const asSessionId = (v: string): SessionId => v as SessionId;
export const asFamilyId = (v: string): FamilyId => v as FamilyId;
export const asChildId = (v: string): ChildId => v as ChildId;
export const asConsentId = (v: string): ConsentId => v as ConsentId;
export const asPolicyDecisionId = (v: string): PolicyDecisionId => v as PolicyDecisionId;
export const asRequestId = (v: string): RequestId => v as RequestId;
export const asCorrelationId = (v: string): CorrelationId => v as CorrelationId;
export const asEventId = (v: string): EventId => v as EventId;
