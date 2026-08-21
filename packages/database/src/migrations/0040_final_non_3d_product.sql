CREATE SCHEMA IF NOT EXISTS experience;
CREATE SCHEMA IF NOT EXISTS school;
CREATE SCHEMA IF NOT EXISTS cios;

CREATE TABLE experience.daily_journeys(
  id text PRIMARY KEY, tenant_id text NOT NULL, child_id text NOT NULL,
  journey_date date NOT NULL, source_plan_id text, compiled_journey jsonb NOT NULL,
  content_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT daily_journeys_hash_check CHECK(content_hash ~ '^[a-f0-9]{64}$'),
  CONSTRAINT daily_journeys_child_fk FOREIGN KEY(child_id,tenant_id) REFERENCES family.children(id,tenant_id) ON DELETE CASCADE,
  UNIQUE(tenant_id,child_id,journey_date), UNIQUE(id,tenant_id)
);

CREATE TABLE experience.mission_events(
  id text PRIMARY KEY, tenant_id text NOT NULL, child_id text NOT NULL,
  journey_id text NOT NULL, mission_id text NOT NULL,
  event_type text NOT NULL CHECK(event_type IN('started','completed','skipped','paused')),
  reason_code text, occurred_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mission_events_journey_fk FOREIGN KEY(journey_id,tenant_id) REFERENCES experience.daily_journeys(id,tenant_id) ON DELETE CASCADE,
  CONSTRAINT mission_events_child_fk FOREIGN KEY(child_id,tenant_id) REFERENCES family.children(id,tenant_id) ON DELETE CASCADE
);
CREATE INDEX mission_events_child_time ON experience.mission_events(tenant_id,child_id,occurred_at DESC);

CREATE TABLE experience.story_worlds(
  id text PRIMARY KEY, tenant_id text NOT NULL, child_id text NOT NULL,
  title text NOT NULL, specification jsonb NOT NULL, continuity_hash text NOT NULL,
  version integer NOT NULL DEFAULT 1, status text NOT NULL DEFAULT 'active',
  created_by_actor_id text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT story_world_status CHECK(status IN('active','archived')),
  CONSTRAINT story_world_hash CHECK(continuity_hash ~ '^[a-f0-9]{64}$'),
  CONSTRAINT story_world_child_fk FOREIGN KEY(child_id,tenant_id) REFERENCES family.children(id,tenant_id) ON DELETE CASCADE,
  UNIQUE(id,tenant_id)
);
CREATE INDEX story_worlds_child ON experience.story_worlds(tenant_id,child_id,updated_at DESC);

CREATE TABLE experience.worksheet_packs(
  id text PRIMARY KEY, tenant_id text NOT NULL, child_id text NOT NULL, problem_set_id text NOT NULL,
  worksheet jsonb NOT NULL, content_hash text NOT NULL, created_by_actor_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT worksheet_hash CHECK(content_hash ~ '^[a-f0-9]{64}$'),
  CONSTRAINT worksheet_child_fk FOREIGN KEY(child_id,tenant_id) REFERENCES family.children(id,tenant_id) ON DELETE CASCADE,
  CONSTRAINT worksheet_set_fk FOREIGN KEY(problem_set_id,tenant_id) REFERENCES math.problem_sets(id,tenant_id) ON DELETE CASCADE,
  UNIQUE(tenant_id,problem_set_id)
);

CREATE TABLE experience.worksheet_captures(
  id text PRIMARY KEY, tenant_id text NOT NULL, child_id text NOT NULL,
  object_key text NOT NULL, content_type text NOT NULL, byte_size integer NOT NULL,
  checksum text NOT NULL, status text NOT NULL DEFAULT 'awaiting_parent_review',
  parent_transcription jsonb, confirmed_by_actor_id text, confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT worksheet_capture_status CHECK(status IN('quarantined','awaiting_parent_review','confirmed','rejected')),
  CONSTRAINT worksheet_capture_type CHECK(content_type IN('image/jpeg','image/png','application/pdf')),
  CONSTRAINT worksheet_capture_size CHECK(byte_size BETWEEN 1 AND 10485760),
  CONSTRAINT worksheet_capture_child_fk FOREIGN KEY(child_id,tenant_id) REFERENCES family.children(id,tenant_id) ON DELETE CASCADE
);

