CREATE SCHEMA IF NOT EXISTS reading;
CREATE SCHEMA IF NOT EXISTS evaluation;

CREATE TABLE reading.sessions(
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  child_id text NOT NULL,
  story_id text NOT NULL,
  actor_id text NOT NULL,
  status text NOT NULL CHECK(status IN ('active','completed','closed')),
  current_page integer NOT NULL DEFAULT 1 CHECK(current_page > 0),
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  request_hash text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reading_sessions_child_story_idx ON reading.sessions(tenant_id,child_id,story_id,started_at DESC);

CREATE TABLE reading.events(
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  session_id text NOT NULL,
  child_id text NOT NULL,
  story_id text NOT NULL,
  event_type text NOT NULL,
  page_number integer,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reading_events_session_idx ON reading.events(tenant_id,session_id,occurred_at);

CREATE TABLE reading.feedback(
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  child_id text NOT NULL,
  story_id text NOT NULL,
  session_id text,
  actor_id text NOT NULL,
  source text NOT NULL CHECK(source IN ('child','parent')),
  child_choice text,
  parent_ratings jsonb NOT NULL DEFAULT '{}'::jsonb,
  correction text,
  report_unsafe boolean NOT NULL DEFAULT false,
  request_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reading_feedback_story_idx ON reading.feedback(tenant_id,story_id,created_at DESC);

CREATE TABLE reading.known_words(
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  child_id text NOT NULL,
  lemma text NOT NULL,
  status text NOT NULL CHECK(status IN ('known','learning','reset')),
  source text NOT NULL,
  last_confirmed_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(child_id,lemma)
);

CREATE TABLE evaluation.normalized_evidence(
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  child_id text NOT NULL,
  story_id text,
  source text NOT NULL,
  observation text NOT NULL,
  confidence numeric(5,4) NOT NULL,
  alternative_explanations jsonb NOT NULL DEFAULT '[]'::jsonb,
  candidate_effects jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL,
  valid_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX evaluation_evidence_child_idx ON evaluation.normalized_evidence(tenant_id,child_id,created_at DESC);
