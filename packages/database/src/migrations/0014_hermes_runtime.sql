CREATE SCHEMA IF NOT EXISTS hermes;

CREATE TABLE hermes.requests(
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  actor_id text NOT NULL,
  subject_scope text NOT NULL CHECK(subject_scope IN ('child','family','class','school','platform')),
  subject_id text NOT NULL,
  request_type text NOT NULL,
  intent jsonb NOT NULL,
  purpose_code text NOT NULL,
  policy_decision_id text NOT NULL,
  status text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hermes_requests_tenant_status_idx ON hermes.requests(tenant_id,status,created_at DESC);

CREATE TABLE hermes.executions(
  id text PRIMARY KEY,
  request_id text NOT NULL REFERENCES hermes.requests(id),
  tenant_id text NOT NULL,
  status text NOT NULL,
  cost_budget_usd numeric(12,6) NOT NULL CHECK(cost_budget_usd >= 0),
  cost_used_usd numeric(12,6) NOT NULL DEFAULT 0 CHECK(cost_used_usd >= 0),
  deadline_at timestamptz,
  emergency_mode text NOT NULL,
  cancellation_reason_code text,
  cancelled_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hermes_executions_tenant_status_idx ON hermes.executions(tenant_id,status,updated_at DESC);

CREATE TABLE hermes.context_envelopes(
  id text PRIMARY KEY,
  execution_id text NOT NULL REFERENCES hermes.executions(id),
  tenant_id text NOT NULL,
  content_hash text NOT NULL,
  context_budget integer NOT NULL CHECK(context_budget > 0),
  knowledge_pack_versions jsonb NOT NULL DEFAULT '[]',
  policy_constraints jsonb NOT NULL DEFAULT '[]',
  privacy_restrictions jsonb NOT NULL DEFAULT '[]',
  excluded_data_scopes jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  UNIQUE(execution_id,content_hash)
);

CREATE TABLE hermes.context_items(
  id text PRIMARY KEY,
  envelope_id text NOT NULL REFERENCES hermes.context_envelopes(id) ON DELETE CASCADE,
  tenant_id text NOT NULL,
  category text NOT NULL,
  reference_id text NOT NULL,
  confidence numeric(5,4) NOT NULL CHECK(confidence >= 0 AND confidence <= 1),
  authority_rank integer NOT NULL,
  inclusion_reason text NOT NULL
);
CREATE INDEX hermes_context_items_envelope_idx ON hermes.context_items(envelope_id,category);

CREATE TABLE hermes.plans(
  id text PRIMARY KEY,
  execution_id text NOT NULL REFERENCES hermes.executions(id),
  tenant_id text NOT NULL,
  goal text NOT NULL,
  plan_template_id text NOT NULL,
  status text NOT NULL,
  maximum_steps integer NOT NULL CHECK(maximum_steps > 0),
  cost_budget_usd numeric(12,6) NOT NULL CHECK(cost_budget_usd >= 0),
  timeout_ms integer NOT NULL CHECK(timeout_ms > 0),
  permitted_engines jsonb NOT NULL DEFAULT '[]',
  success_condition text NOT NULL,
  failure_condition text NOT NULL,
  fallback_strategy_id text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE hermes.tasks(
  id text PRIMARY KEY,
  plan_id text NOT NULL REFERENCES hermes.plans(id),
  execution_id text NOT NULL REFERENCES hermes.executions(id),
  tenant_id text NOT NULL,
  step_key text NOT NULL,
  title text NOT NULL,
  engine_id text NOT NULL,
  status text NOT NULL,
  maximum_attempts integer NOT NULL CHECK(maximum_attempts BETWEEN 1 AND 3),
  attempts integer NOT NULL DEFAULT 0,
  timeout_ms integer NOT NULL CHECK(timeout_ms > 0),
  cost_budget_usd numeric(12,6) NOT NULL CHECK(cost_budget_usd >= 0),
  cost_used_usd numeric(12,6) NOT NULL DEFAULT 0 CHECK(cost_used_usd >= 0),
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(plan_id,step_key)
);
CREATE INDEX hermes_tasks_execution_status_idx ON hermes.tasks(execution_id,status);

CREATE TABLE hermes.task_dependencies(
  task_id text NOT NULL REFERENCES hermes.tasks(id) ON DELETE CASCADE,
  depends_on_task_id text NOT NULL REFERENCES hermes.tasks(id) ON DELETE CASCADE,
  tenant_id text NOT NULL,
  PRIMARY KEY(task_id,depends_on_task_id),
  CHECK(task_id <> depends_on_task_id)
);

CREATE TABLE hermes.routing_decisions(
  id text PRIMARY KEY,
  execution_id text NOT NULL REFERENCES hermes.executions(id),
  task_id text REFERENCES hermes.tasks(id),
  tenant_id text NOT NULL,
  capability_role text NOT NULL,
  selected_route text NOT NULL,
  certification_passport_id text,
  privacy_class text NOT NULL,
  estimated_cost_usd numeric(12,6),
  reason_codes jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE hermes.publication_reviews(
  id text PRIMARY KEY,
  execution_id text NOT NULL REFERENCES hermes.executions(id),
  tenant_id text NOT NULL,
  candidate_type text NOT NULL,
  candidate_id text NOT NULL,
  specialist_decision_id text NOT NULL,
  decision text NOT NULL,
  reason_codes jsonb NOT NULL DEFAULT '[]',
  constraints jsonb NOT NULL DEFAULT '[]',
  repair_count integer NOT NULL DEFAULT 0 CHECK(repair_count BETWEEN 0 AND 1),
  policy_version text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE hermes.fallback_activations(
  id text PRIMARY KEY,
  execution_id text NOT NULL REFERENCES hermes.executions(id),
  tenant_id text NOT NULL,
  fallback_type text NOT NULL,
  fallback_version text NOT NULL,
  reason_codes jsonb NOT NULL DEFAULT '[]',
  activated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE hermes.decision_records(
  id text PRIMARY KEY,
  execution_id text NOT NULL REFERENCES hermes.executions(id),
  tenant_id text NOT NULL,
  decision_type text NOT NULL,
  decision text NOT NULL,
  reason_codes jsonb NOT NULL DEFAULT '[]',
  evidence_references jsonb NOT NULL DEFAULT '[]',
  alternatives_considered jsonb NOT NULL DEFAULT '[]',
  policy_version text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