CREATE TABLE school.connections(
  id text PRIMARY KEY, tenant_id text NOT NULL, child_id text NOT NULL,
  school_display_name text NOT NULL, teacher_display_name text NOT NULL,
  status text NOT NULL DEFAULT 'pending_parent_approval', share_scope jsonb NOT NULL DEFAULT '[]'::jsonb,
  parent_approved_at timestamptz, approved_by_actor_id text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT school_connection_status CHECK(status IN('pending_parent_approval','active','paused','revoked')),
  CONSTRAINT school_connection_child_fk FOREIGN KEY(child_id,tenant_id) REFERENCES family.children(id,tenant_id) ON DELETE CASCADE,
  UNIQUE(id,tenant_id)
);

CREATE TABLE school.assignments(
  id text PRIMARY KEY, tenant_id text NOT NULL, connection_id text NOT NULL, child_id text NOT NULL,
  title text NOT NULL, instructions text NOT NULL, activity_type text NOT NULL,
  activity_reference jsonb NOT NULL, due_at timestamptz, status text NOT NULL DEFAULT 'assigned',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT school_assignment_type CHECK(activity_type IN('reading','mathematics','conversation','real_world')),
  CONSTRAINT school_assignment_status CHECK(status IN('assigned','started','completed','returned','withdrawn')),
  CONSTRAINT school_assignment_connection_fk FOREIGN KEY(connection_id,tenant_id) REFERENCES school.connections(id,tenant_id) ON DELETE CASCADE,
  CONSTRAINT school_assignment_child_fk FOREIGN KEY(child_id,tenant_id) REFERENCES family.children(id,tenant_id) ON DELETE CASCADE,
  UNIQUE(id,tenant_id)
);

CREATE TABLE school.submissions(
  id text PRIMARY KEY, tenant_id text NOT NULL, assignment_id text NOT NULL, child_id text NOT NULL,
  completion_summary jsonb NOT NULL, child_message text, parent_approved_share boolean NOT NULL DEFAULT false,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT school_submission_assignment_fk FOREIGN KEY(assignment_id,tenant_id) REFERENCES school.assignments(id,tenant_id) ON DELETE CASCADE,
  CONSTRAINT school_submission_child_fk FOREIGN KEY(child_id,tenant_id) REFERENCES family.children(id,tenant_id) ON DELETE CASCADE,
  UNIQUE(tenant_id,assignment_id)
);

CREATE TABLE cios.activity_decisions(
  id text PRIMARY KEY, tenant_id text NOT NULL, child_id text NOT NULL,
  decision_date date NOT NULL, selected_activity_type text NOT NULL,
  selected_reference jsonb NOT NULL, reason_codes jsonb NOT NULL,
  source_versions jsonb NOT NULL, content_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cios_decision_type CHECK(selected_activity_type IN('story','mathematics','conversation','real_world','school_assignment','rest')),
  CONSTRAINT cios_decision_hash CHECK(content_hash ~ '^[a-f0-9]{64}$'),
  CONSTRAINT cios_decision_child_fk FOREIGN KEY(child_id,tenant_id) REFERENCES family.children(id,tenant_id) ON DELETE CASCADE,
  UNIQUE(tenant_id,child_id,decision_date), UNIQUE(id,tenant_id)
);

CREATE TABLE cios.interaction_events(
  id text PRIMARY KEY, tenant_id text NOT NULL, child_id text NOT NULL,
  decision_id text, event_type text NOT NULL, payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cios_event_type CHECK(event_type IN('presented','started','paused','completed','skipped','child_declined','adult_override')),
  CONSTRAINT cios_event_decision_fk FOREIGN KEY(decision_id,tenant_id) REFERENCES cios.activity_decisions(id,tenant_id) ON DELETE SET NULL,
  CONSTRAINT cios_event_child_fk FOREIGN KEY(child_id,tenant_id) REFERENCES family.children(id,tenant_id) ON DELETE CASCADE
);

COMMENT ON SCHEMA cios IS 'Child Interaction Orchestration System: deterministic non-3D activity coordination, never a diagnostic or engagement-maximization engine.';
