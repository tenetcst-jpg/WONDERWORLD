CREATE TABLE family.learning_plans(
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  child_id text NOT NULL,
  actor_id text NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  version integer NOT NULL DEFAULT 1,
  specification jsonb NOT NULL,
  compiled_plan jsonb NOT NULL,
  content_hash text NOT NULL,
  parent_approved_at timestamptz,
  approved_by_actor_id text,
  idempotency_key text NOT NULL,
  request_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT learning_plans_status_check CHECK(status IN('draft','active','superseded','withdrawn')),
  CONSTRAINT learning_plans_version_check CHECK(version>0),
  CONSTRAINT learning_plans_specification_json CHECK(jsonb_typeof(specification)='object'),
  CONSTRAINT learning_plans_compiled_json CHECK(jsonb_typeof(compiled_plan)='object'),
  CONSTRAINT learning_plans_content_hash_check CHECK(content_hash ~ '^[a-f0-9]{64}$'),
  CONSTRAINT learning_plans_child_fk FOREIGN KEY(child_id,tenant_id)
    REFERENCES family.children(id,tenant_id) ON DELETE CASCADE,
  CONSTRAINT learning_plans_idempotency_unique UNIQUE(tenant_id,actor_id,idempotency_key),
  CONSTRAINT learning_plans_id_tenant_unique UNIQUE(id,tenant_id)
);

CREATE UNIQUE INDEX learning_plans_one_draft_per_child
  ON family.learning_plans(tenant_id,child_id) WHERE status='draft';
CREATE UNIQUE INDEX learning_plans_one_active_per_child
  ON family.learning_plans(tenant_id,child_id) WHERE status='active';
CREATE INDEX learning_plans_child_history
  ON family.learning_plans(tenant_id,child_id,updated_at DESC);

CREATE TABLE family.learning_plan_revisions(
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  plan_id text NOT NULL,
  child_id text NOT NULL,
  version integer NOT NULL,
  specification jsonb NOT NULL,
  compiled_plan jsonb NOT NULL,
  content_hash text NOT NULL,
  revision_note text NOT NULL,
  created_by_actor_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT learning_plan_revisions_version_check CHECK(version>0),
  CONSTRAINT learning_plan_revisions_specification_json CHECK(jsonb_typeof(specification)='object'),
  CONSTRAINT learning_plan_revisions_compiled_json CHECK(jsonb_typeof(compiled_plan)='object'),
  CONSTRAINT learning_plan_revisions_content_hash_check CHECK(content_hash ~ '^[a-f0-9]{64}$'),
  CONSTRAINT learning_plan_revisions_note_check CHECK(char_length(revision_note) BETWEEN 3 AND 500),
  CONSTRAINT learning_plan_revisions_plan_fk FOREIGN KEY(plan_id,tenant_id)
    REFERENCES family.learning_plans(id,tenant_id) ON DELETE CASCADE,
  CONSTRAINT learning_plan_revisions_child_fk FOREIGN KEY(child_id,tenant_id)
    REFERENCES family.children(id,tenant_id) ON DELETE CASCADE,
  CONSTRAINT learning_plan_revisions_plan_version_unique UNIQUE(tenant_id,plan_id,version)
);

CREATE INDEX learning_plan_revisions_plan_history
  ON family.learning_plan_revisions(tenant_id,plan_id,version DESC);

COMMENT ON TABLE family.learning_plans IS
  'Parent-authored, explicitly approved content plans. These are not diagnoses, rankings, or permanent child traits.';
COMMENT ON TABLE family.learning_plan_revisions IS
  'Append-only parent plan review history preserving exactly what was proposed before approval.';
