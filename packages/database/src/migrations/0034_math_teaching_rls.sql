ALTER TABLE math.teaching_lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE math.teaching_lessons FORCE ROW LEVEL SECURITY;
CREATE POLICY math_teaching_lessons_tenant_policy ON math.teaching_lessons
  USING(tenant_id=current_setting('app.tenant_id',true))
  WITH CHECK(tenant_id=current_setting('app.tenant_id',true));

ALTER TABLE math.teaching_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE math.teaching_events FORCE ROW LEVEL SECURITY;
CREATE POLICY math_teaching_events_tenant_policy ON math.teaching_events
  USING(tenant_id=current_setting('app.tenant_id',true))
  WITH CHECK(tenant_id=current_setting('app.tenant_id',true));
