CREATE TABLE identity.users(id text PRIMARY KEY,email_normalized text NOT NULL UNIQUE,status text NOT NULL DEFAULT 'pending_verification',created_at timestamptz NOT NULL DEFAULT now());
