ALTER TABLE identity.users
  ADD COLUMN IF NOT EXISTS active_tenant_id text,
  ADD COLUMN IF NOT EXISTS active_family_role text;
CREATE INDEX IF NOT EXISTS users_active_tenant_idx
  ON identity.users(active_tenant_id) WHERE active_tenant_id IS NOT NULL;
