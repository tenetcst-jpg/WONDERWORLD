import type { Clock } from '@wonder/clock';
import type { WonderDatabase } from '@wonder/database';
import type { AuthPrincipal } from '@wonder/domain-identity';
import {
  asPolicyDecisionId,
  type IdGenerator,
  type PolicyDecisionId,
  type TenantId
} from '@wonder/identifiers';
import { ok, type Result } from '@wonder/result-types';

export type PolicyAction =
  | 'family.create'
  | 'family.read'
  | 'child.create'
  | 'child.read'
  | 'child.update'
  | 'child.session.create'
  | 'consent.read'
  | 'consent.grant'
  | 'consent.revoke'
  | 'passkey.challenge.create'
  | 'story.create'
  | 'story.read'
  | 'story.cancel'
  | 'reading.start'
  | 'reading.event'
  | 'reading.dictionary'
  | 'reading.feedback'
  | 'reading.offline'
  | 'media.create'
  | 'media.read'
  | 'math.create'
  | 'math.read'
  | 'math.answer'
  | 'learning-plan.read'
  | 'learning-plan.write'
  | 'learning-plan.approve'
  | 'experience.read'
  | 'experience.write'
  | 'experience.insights'
  | 'school.read'
  | 'school.write'
  | 'school.approve'
  | 'cios.read'
  | 'cios.write'
  | 'founder.trace'
  | 'founder.cost'
  | 'family.export'
  | 'family.delete';

export interface PolicyRequest {
  principal: AuthPrincipal;
  action: PolicyAction;
  resourceType: string;
  resourceId?: string;
  purposeCode: string;
  tenantId?: TenantId;
}

export interface PolicyDecision {
  id: PolicyDecisionId;
  decision: 'allow' | 'allow_with_restrictions' | 'require_step_up' | 'require_human_approval' | 'deny';
  permittedFields: string[];
  obligations: string[];
  reasonCodes: string[];
  policyVersion: string;
  expiresAt: string;
}

const PARENT_ACTIONS = new Set<PolicyAction>([
  'family.read',
  'child.create',
  'child.read',
  'child.update',
  'child.session.create',
  'consent.read',
  'consent.grant',
  'consent.revoke',
  'passkey.challenge.create',
  'story.create',
  'story.read',
  'story.cancel',
  'reading.start',
  'reading.event',
  'reading.dictionary',
  'reading.feedback',
  'reading.offline',
  'media.create',
  'media.read',
  'math.create',
  'math.read',
  'math.answer',
  'learning-plan.read',
  'learning-plan.write',
  'learning-plan.approve',
  'experience.read',
  'experience.write',
  'experience.insights',
  'school.read',
  'school.write',
  'school.approve',
  'cios.read',
  'cios.write',
  'family.export',
  'family.delete'
]);

export class PolicyDecisionService {
  private readonly policyVersion = 'family-foundation-1.0';

  constructor(
    private readonly db: WonderDatabase,
    private readonly ids: IdGenerator,
    private readonly clock: Clock
  ) {}

  async decide(request: PolicyRequest): Promise<Result<PolicyDecision>> {
    const decision = this.evaluate(request);
    const id = asPolicyDecisionId(this.ids.next('pol'));
    const expiresAt = new Date(this.clock.now().getTime() + 60_000);
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      if (request.tenantId) {
        await client.query("SELECT set_config('app.tenant_id',$1,true)", [request.tenantId]);
      }
      await client.query(
        `INSERT INTO security.policy_decisions(
           id,tenant_id,actor_id,actor_type,action,resource_type,resource_id,purpose_code,
           decision,permitted_fields,obligations,reason_codes,policy_version,expires_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [
          id,
          request.tenantId ?? null,
          request.principal.actorId,
          request.principal.actorType,
          request.action,
          request.resourceType,
          request.resourceId ?? null,
          request.purposeCode,
          decision.decision,
          decision.permittedFields,
          decision.obligations,
          decision.reasonCodes,
          this.policyVersion,
          expiresAt
        ]
      );
      await client.query('COMMIT');
    } catch {
      await client.query('ROLLBACK').catch(() => undefined);
      throw new Error('Policy decision could not be persisted.');
    } finally {
      client.release();
    }

    return ok({
      id,
      ...decision,
      policyVersion: this.policyVersion,
      expiresAt: expiresAt.toISOString()
    });
  }

  private evaluate(request: PolicyRequest): Omit<PolicyDecision, 'id' | 'policyVersion' | 'expiresAt'> {
    if (!request.principal.emailVerified && request.principal.actorType === 'human') {
      return {
        decision: 'deny',
        permittedFields: [],
        obligations: [],
        reasonCodes: ['AUTH_EMAIL_UNVERIFIED']
      };
    }

    if (request.action === 'passkey.challenge.create' && request.principal.actorType === 'human') {
      return { decision: 'allow', permittedFields: [], obligations: [], reasonCodes: [] };
    }

    if (request.action === 'family.create') {
      return request.principal.actorType === 'human'
        ? { decision: 'allow', permittedFields: [], obligations: [], reasonCodes: [] }
        : { decision: 'deny', permittedFields: [], obligations: [], reasonCodes: ['POLICY_DENIED'] };
    }

    if (request.principal.actorType === 'child') {
      const childAllowedActions = new Set<PolicyAction>([
        'child.read', 'story.read', 'reading.start', 'reading.event', 'reading.dictionary',
        'reading.feedback', 'reading.offline', 'media.read', 'math.read', 'math.answer'
      ]);
      const ownChildRead =
        childAllowedActions.has(request.action) &&
        request.resourceId === request.principal.childId &&
        request.tenantId === request.principal.tenantId;
      return ownChildRead
        ? {
            decision: 'allow_with_restrictions',
            permittedFields: [
              'id',
              'display_name',
              'age_band',
              'preferred_language',
              'accessibility_settings'
            ],
            obligations: ['exclude_parent_and_consent_fields'],
            reasonCodes: []
          }
        : { decision: 'deny', permittedFields: [], obligations: [], reasonCodes: ['POLICY_DENIED'] };
    }

    if ((request.action === 'founder.trace' || request.action === 'founder.cost') && request.principal.role === 'founder') {
      return { decision: 'allow', permittedFields: [], obligations: ['redact_family_private_content'], reasonCodes: [] };
    }

    const tenantMatches = Boolean(request.tenantId && request.tenantId === request.principal.tenantId);
    const parentRole = request.principal.role === 'family_owner' || request.principal.role === 'parent';
    if (tenantMatches && parentRole && PARENT_ACTIONS.has(request.action)) {
      return { decision: 'allow', permittedFields: [], obligations: [], reasonCodes: [] };
    }

    return { decision: 'deny', permittedFields: [], obligations: [], reasonCodes: ['POLICY_DENIED'] };
  }
}
