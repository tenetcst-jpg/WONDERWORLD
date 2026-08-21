ALTER TABLE identity.users
  ADD COLUMN IF NOT EXISTS password_hash text,
  ADD COLUMN IF NOT EXISTS email_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS identity.email_verification_tokens (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS email_verification_user_idx
  ON identity.email_verification_tokens(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS identity.sessions (
  id text PRIMARY KEY,
  actor_type text NOT NULL CHECK (actor_type IN ('human','child')),
  user_id text REFERENCES identity.users(id) ON DELETE CASCADE,
  child_id text,
  tenant_id text,
  access_token_hash text NOT NULL UNIQUE,
  refresh_token_hash text UNIQUE,
  token_family_id text NOT NULL,
  refresh_generation integer NOT NULL DEFAULT 0,
  risk_level text NOT NULL DEFAULT 'normal',
  access_expires_at timestamptz NOT NULL,
  refresh_expires_at timestamptz,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sessions_exact_actor CHECK (
    (actor_type='human' AND user_id IS NOT NULL AND child_id IS NULL)
    OR (actor_type='child' AND user_id IS NULL AND child_id IS NOT NULL AND tenant_id IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS sessions_user_active_idx
  ON identity.sessions(user_id, revoked_at, access_expires_at);
CREATE INDEX IF NOT EXISTS sessions_child_active_idx
  ON identity.sessions(child_id, revoked_at, access_expires_at);

CREATE TABLE IF NOT EXISTS identity.session_refresh_history (
  token_hash text PRIMARY KEY,
  session_id text NOT NULL REFERENCES identity.sessions(id) ON DELETE CASCADE,
  used_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS identity.passkey_credentials (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  credential_id text NOT NULL UNIQUE,
  public_key bytea NOT NULL,
  counter bigint NOT NULL DEFAULT 0,
  transports jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);

CREATE TABLE IF NOT EXISTS identity.passkey_challenges (
  id text PRIMARY KEY,
  user_id text REFERENCES identity.users(id) ON DELETE CASCADE,
  challenge_hash text NOT NULL UNIQUE,
  ceremony text NOT NULL CHECK (ceremony IN ('registration','authentication')),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
