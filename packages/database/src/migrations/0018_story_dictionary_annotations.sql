-- Sprint 4.1: offline dictionary metadata and deterministic difficult-word annotations.
ALTER TABLE story.story_pages
  ADD COLUMN IF NOT EXISTS dictionary_pack_id text NOT NULL DEFAULT 'wonder-dictionary-en-core',
  ADD COLUMN IF NOT EXISTS dictionary_pack_version text NOT NULL DEFAULT '0.1.0-starter',
  ADD COLUMN IF NOT EXISTS vocabulary_annotations jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE story.story_pages
  ADD CONSTRAINT story_page_vocabulary_annotations_array
  CHECK (jsonb_typeof(vocabulary_annotations) = 'array');

CREATE INDEX IF NOT EXISTS story_pages_vocabulary_annotations_gin
  ON story.story_pages USING gin(vocabulary_annotations);
