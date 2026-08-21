ALTER TABLE family.learning_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE family.learning_plans FORCE ROW LEVEL SECURITY;
CREATE POLICY learning_plans_tenant_policy ON family.learning_plans
  USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),''))
  WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),''));

ALTER TABLE family.learning_plan_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE family.learning_plan_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY learning_plan_revisions_tenant_policy ON family.learning_plan_revisions
  USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),''))
  WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),''));
