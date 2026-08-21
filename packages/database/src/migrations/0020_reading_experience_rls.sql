ALTER TABLE reading.sessions ENABLE ROW LEVEL SECURITY; ALTER TABLE reading.sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE reading.events ENABLE ROW LEVEL SECURITY; ALTER TABLE reading.events FORCE ROW LEVEL SECURITY;
ALTER TABLE reading.feedback ENABLE ROW LEVEL SECURITY; ALTER TABLE reading.feedback FORCE ROW LEVEL SECURITY;
ALTER TABLE reading.known_words ENABLE ROW LEVEL SECURITY; ALTER TABLE reading.known_words FORCE ROW LEVEL SECURITY;
ALTER TABLE evaluation.normalized_evidence ENABLE ROW LEVEL SECURITY; ALTER TABLE evaluation.normalized_evidence FORCE ROW LEVEL SECURITY;

CREATE POLICY reading_sessions_tenant ON reading.sessions USING (tenant_id=current_setting('app.tenant_id',true)) WITH CHECK (tenant_id=current_setting('app.tenant_id',true));
CREATE POLICY reading_events_tenant ON reading.events USING (tenant_id=current_setting('app.tenant_id',true)) WITH CHECK (tenant_id=current_setting('app.tenant_id',true));
CREATE POLICY reading_feedback_tenant ON reading.feedback USING (tenant_id=current_setting('app.tenant_id',true)) WITH CHECK (tenant_id=current_setting('app.tenant_id',true));
CREATE POLICY reading_known_words_tenant ON reading.known_words USING (tenant_id=current_setting('app.tenant_id',true)) WITH CHECK (tenant_id=current_setting('app.tenant_id',true));
CREATE POLICY evaluation_evidence_tenant ON evaluation.normalized_evidence USING (tenant_id=current_setting('app.tenant_id',true)) WITH CHECK (tenant_id=current_setting('app.tenant_id',true));
