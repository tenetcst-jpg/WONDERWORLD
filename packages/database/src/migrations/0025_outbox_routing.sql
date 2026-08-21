ALTER TABLE platform.outbox_events
  ADD COLUMN IF NOT EXISTS stream_name text NOT NULL DEFAULT 'platform-events';

UPDATE platform.outbox_events
SET stream_name = CASE
  WHEN event_name='StoryGenerationRequested' THEN 'story-generation'
  WHEN event_name='StoryMediaRequested' THEN 'story-media'
  ELSE 'platform-events'
END;

CREATE INDEX IF NOT EXISTS outbox_route_available_idx
ON platform.outbox_events(stream_name,available_at,created_at)
WHERE published_at IS NULL;
