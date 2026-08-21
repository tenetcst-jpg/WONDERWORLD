CREATE SCHEMA IF NOT EXISTS media;
CREATE TABLE story.character_visual_profiles(
 id text PRIMARY KEY,tenant_id text NOT NULL,story_id text NOT NULL,character_id text NOT NULL,genome jsonb NOT NULL,genome_version text NOT NULL,approved_at timestamptz NOT NULL,UNIQUE(story_id,character_id));
CREATE TABLE media.jobs(
 id text PRIMARY KEY,tenant_id text NOT NULL,story_id text NOT NULL,child_id text NOT NULL,role text NOT NULL,page_number integer,status text NOT NULL,request_hash text NOT NULL,maximum_cost_usd numeric(12,6) NOT NULL DEFAULT 0,cost_usd numeric(12,6) NOT NULL DEFAULT 0,provider_id text,asset_id text,failure_reason_codes jsonb NOT NULL DEFAULT '[]'::jsonb,maximum_attempts integer NOT NULL DEFAULT 2,attempts integer NOT NULL DEFAULT 0,lease_owner text,lease_expires_at timestamptz,completed_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX media_jobs_queue_idx ON media.jobs(status,created_at) WHERE status='queued';
CREATE TABLE media.assets(
 id text PRIMARY KEY,tenant_id text NOT NULL,story_id text NOT NULL,child_id text NOT NULL,role text NOT NULL,content_type text NOT NULL,storage_key text NOT NULL UNIQUE,public_url text,checksum text NOT NULL,bytes bigint NOT NULL,provider_id text NOT NULL,certification_passport_id text NOT NULL,status text NOT NULL,metadata jsonb NOT NULL DEFAULT '{}'::jsonb,created_at timestamptz NOT NULL DEFAULT now(),deleted_at timestamptz);
CREATE TABLE media.story_links(
 id text PRIMARY KEY,tenant_id text NOT NULL,story_id text NOT NULL,child_id text NOT NULL,role text NOT NULL,page_number integer,asset_id text NOT NULL,status text NOT NULL,public_url text,checksum text,created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX media_story_links_unique ON media.story_links(story_id,role,COALESCE(page_number,0));
