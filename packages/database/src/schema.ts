import {
  bigint,
  boolean,
  customType,
  integer,
  jsonb,
  numeric,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex
} from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });

export const identity = pgSchema('identity');
export const family = pgSchema('family');
export const security = pgSchema('security');
export const platform = pgSchema('platform');
export const operations = pgSchema('operations');
export const hermes = pgSchema('hermes');
export const story = pgSchema('story');
export const reading = pgSchema('reading');
export const evaluation = pgSchema('evaluation');
export const media = pgSchema('media');
export const certification = pgSchema('certification');
export const math = pgSchema('math');
export const experience = pgSchema('experience');
export const school = pgSchema('school');
export const cios = pgSchema('cios');

export const users = identity.table('users', {
  id: text('id').primaryKey(),
  email: text('email_normalized').notNull().unique(),
  passwordHash: text('password_hash'),
  status: text('status').notNull().default('pending_verification'),
  emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
  activeTenantId: text('active_tenant_id'),
  activeFamilyRole: text('active_family_role'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

export const emailVerificationTokens = identity.table('email_verification_tokens', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

export const passwordResetTokens = identity.table('password_reset_tokens', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

export const sessions = identity.table('sessions', {
  id: text('id').primaryKey(),
  actorType: text('actor_type').notNull(),
  userId: text('user_id'),
  childId: text('child_id'),
  tenantId: text('tenant_id'),
  accessTokenHash: text('access_token_hash').notNull().unique(),
  refreshTokenHash: text('refresh_token_hash').unique(),
  tokenFamilyId: text('token_family_id').notNull(),
  refreshGeneration: integer('refresh_generation').notNull().default(0),
  riskLevel: text('risk_level').notNull().default('normal'),
  accessExpiresAt: timestamp('access_expires_at', { withTimezone: true }).notNull(),
  refreshExpiresAt: timestamp('refresh_expires_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

export const passkeyCredentials = identity.table('passkey_credentials', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  credentialId: text('credential_id').notNull().unique(),
  publicKey: bytea('public_key').notNull(),
  counter: bigint('counter', { mode: 'number' }).notNull().default(0),
  transports: jsonb('transports').notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true })
});

export const families = family.table(
  'families',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    displayName: text('display_name').notNull(),
    version: integer('version').notNull().default(1),
    createdBy: text('created_by_actor_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true })
  },
  table => [uniqueIndex('families_tenant_unique').on(table.tenantId)]
);

export const members = family.table(
  'family_members',
  {
    familyId: text('family_id').notNull(),
    tenantId: text('tenant_id').notNull(),
    userId: text('user_id').notNull(),
    role: text('role').notNull(),
    active: boolean('active').notNull().default(true)
  },
  table => [primaryKey({ columns: [table.familyId, table.userId] })]
);

export const children = family.table('children', {
  id: text('id').primaryKey(),
  familyId: text('family_id').notNull(),
  tenantId: text('tenant_id').notNull(),
  status: text('status').notNull().default('active'),
  version: integer('version').notNull().default(1),
  createdByActorId: text('created_by_actor_id').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true })
});

export const childProfiles = family.table('child_profiles', {
  childId: text('child_id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  displayName: text('display_name').notNull(),
  ageBand: text('age_band').notNull(),
  preferredLanguage: text('preferred_language').notNull(),
  timezone: text('timezone').notNull().default('UTC'),
  accessibilitySettings: jsonb('accessibility_settings').notNull().default({}),
  safetySettings: jsonb('safety_settings').notNull().default({}),
  version: integer('version').notNull().default(1),
  updatedByActorId: text('updated_by_actor_id').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

export const childPreferences = family.table('child_preferences', {
  id: text('id').primaryKey(),
  childId: text('child_id').notNull(),
  tenantId: text('tenant_id').notNull(),
  preferenceKey: text('preference_key').notNull(),
  preferenceValue: jsonb('preference_value').notNull(),
  sourceType: text('source_type').notNull(),
  confidence: numeric('confidence', { precision: 5, scale: 4 }).notNull().default('1.0'),
  status: text('status').notNull().default('active'),
  firstObservedAt: timestamp('first_observed_at', { withTimezone: true }).notNull().defaultNow(),
  lastConfirmedAt: timestamp('last_confirmed_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true })
});

export const learningPlans = family.table('learning_plans', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  childId: text('child_id').notNull(),
  actorId: text('actor_id').notNull(),
  status: text('status').notNull().default('draft'),
  version: integer('version').notNull().default(1),
  specification: jsonb('specification').notNull(),
  compiledPlan: jsonb('compiled_plan').notNull(),
  contentHash: text('content_hash').notNull(),
  parentApprovedAt: timestamp('parent_approved_at', { withTimezone: true }),
  approvedByActorId: text('approved_by_actor_id'),
  idempotencyKey: text('idempotency_key').notNull(),
  requestHash: text('request_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

export const learningPlanRevisions = family.table('learning_plan_revisions', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  planId: text('plan_id').notNull(),
  childId: text('child_id').notNull(),
  version: integer('version').notNull(),
  specification: jsonb('specification').notNull(),
  compiledPlan: jsonb('compiled_plan').notNull(),
  contentHash: text('content_hash').notNull(),
  revisionNote: text('revision_note').notNull(),
  createdByActorId: text('created_by_actor_id').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

export const dailyJourneys = experience.table('daily_journeys', {
  id: text('id').primaryKey(), tenantId: text('tenant_id').notNull(), childId: text('child_id').notNull(),
  journeyDate: timestamp('journey_date', { mode: 'date' }).notNull(), sourcePlanId: text('source_plan_id'),
  compiledJourney: jsonb('compiled_journey').notNull(), contentHash: text('content_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});
export const missionEvents = experience.table('mission_events', {
  id:text('id').primaryKey(),tenantId:text('tenant_id').notNull(),childId:text('child_id').notNull(),journeyId:text('journey_id').notNull(),missionId:text('mission_id').notNull(),eventType:text('event_type').notNull(),reasonCode:text('reason_code'),occurredAt:timestamp('occurred_at',{withTimezone:true}).notNull().defaultNow()
});
export const storyWorlds = experience.table('story_worlds', {
  id:text('id').primaryKey(),tenantId:text('tenant_id').notNull(),childId:text('child_id').notNull(),title:text('title').notNull(),specification:jsonb('specification').notNull(),continuityHash:text('continuity_hash').notNull(),version:integer('version').notNull().default(1),status:text('status').notNull().default('active'),createdByActorId:text('created_by_actor_id').notNull(),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),updatedAt:timestamp('updated_at',{withTimezone:true}).notNull().defaultNow()
});
export const worksheetPacks = experience.table('worksheet_packs', {
  id:text('id').primaryKey(),tenantId:text('tenant_id').notNull(),childId:text('child_id').notNull(),problemSetId:text('problem_set_id').notNull(),worksheet:jsonb('worksheet').notNull(),contentHash:text('content_hash').notNull(),createdByActorId:text('created_by_actor_id').notNull(),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow()
});
export const schoolConnections = school.table('connections', {
  id:text('id').primaryKey(),tenantId:text('tenant_id').notNull(),childId:text('child_id').notNull(),schoolDisplayName:text('school_display_name').notNull(),teacherDisplayName:text('teacher_display_name').notNull(),status:text('status').notNull(),shareScope:jsonb('share_scope').notNull().default([]),parentApprovedAt:timestamp('parent_approved_at',{withTimezone:true}),approvedByActorId:text('approved_by_actor_id'),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),updatedAt:timestamp('updated_at',{withTimezone:true}).notNull().defaultNow()
});
export const schoolAssignments = school.table('assignments', {
  id:text('id').primaryKey(),tenantId:text('tenant_id').notNull(),connectionId:text('connection_id').notNull(),childId:text('child_id').notNull(),title:text('title').notNull(),instructions:text('instructions').notNull(),activityType:text('activity_type').notNull(),activityReference:jsonb('activity_reference').notNull(),dueAt:timestamp('due_at',{withTimezone:true}),status:text('status').notNull(),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),updatedAt:timestamp('updated_at',{withTimezone:true}).notNull().defaultNow()
});
export const ciosActivityDecisions = cios.table('activity_decisions', {
  id:text('id').primaryKey(),tenantId:text('tenant_id').notNull(),childId:text('child_id').notNull(),decisionDate:timestamp('decision_date',{mode:'date'}).notNull(),selectedActivityType:text('selected_activity_type').notNull(),selectedReference:jsonb('selected_reference').notNull(),reasonCodes:jsonb('reason_codes').notNull(),sourceVersions:jsonb('source_versions').notNull(),contentHash:text('content_hash').notNull(),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow()
});

export const authRateLimits = security.table(
  'auth_rate_limits',
  {
    bucket: text('bucket').notNull(),
    keyHash: text('key_hash').notNull(),
    windowStartedAt: timestamp('window_started_at', { withTimezone: true }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    blockedUntil: timestamp('blocked_until', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  table => [primaryKey({ columns: [table.bucket, table.keyHash] })]
);

export const policyDecisions = security.table('policy_decisions', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id'),
  actorId: text('actor_id').notNull(),
  actorType: text('actor_type').notNull(),
  action: text('action').notNull(),
  resourceType: text('resource_type').notNull(),
  resourceId: text('resource_id'),
  purposeCode: text('purpose_code').notNull(),
  decision: text('decision').notNull(),
  permittedFields: jsonb('permitted_fields').notNull().default([]),
  obligations: jsonb('obligations').notNull().default([]),
  reasonCodes: jsonb('reason_codes').notNull().default([]),
  policyVersion: text('policy_version').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

export const consents = security.table(
  'consents',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    childId: text('child_id').notNull(),
    purposeCode: text('purpose_code').notNull(),
    status: text('status').notNull(),
    version: integer('version').notNull().default(1),
    grantedByActorId: text('granted_by_actor_id').notNull(),
    recipientScope: jsonb('recipient_scope').notNull().default({}),
    providerPermissions: jsonb('provider_permissions').notNull().default({}),
    retentionConditions: jsonb('retention_conditions').notNull().default({}),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    propagationStatus: text('propagation_status').notNull().default('enforced'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  table => [uniqueIndex('consents_child_purpose_unique').on(table.childId, table.purposeCode)]
);

export const capabilityTokens = security.table('capability_tokens', {
  id: text('id').primaryKey(),
  tokenHash: text('token_hash').notNull().unique(),
  tenantId: text('tenant_id').notNull(),
  actorId: text('actor_id').notNull(),
  taskId: text('task_id').notNull(),
  action: text('action').notNull(),
  resourceType: text('resource_type').notNull(),
  resourceId: text('resource_id'),
  purposeCode: text('purpose_code').notNull(),
  privacyCeiling: text('privacy_ceiling').notNull(),
  providerRestrictions: jsonb('provider_restrictions').notNull().default([]),
  maximumUses: integer('maximum_uses').notNull().default(1),
  uses: integer('uses').notNull().default(0),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

export const audit = security.table('audit_records', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id'),
  actorId: text('actor_id').notNull(),
  actorType: text('actor_type').notNull(),
  eventType: text('event_type').notNull(),
  action: text('action').notNull(),
  resourceType: text('resource_type').notNull(),
  resourceId: text('resource_id'),
  purposeCode: text('purpose_code').notNull(),
  policyDecisionId: text('policy_decision_id'),
  result: text('result').notNull(),
  reasonCodes: jsonb('reason_codes').notNull().default([]),
  correlationId: text('correlation_id').notNull(),
  integrityHash: text('integrity_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

export const hermesRequests = hermes.table('requests', {
  id: text('id').primaryKey(), tenantId: text('tenant_id').notNull(), actorId: text('actor_id').notNull(), subjectScope: text('subject_scope').notNull(), subjectId: text('subject_id').notNull(), requestType: text('request_type').notNull(), intent: jsonb('intent').notNull(), purposeCode: text('purpose_code').notNull(), policyDecisionId: text('policy_decision_id').notNull(), status: text('status').notNull(), version: integer('version').notNull().default(1), createdAt: timestamp('created_at',{withTimezone:true}).notNull().defaultNow(), updatedAt: timestamp('updated_at',{withTimezone:true}).notNull().defaultNow()
});
export const hermesExecutions = hermes.table('executions', {
  id: text('id').primaryKey(), requestId: text('request_id').notNull(), tenantId: text('tenant_id').notNull(), status: text('status').notNull(), costBudgetUsd: numeric('cost_budget_usd',{precision:12,scale:6}).notNull(), costUsedUsd: numeric('cost_used_usd',{precision:12,scale:6}).notNull().default('0'), emergencyMode: text('emergency_mode').notNull(), version: integer('version').notNull().default(1), startedAt: timestamp('started_at',{withTimezone:true}).notNull().defaultNow(), updatedAt: timestamp('updated_at',{withTimezone:true}).notNull().defaultNow()
});


export const storyRequests = story.table('requests', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  childId: text('child_id').notNull(),
  actorId: text('actor_id').notNull(),
  mode: text('mode').notNull(),
  customParameters: jsonb('custom_parameters').notNull().default({}),
  status: text('status').notNull(),
  jobId: text('job_id').notNull().unique(),
  requestHash: text('request_hash').notNull(),
  expectedProfileVersion: integer('expected_profile_version').notNull(),
  hermesRequestId: text('hermes_request_id'),
  hermesExecutionId: text('hermes_execution_id'),
  contextEnvelopeId: text('context_envelope_id'),
  planId: text('plan_id'),
  publishedStoryId: text('published_story_id'),
  externalTextAiAllowed: boolean('external_text_ai_allowed').notNull().default(false),
  maximumTextCostUsd: numeric('maximum_text_cost_usd', { precision: 12, scale: 6 }).notNull().default('0'),
  maximumRepairCostUsd: numeric('maximum_repair_cost_usd', { precision: 12, scale: 6 }).notNull().default('0'),
  repairCount: integer('repair_count').notNull().default(0),
  failureReasonCodes: jsonb('failure_reason_codes').notNull().default([]),
  cancellationReasonCode: text('cancellation_reason_code'),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  processingOwner: text('processing_owner'),
  processingStartedAt: timestamp('processing_started_at', { withTimezone: true }),
  processingLeaseExpiresAt: timestamp('processing_lease_expires_at', { withTimezone: true }),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

export const storyPlans = story.table('plans', {
  id: text('id').primaryKey(),
  requestId: text('request_id').notNull().unique(),
  tenantId: text('tenant_id').notNull(),
  hermesPlanId: text('hermes_plan_id').notNull(),
  plan: jsonb('plan').notNull(),
  promptVersion: text('prompt_version').notNull(),
  seed: bigint('seed', { mode: 'number' }).notNull(),
  fingerprintHash: text('fingerprint_hash').notNull(),
  fingerprintComponents: jsonb('fingerprint_components').notNull().default([]),
  status: text('status').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

export const storyCandidates = story.table('candidates', {
  id: text('id').primaryKey(),
  requestId: text('request_id').notNull(),
  tenantId: text('tenant_id').notNull(),
  modelExecutionId: text('model_execution_id').notNull(),
  sourceRoute: text('source_route').notNull(),
  providerId: text('provider_id').notNull(),
  modelId: text('model_id').notNull(),
  responseHash: text('response_hash').notNull(),
  candidate: jsonb('candidate').notNull(),
  schemaPassed: boolean('schema_passed').notNull(),
  quarantineStatus: text('quarantine_status').notNull(),
  publicationStatus: text('publication_status').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

export const publishedStories = story.table('published_stories', {
  id: text('id').primaryKey(),
  requestId: text('request_id').notNull().unique(),
  tenantId: text('tenant_id').notNull(),
  childId: text('child_id').notNull(),
  candidateId: text('candidate_id').notNull(),
  hermesPublicationReviewId: text('hermes_publication_review_id').notNull(),
  title: text('title').notNull(),
  summary: text('summary').notNull(),
  sourceRoute: text('source_route').notNull(),
  status: text('status').notNull(),
  version: integer('version').notNull().default(1),
  publishedAt: timestamp('published_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

export const modelExecutions = operations.table('model_executions', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  hermesExecutionId: text('hermes_execution_id').notNull(),
  taskRole: text('task_role').notNull(),
  routeId: text('route_id').notNull(),
  providerId: text('provider_id').notNull(),
  modelId: text('model_id').notNull(),
  certificationPassportId: text('certification_passport_id').notNull(),
  promptVersion: text('prompt_version').notNull(),
  status: text('status').notNull(),
  inputTokens: integer('input_tokens'),
  outputTokens: integer('output_tokens'),
  costUsd: numeric('cost_usd', { precision: 12, scale: 6 }).notNull().default('0'),
  latencyMs: integer('latency_ms').notNull(),
  schemaPassed: boolean('schema_passed').notNull(),
  responseHash: text('response_hash').notNull(),
  reasonCodes: jsonb('reason_codes').notNull().default([]),
  providerRequestId: text('provider_request_id'),
  repairOfExecutionId: text('repair_of_execution_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});


export const outboxEvents = platform.table('outbox_events', {
  id: text('id').primaryKey(),
  streamName: text('stream_name').notNull().default('platform-events'),
  eventName: text('event_name').notNull(),
  eventVersion: integer('event_version').notNull(),
  aggregateType: text('aggregate_type').notNull(),
  aggregateId: text('aggregate_id').notNull(),
  aggregateVersion: integer('aggregate_version').notNull(),
  tenantId: text('tenant_id').notNull(),
  privacyClass: text('privacy_class').notNull(),
  payload: jsonb('payload').notNull(),
  headers: jsonb('headers').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  availableAt: timestamp('available_at', { withTimezone: true }).notNull().defaultNow(),
  leaseOwner: text('lease_owner'),
  leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }),
  publishAttempts: integer('publish_attempts').notNull().default(0),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  lastErrorCode: text('last_error_code')
});

export const readingSessions = reading.table('sessions', {
  id: text('id').primaryKey(), tenantId: text('tenant_id').notNull(), childId: text('child_id').notNull(),
  storyId: text('story_id').notNull(), actorId: text('actor_id').notNull(), status: text('status').notNull(),
  currentPage: integer('current_page').notNull().default(1), settings: jsonb('settings').notNull().default({}),
  requestHash: text('request_hash').notNull(), startedAt: timestamp('started_at',{withTimezone:true}).notNull().defaultNow(),
  completedAt: timestamp('completed_at',{withTimezone:true}), updatedAt: timestamp('updated_at',{withTimezone:true}).notNull().defaultNow()
});

export const readingEvents = reading.table('events', {
  id: text('id').primaryKey(), tenantId: text('tenant_id').notNull(), sessionId: text('session_id').notNull(),
  childId: text('child_id').notNull(), storyId: text('story_id').notNull(), eventType: text('event_type').notNull(),
  pageNumber: integer('page_number'), payload: jsonb('payload').notNull().default({}),
  occurredAt: timestamp('occurred_at',{withTimezone:true}).notNull().defaultNow()
});

export const readingFeedback = reading.table('feedback', {
  id: text('id').primaryKey(), tenantId: text('tenant_id').notNull(), childId: text('child_id').notNull(),
  storyId: text('story_id').notNull(), sessionId: text('session_id'), actorId: text('actor_id').notNull(),
  source: text('source').notNull(), childChoice: text('child_choice'), parentRatings: jsonb('parent_ratings').notNull().default({}),
  correction: text('correction'), reportUnsafe: boolean('report_unsafe').notNull().default(false),
  requestHash: text('request_hash').notNull(), createdAt: timestamp('created_at',{withTimezone:true}).notNull().defaultNow()
});

export const knownWords = reading.table('known_words', {
  id: text('id').primaryKey(), tenantId: text('tenant_id').notNull(), childId: text('child_id').notNull(),
  lemma: text('lemma').notNull(), status: text('status').notNull(), source: text('source').notNull(),
  lastConfirmedAt: timestamp('last_confirmed_at',{withTimezone:true}).notNull(),
  createdAt: timestamp('created_at',{withTimezone:true}).notNull().defaultNow()
}, table => [uniqueIndex('known_words_child_lemma_unique').on(table.childId, table.lemma)]);

export const normalizedEvidence = evaluation.table('normalized_evidence', {
  id: text('id').primaryKey(), tenantId: text('tenant_id').notNull(), childId: text('child_id').notNull(),
  storyId: text('story_id'), source: text('source').notNull(), observation: text('observation').notNull(),
  confidence: numeric('confidence',{precision:5,scale:4}).notNull(), alternativeExplanations: jsonb('alternative_explanations').notNull().default([]),
  candidateEffects: jsonb('candidate_effects').notNull().default([]), status: text('status').notNull(),
  validUntil: timestamp('valid_until',{withTimezone:true}), createdAt: timestamp('created_at',{withTimezone:true}).notNull().defaultNow()
});

export const characterVisualProfiles = story.table('character_visual_profiles', {
  id: text('id').primaryKey(), tenantId: text('tenant_id').notNull(), storyId: text('story_id').notNull(),
  characterId: text('character_id').notNull(), genome: jsonb('genome').notNull(), genomeVersion: text('genome_version').notNull(),
  approvedAt: timestamp('approved_at',{withTimezone:true}).notNull()
}, table => [uniqueIndex('character_visual_story_character_unique').on(table.storyId,table.characterId)]);

export const mediaJobs = media.table('jobs', {
  id: text('id').primaryKey(), tenantId: text('tenant_id').notNull(), storyId: text('story_id').notNull(), childId: text('child_id').notNull(),
  role: text('role').notNull(), pageNumber: integer('page_number'), status: text('status').notNull(), requestHash: text('request_hash').notNull(),
  maximumCostUsd: numeric('maximum_cost_usd',{precision:12,scale:6}).notNull().default('0'), costUsd: numeric('cost_usd',{precision:12,scale:6}).notNull().default('0'),
  providerId: text('provider_id'), assetId: text('asset_id'), failureReasonCodes: jsonb('failure_reason_codes').notNull().default([]),
  maximumAttempts: integer('maximum_attempts').notNull().default(2), attempts: integer('attempts').notNull().default(0), leaseOwner: text('lease_owner'),
  leaseExpiresAt: timestamp('lease_expires_at',{withTimezone:true}), completedAt: timestamp('completed_at',{withTimezone:true}),
  createdAt: timestamp('created_at',{withTimezone:true}).notNull().defaultNow(), updatedAt: timestamp('updated_at',{withTimezone:true}).notNull().defaultNow()
});

export const mediaAssets = media.table('assets', {
  id: text('id').primaryKey(), tenantId: text('tenant_id').notNull(), storyId: text('story_id').notNull(), childId: text('child_id').notNull(),
  role: text('role').notNull(), contentType: text('content_type').notNull(), storageKey: text('storage_key').notNull().unique(), publicUrl: text('public_url'),
  checksum: text('checksum').notNull(), bytes: bigint('bytes',{mode:'number'}).notNull(), providerId: text('provider_id').notNull(),
  certificationPassportId: text('certification_passport_id').notNull(), status: text('status').notNull(), metadata: jsonb('metadata').notNull().default({}),
  createdAt: timestamp('created_at',{withTimezone:true}).notNull().defaultNow(), deletedAt: timestamp('deleted_at',{withTimezone:true})
});

export const mediaStoryLinks = media.table('story_links', {
  id: text('id').primaryKey(), tenantId: text('tenant_id').notNull(), storyId: text('story_id').notNull(), childId: text('child_id').notNull(),
  role: text('role').notNull(), pageNumber: integer('page_number'), assetId: text('asset_id').notNull(), status: text('status').notNull(),
  publicUrl: text('public_url'), checksum: text('checksum'), createdAt: timestamp('created_at',{withTimezone:true}).notNull().defaultNow()
});

export const dataWorkflows = operations.table('data_workflows', {
  id: text('id').primaryKey(), tenantId: text('tenant_id').notNull(), type: text('type').notNull(), subjectId: text('subject_id').notNull(),
  status: text('status').notNull(), currentStep: text('current_step').notNull(), completedSteps: jsonb('completed_steps').notNull().default([]),
  failureReasonCodes: jsonb('failure_reason_codes').notNull().default([]), requestedByActorId: text('requested_by_actor_id').notNull(),
  artifactUrl: text('artifact_url'), artifactChecksum: text('artifact_checksum'), createdAt: timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
  completedAt: timestamp('completed_at',{withTimezone:true}), updatedAt: timestamp('updated_at',{withTimezone:true}).notNull().defaultNow()
});

export const providerHealth = operations.table('provider_health', {
  providerId: text('provider_id').notNull(), capabilityRole: text('capability_role').notNull(), status: text('status').notNull(),
  certificationPassportId: text('certification_passport_id'), latencyP95Ms: integer('latency_p95_ms'), failureRate: numeric('failure_rate',{precision:7,scale:6}),
  costDrift: numeric('cost_drift',{precision:9,scale:4}), observedAt: timestamp('observed_at',{withTimezone:true}).notNull().defaultNow()
}, table => [primaryKey({columns:[table.providerId,table.capabilityRole]})]);


export const mathConceptRegistry = math.table('concept_registry', {
  id: text('id').primaryKey(), domain: text('domain').notNull(), title: text('title').notNull(), description: text('description').notNull(),
  ageBands: jsonb('age_bands').notNull(), prerequisiteIds: jsonb('prerequisite_ids').notNull().default([]), generatorId: text('generator_id').notNull(),
  evidenceBoundary: text('evidence_boundary').notNull(), curriculumTags: jsonb('curriculum_tags').notNull().default([]), catalogVersion: text('catalog_version').notNull(),
  status: text('status').notNull().default('active'), createdAt: timestamp('created_at',{withTimezone:true}).notNull().defaultNow(), updatedAt: timestamp('updated_at',{withTimezone:true}).notNull().defaultNow()
});

export const mathGeneratorVersions = math.table('generator_versions', {
  version: text('version').primaryKey(), catalogVersion: text('catalog_version').notNull(), deterministic: boolean('deterministic').notNull().default(true),
  sourceManifestHash: text('source_manifest_hash').notNull(), status: text('status').notNull().default('candidate'), certifiedAt: timestamp('certified_at',{withTimezone:true}),
  createdAt: timestamp('created_at',{withTimezone:true}).notNull().defaultNow()
});

export const mathProblemSets = math.table('problem_sets', {
  id: text('id').primaryKey(), tenantId: text('tenant_id').notNull(), childId: text('child_id').notNull(), actorId: text('actor_id').notNull(),
  ageBand: text('age_band').notNull(), conceptIds: jsonb('concept_ids').notNull(), difficulty: integer('difficulty').notNull(), seedHash: text('seed_hash').notNull(),
  generatorVersion: text('generator_version').notNull(), contentHash: text('content_hash').notNull(), problemCount: integer('problem_count').notNull(),
  status: text('status').notNull(), requestHash: text('request_hash').notNull(), createdAt: timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
  updatedAt: timestamp('updated_at',{withTimezone:true}).notNull().defaultNow(), deletedAt: timestamp('deleted_at',{withTimezone:true})
});

export const mathProblemItems = math.table('problem_items', {
  id: text('id').primaryKey(), tenantId: text('tenant_id').notNull(), problemSetId: text('problem_set_id').notNull(), childId: text('child_id').notNull(),
  sequenceNumber: integer('sequence_number').notNull(), conceptId: text('concept_id').notNull(), difficulty: integer('difficulty').notNull(), generatorId: text('generator_id').notNull(),
  generatorVersion: text('generator_version').notNull(), signature: text('signature').notNull(), problem: jsonb('problem').notNull(),
  createdAt: timestamp('created_at',{withTimezone:true}).notNull().defaultNow()
});

export const mathAnswerChecks = math.table('answer_checks', {
  id: text('id').primaryKey(), tenantId: text('tenant_id').notNull(), problemSetId: text('problem_set_id').notNull(), problemId: text('problem_id').notNull(),
  childId: text('child_id').notNull(), actorId: text('actor_id').notNull(), submittedAnswer: jsonb('submitted_answer').notNull(), normalizedAnswer: jsonb('normalized_answer'),
  isCorrect: boolean('is_correct').notNull(), feedbackCode: text('feedback_code').notNull(), mistake: jsonb('mistake'), result: jsonb('result').notNull(),
  verifierVersion: text('verifier_version').notNull(), requestHash: text('request_hash').notNull(), createdAt: timestamp('created_at',{withTimezone:true}).notNull().defaultNow()
});
