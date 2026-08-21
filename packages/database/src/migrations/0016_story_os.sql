CREATE SCHEMA IF NOT EXISTS story;
CREATE SCHEMA IF NOT EXISTS operations;

-- Sprint 4 makes Hermes recovery idempotent for a single execution.
CREATE UNIQUE INDEX IF NOT EXISTS hermes_plan_execution_unique
  ON hermes.plans(execution_id);

CREATE TABLE story.requests(
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  child_id text NOT NULL,
  actor_id text NOT NULL,
  mode text NOT NULL CHECK(mode IN ('auto','custom')),
  custom_parameters jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL CHECK(status IN ('reserving','accepted','planning','queued','generating','specialist_review','hermes_review','repairing_once','fallback_generating','published','cancelled','rejected','failed')),
  job_id text NOT NULL UNIQUE,
  request_hash text NOT NULL,
  expected_profile_version integer NOT NULL,
  hermes_request_id text REFERENCES hermes.requests(id),
  hermes_execution_id text REFERENCES hermes.executions(id),
  context_envelope_id text REFERENCES hermes.context_envelopes(id),
  plan_id text,
  published_story_id text,
  external_text_ai_allowed boolean NOT NULL DEFAULT false,
  maximum_text_cost_usd numeric(12,6) NOT NULL DEFAULT 0 CHECK(maximum_text_cost_usd >= 0),
  maximum_repair_cost_usd numeric(12,6) NOT NULL DEFAULT 0 CHECK(maximum_repair_cost_usd >= 0),
  repair_count integer NOT NULL DEFAULT 0 CHECK(repair_count BETWEEN 0 AND 1),
  failure_reason_codes jsonb NOT NULL DEFAULT '[]',
  cancellation_reason_code text,
  cancelled_at timestamptz,
  processing_owner text,
  processing_started_at timestamptz,
  processing_lease_expires_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX story_requests_tenant_status_idx ON story.requests(tenant_id,status,created_at DESC);
CREATE INDEX story_requests_child_idx ON story.requests(tenant_id,child_id,created_at DESC);

CREATE TABLE story.profile_snapshots(
  id text PRIMARY KEY,
  request_id text NOT NULL REFERENCES story.requests(id) ON DELETE CASCADE,
  tenant_id text NOT NULL,
  snapshot jsonb NOT NULL,
  content_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(request_id,content_hash)
);

CREATE TABLE story.plans(
  id text PRIMARY KEY,
  request_id text NOT NULL UNIQUE REFERENCES story.requests(id) ON DELETE CASCADE,
  tenant_id text NOT NULL,
  hermes_plan_id text NOT NULL REFERENCES hermes.plans(id),
  plan jsonb NOT NULL,
  prompt_version text NOT NULL,
  seed bigint NOT NULL,
  fingerprint_hash text NOT NULL,
  fingerprint_components jsonb NOT NULL DEFAULT '[]',
  status text NOT NULL CHECK(status IN ('draft','approved','superseded')),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE story.requests ADD CONSTRAINT story_requests_plan_fk FOREIGN KEY(plan_id) REFERENCES story.plans(id);

CREATE TABLE operations.model_executions(
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  hermes_execution_id text NOT NULL REFERENCES hermes.executions(id),
  task_role text NOT NULL,
  route_id text NOT NULL,
  provider_id text NOT NULL,
  model_id text NOT NULL,
  certification_passport_id text NOT NULL,
  prompt_version text NOT NULL,
  status text NOT NULL CHECK(status IN ('success','quarantined','failed')),
  input_tokens integer,
  output_tokens integer,
  cost_usd numeric(12,6) NOT NULL DEFAULT 0 CHECK(cost_usd >= 0),
  latency_ms integer NOT NULL CHECK(latency_ms >= 0),
  schema_passed boolean NOT NULL,
  response_hash text NOT NULL,
  reason_codes jsonb NOT NULL DEFAULT '[]',
  provider_request_id text,
  repair_of_execution_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX model_executions_tenant_created_idx ON operations.model_executions(tenant_id,created_at DESC);
CREATE INDEX model_executions_hermes_idx ON operations.model_executions(hermes_execution_id);

CREATE TABLE story.candidates(
  id text PRIMARY KEY,
  request_id text NOT NULL REFERENCES story.requests(id),
  tenant_id text NOT NULL,
  model_execution_id text NOT NULL,
  source_route text NOT NULL,
  provider_id text NOT NULL,
  model_id text NOT NULL,
  response_hash text NOT NULL,
  candidate jsonb NOT NULL,
  schema_passed boolean NOT NULL,
  quarantine_status text NOT NULL CHECK(quarantine_status IN ('quarantined','released','rejected')),
  publication_status text NOT NULL CHECK(publication_status IN ('candidate','published','rejected','superseded')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX story_candidates_request_idx ON story.candidates(request_id,created_at DESC);

CREATE TABLE story.quality_reviews(
  id text PRIMARY KEY,
  request_id text NOT NULL REFERENCES story.requests(id),
  candidate_id text NOT NULL REFERENCES story.candidates(id),
  tenant_id text NOT NULL,
  validator_version text NOT NULL,
  decision text NOT NULL CHECK(decision IN ('pass','repair_once','reject','fallback')),
  findings jsonb NOT NULL DEFAULT '[]',
  scores jsonb NOT NULL DEFAULT '{}',
  candidate_fingerprint_hash text NOT NULL,
  candidate_fingerprint_components jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE story.repair_attempts(
  id text PRIMARY KEY,
  request_id text NOT NULL REFERENCES story.requests(id),
  tenant_id text NOT NULL,
  original_candidate_id text REFERENCES story.candidates(id),
  repaired_candidate_id text NOT NULL REFERENCES story.candidates(id),
  model_execution_id text NOT NULL,
  findings jsonb NOT NULL DEFAULT '[]',
  status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(request_id)
);

CREATE TABLE story.published_stories(
  id text PRIMARY KEY,
  request_id text NOT NULL UNIQUE REFERENCES story.requests(id),
  tenant_id text NOT NULL,
  child_id text NOT NULL,
  candidate_id text NOT NULL REFERENCES story.candidates(id),
  hermes_publication_review_id text NOT NULL REFERENCES hermes.publication_reviews(id),
  title text NOT NULL,
  summary text NOT NULL,
  source_route text NOT NULL,
  status text NOT NULL CHECK(status IN ('published','deleted','superseded')),
  version integer NOT NULL DEFAULT 1,
  published_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE story.requests ADD CONSTRAINT story_requests_published_story_fk FOREIGN KEY(published_story_id) REFERENCES story.published_stories(id);
CREATE INDEX published_stories_child_idx ON story.published_stories(tenant_id,child_id,published_at DESC);

CREATE TABLE story.story_pages(
  story_id text NOT NULL REFERENCES story.published_stories(id) ON DELETE CASCADE,
  tenant_id text NOT NULL,
  page_number integer NOT NULL CHECK(page_number BETWEEN 1 AND 20),
  text text NOT NULL,
  scene_description text NOT NULL,
  emotional_beat text NOT NULL,
  pronunciation_words jsonb NOT NULL DEFAULT '[]',
  PRIMARY KEY(story_id,page_number)
);

CREATE TABLE story.story_characters(
  story_id text NOT NULL REFERENCES story.published_stories(id) ON DELETE CASCADE,
  tenant_id text NOT NULL,
  character_id text NOT NULL,
  name text NOT NULL,
  role text NOT NULL,
  visual_continuity text NOT NULL,
  sort_order integer NOT NULL,
  PRIMARY KEY(story_id,character_id)
);

CREATE TABLE story.story_fingerprints(
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  child_id text NOT NULL,
  story_id text NOT NULL UNIQUE REFERENCES story.published_stories(id) ON DELETE CASCADE,
  fingerprint_hash text NOT NULL,
  components jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX story_fingerprints_child_idx ON story.story_fingerprints(tenant_id,child_id,created_at DESC);
