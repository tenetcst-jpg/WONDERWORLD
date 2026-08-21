CREATE TABLE IF NOT EXISTS security.policy_decisions (
  id text PRIMARY KEY,
  tenant_id text,
  actor_id text NOT NULL,
  actor_type text NOT NULL,
  action text NOT NULL,
  resource_type text NOT NULL,
  resource_id text,
  purpose_code text NOT NULL,
  decision text NOT NULL CHECK (decision IN ('allow','allow_with_restrictions','require_step_up','require_human_approval','deny')),
  permitted_fields jsonb NOT NULL DEFAULT '[]'::jsonb,
  obligations jsonb NOT NULL DEFAULT '[]'::jsonb,
  reason_codes jsonb NOT NULL DEFAULT '[]'::jsonb,
  policy_version text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS policy_decisions_actor_idx
  ON security.policy_decisions(actor_id, created_at DESC);

CREATE TABLE IF NOT EXISTS security.consents (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  child_id text NOT NULL REFERENCES family.children(id) ON DELETE CASCADE,
  purpose_code text NOT NULL,
  status text NOT NULL CHECK (status IN ('active','revoked')),
  version integer NOT NULL DEFAULT 1,
  granted_by_actor_id text NOT NULL,
  recipient_scope jsonb NOT NULL DEFAULT '{}'::jsonb,
  provider_permissions jsonb NOT NULL DEFAULT '{}'::jsonb,
  retention_conditions jsonb NOT NULL DEFAULT '{}'::jsonb,
  expires_at timestamptz,
  revoked_at timestamptz,
  propagation_status text NOT NULL DEFAULT 'enforced' CHECK (propagation_status IN ('enforced','pending','failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(child_id, purpose_code)
);

CREATE TABLE IF NOT EXISTS security.consent_versions (
  consent_id text NOT NULL REFERENCES security.consents(id) ON DELETE CASCADE,
  version integer NOT NULL,
  tenant_id text NOT NULL,
  child_id text NOT NULL,
  purpose_code text NOT NULL,
  status text NOT NULL,
  snapshot jsonb NOT NULL,
  changed_by_actor_id text NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(consent_id, version)
);

CREATE TABLE IF NOT EXISTS security.capability_tokens (
  id text PRIMARY KEY,
  token_hash text NOT NULL UNIQUE,
  tenant_id text NOT NULL,
  actor_id text NOT NULL,
  task_id text NOT NULL,
  action text NOT NULL,
  resource_type text NOT NULL,
  resource_id text,
  purpose_code text NOT NULL,
  privacy_ceiling text NOT NULL,
  provider_restrictions jsonb NOT NULL DEFAULT '[]'::jsonb,
  maximum_uses integer NOT NULL DEFAULT 1,
  uses integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
