ALTER TABLE reading.sessions
  ADD CONSTRAINT reading_sessions_story_fk
  FOREIGN KEY(story_id) REFERENCES story.published_stories(id) ON DELETE CASCADE;
ALTER TABLE reading.events
  ADD CONSTRAINT reading_events_session_fk
  FOREIGN KEY(session_id) REFERENCES reading.sessions(id) ON DELETE CASCADE;
ALTER TABLE reading.feedback
  ADD CONSTRAINT reading_feedback_story_fk
  FOREIGN KEY(story_id) REFERENCES story.published_stories(id) ON DELETE CASCADE;
ALTER TABLE reading.known_words
  ADD CONSTRAINT reading_known_words_child_fk
  FOREIGN KEY(child_id) REFERENCES family.children(id) ON DELETE CASCADE;
ALTER TABLE evaluation.normalized_evidence
  ADD CONSTRAINT evaluation_evidence_confidence_check CHECK(confidence>=0 AND confidence<=1);

ALTER TABLE story.character_visual_profiles
  ADD CONSTRAINT character_visual_story_fk
  FOREIGN KEY(story_id) REFERENCES story.published_stories(id) ON DELETE CASCADE;
ALTER TABLE media.jobs
  ADD CONSTRAINT media_jobs_role_check CHECK(role IN('cover','page_scene','narration_manifest')),
  ADD CONSTRAINT media_jobs_status_check CHECK(status IN('queued','processing','ready','partial','failed','cancelled')),
  ADD CONSTRAINT media_jobs_attempts_check CHECK(attempts>=0 AND maximum_attempts BETWEEN 1 AND 5),
  ADD CONSTRAINT media_jobs_cost_check CHECK(maximum_cost_usd>=0 AND cost_usd>=0);
CREATE UNIQUE INDEX media_jobs_story_role_page_unique
  ON media.jobs(story_id,role,COALESCE(page_number,0));

ALTER TABLE media.assets
  ADD CONSTRAINT media_assets_role_check CHECK(role IN('cover','page_scene','narration_manifest')),
  ADD CONSTRAINT media_assets_status_check CHECK(status IN('quarantined','ready','rejected','deleted')),
  ADD CONSTRAINT media_assets_story_fk FOREIGN KEY(story_id) REFERENCES story.published_stories(id) ON DELETE CASCADE;
ALTER TABLE media.story_links
  ADD CONSTRAINT media_story_links_status_check CHECK(status IN('queued','ready','partial','failed','cancelled')),
  ADD CONSTRAINT media_story_links_story_fk FOREIGN KEY(story_id) REFERENCES story.published_stories(id) ON DELETE CASCADE,
  ADD CONSTRAINT media_story_links_asset_fk FOREIGN KEY(asset_id) REFERENCES media.assets(id) ON DELETE CASCADE;

CREATE INDEX media_assets_child_idx ON media.assets(tenant_id,child_id,status);
CREATE INDEX media_story_links_story_idx ON media.story_links(tenant_id,story_id,role,page_number);
CREATE INDEX reading_known_words_child_idx ON reading.known_words(tenant_id,child_id,status);
