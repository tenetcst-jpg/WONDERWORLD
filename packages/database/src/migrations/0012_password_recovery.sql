CREATE TABLE IF NOT EXISTS identity.password_reset_tokens (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS password_reset_user_idx
  ON identity.password_reset_tokens(user_id, created_at DESC);
