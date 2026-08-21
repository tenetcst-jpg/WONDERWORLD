ALTER TABLE story.character_visual_profiles ENABLE ROW LEVEL SECURITY; ALTER TABLE story.character_visual_profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE media.jobs ENABLE ROW LEVEL SECURITY; ALTER TABLE media.jobs FORCE ROW LEVEL SECURITY;
ALTER TABLE media.assets ENABLE ROW LEVEL SECURITY; ALTER TABLE media.assets FORCE ROW LEVEL SECURITY;
ALTER TABLE media.story_links ENABLE ROW LEVEL SECURITY; ALTER TABLE media.story_links FORCE ROW LEVEL SECURITY;
CREATE POLICY story_character_visual_profiles_tenant ON story.character_visual_profiles USING(tenant_id=current_setting('app.tenant_id',true)) WITH CHECK(tenant_id=current_setting('app.tenant_id',true));
CREATE POLICY media_jobs_tenant ON media.jobs USING(tenant_id=current_setting('app.tenant_id',true)) WITH CHECK(tenant_id=current_setting('app.tenant_id',true));
CREATE POLICY media_assets_tenant ON media.assets USING(tenant_id=current_setting('app.tenant_id',true)) WITH CHECK(tenant_id=current_setting('app.tenant_id',true));
CREATE POLICY media_story_links_tenant ON media.story_links USING(tenant_id=current_setting('app.tenant_id',true)) WITH CHECK(tenant_id=current_setting('app.tenant_id',true));
