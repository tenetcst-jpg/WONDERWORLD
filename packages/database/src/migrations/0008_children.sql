CREATE TABLE IF NOT EXISTS family.children (
  id text PRIMARY KEY,
  family_id text NOT NULL REFERENCES family.families(id) ON DELETE CASCADE,
  tenant_id text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  version integer NOT NULL DEFAULT 1,
  created_by_actor_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS children_tenant_active_idx
  ON family.children(tenant_id, status) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS family.child_profiles (
  child_id text PRIMARY KEY REFERENCES family.children(id) ON DELETE CASCADE,
  tenant_id text NOT NULL,
  display_name text NOT NULL,
  age_band text NOT NULL CHECK (age_band IN ('2-3','4-5','6-7','8-10')),
  preferred_language text NOT NULL,
  timezone text NOT NULL DEFAULT 'UTC',
  accessibility_settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  safety_settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  version integer NOT NULL DEFAULT 1,
  updated_by_actor_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS family.child_preferences (
  id text PRIMARY KEY,
  child_id text NOT NULL REFERENCES family.children(id) ON DELETE CASCADE,
  tenant_id text NOT NULL,
  preference_key text NOT NULL,
  preference_value jsonb NOT NULL,
  source_type text NOT NULL CHECK (source_type IN ('parent_explicit','child_explicit','behavioural','system_inference')),
  confidence numeric(5,4) NOT NULL DEFAULT 1.0,
  status text NOT NULL DEFAULT 'active',
  first_observed_at timestamptz NOT NULL DEFAULT now(),
  last_confirmed_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  UNIQUE(child_id, preference_key, source_type)
);
