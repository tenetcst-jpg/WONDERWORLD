CREATE TABLE math.teaching_engine_versions(
  version text PRIMARY KEY,
  compiler_version text NOT NULL,
  professor_version text NOT NULL,
  source_manifest_hash text NOT NULL,
  status text NOT NULL,
  certified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT math_teaching_engine_status CHECK(status IN('candidate','certified','revoked','superseded'))
);

INSERT INTO math.teaching_engine_versions(
  version,compiler_version,professor_version,source_manifest_hash,status)
VALUES('math-teaching-1.0.0','math-teaching-1.0.0','professor-cog-1.0.0','13f6b2fe52298d9341dfba2bff48ff655bcd85b7933c22c843514a156649e2c6','candidate');

CREATE TABLE math.teaching_lessons(
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  actor_id text NOT NULL,
  child_id text NOT NULL,
  problem_set_id text NOT NULL,
  problem_id text NOT NULL,
  concept_id text NOT NULL,
  active_representation text NOT NULL,
  unlock_level integer NOT NULL DEFAULT 0,
  professor_state text NOT NULL,
  lesson jsonb NOT NULL,
  compiler_version text NOT NULL,
  content_hash text NOT NULL,
  idempotency_key text NOT NULL,
  request_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT math_teaching_lesson_json CHECK(jsonb_typeof(lesson)='object'),
  CONSTRAINT math_teaching_unlock_level CHECK(unlock_level BETWEEN 0 AND 3),
  CONSTRAINT math_teaching_representation CHECK(active_representation IN(
    'counters','number_line','ten_frame','equal_groups','array','place_value_blocks',
    'fraction_bar','clock','coins','measurement','shape_lab','bar_chart','symbolic')),
  CONSTRAINT math_teaching_professor_state CHECK(professor_state IN(
    'welcome','notice','predict','explore','hinting','check','celebrate','paused','complete')),
  CONSTRAINT math_teaching_content_hash CHECK(content_hash ~ '^[a-f0-9]{64}$'),
  CONSTRAINT math_teaching_child_fk FOREIGN KEY(child_id,tenant_id)
    REFERENCES family.children(id,tenant_id) ON DELETE CASCADE,
  CONSTRAINT math_teaching_set_fk FOREIGN KEY(problem_set_id,tenant_id)
    REFERENCES math.problem_sets(id,tenant_id) ON DELETE CASCADE,
  CONSTRAINT math_teaching_problem_fk FOREIGN KEY(problem_id,tenant_id)
    REFERENCES math.problem_items(id,tenant_id) ON DELETE CASCADE,
  CONSTRAINT math_teaching_concept_fk FOREIGN KEY(concept_id)
    REFERENCES math.concept_registry(id),
  CONSTRAINT math_teaching_idempotency_unique UNIQUE(tenant_id,actor_id,idempotency_key),
  CONSTRAINT math_teaching_lesson_id_tenant_unique UNIQUE(id,tenant_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS math_answer_checks_id_tenant_unique
  ON math.answer_checks(id,tenant_id);

CREATE TABLE math.teaching_events(
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  actor_id text NOT NULL,
  child_id text NOT NULL,
  lesson_id text NOT NULL,
  event_type text NOT NULL,
  scene_id text,
  answer_check_id text,
  representation text NOT NULL,
  unlock_level integer NOT NULL,
  professor_state text NOT NULL,
  reason_codes jsonb NOT NULL DEFAULT '[]'::jsonb,
  idempotency_key text NOT NULL,
  request_hash text NOT NULL,
  occurred_at timestamptz NOT NULL,
  CONSTRAINT math_teaching_event_type CHECK(event_type IN(
    'lesson_started','scene_viewed','hint_requested','another_way_requested','answer_correct',
    'answer_incorrect','lesson_paused','lesson_resumed','lesson_completed')),
  CONSTRAINT math_teaching_event_unlock CHECK(unlock_level BETWEEN 0 AND 3),
  CONSTRAINT math_teaching_event_reasons CHECK(jsonb_typeof(reason_codes)='array'),
  CONSTRAINT math_teaching_event_representation CHECK(representation IN(
    'counters','number_line','ten_frame','equal_groups','array','place_value_blocks',
    'fraction_bar','clock','coins','measurement','shape_lab','bar_chart','symbolic')),
  CONSTRAINT math_teaching_event_professor_state CHECK(professor_state IN(
    'welcome','notice','predict','explore','hinting','check','celebrate','paused','complete')),
  CONSTRAINT math_teaching_event_child_fk FOREIGN KEY(child_id,tenant_id)
    REFERENCES family.children(id,tenant_id) ON DELETE CASCADE,
  CONSTRAINT math_teaching_event_lesson_fk FOREIGN KEY(lesson_id,tenant_id)
    REFERENCES math.teaching_lessons(id,tenant_id) ON DELETE CASCADE,
  CONSTRAINT math_teaching_event_check_fk FOREIGN KEY(answer_check_id,tenant_id)
    REFERENCES math.answer_checks(id,tenant_id) ON DELETE SET NULL,
  CONSTRAINT math_teaching_event_idempotency_unique UNIQUE(tenant_id,actor_id,idempotency_key)
);

CREATE INDEX math_teaching_lessons_child_created_idx
  ON math.teaching_lessons(tenant_id,child_id,created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX math_teaching_lessons_problem_idx
  ON math.teaching_lessons(tenant_id,problem_id,created_at DESC);
CREATE INDEX math_teaching_events_lesson_idx
  ON math.teaching_events(tenant_id,lesson_id,occurred_at,id);
