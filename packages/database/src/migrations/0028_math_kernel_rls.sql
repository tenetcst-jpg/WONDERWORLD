ALTER TABLE math.problem_sets ENABLE ROW LEVEL SECURITY;
ALTER TABLE math.problem_sets FORCE ROW LEVEL SECURITY;
ALTER TABLE math.problem_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE math.problem_items FORCE ROW LEVEL SECURITY;
ALTER TABLE math.answer_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE math.answer_checks FORCE ROW LEVEL SECURITY;

CREATE POLICY math_problem_sets_tenant_policy ON math.problem_sets
  USING(tenant_id=current_setting('app.tenant_id',true))
  WITH CHECK(tenant_id=current_setting('app.tenant_id',true));
CREATE POLICY math_problem_items_tenant_policy ON math.problem_items
  USING(tenant_id=current_setting('app.tenant_id',true))
  WITH CHECK(tenant_id=current_setting('app.tenant_id',true));
CREATE POLICY math_answer_checks_tenant_policy ON math.answer_checks
  USING(tenant_id=current_setting('app.tenant_id',true))
  WITH CHECK(tenant_id=current_setting('app.tenant_id',true));
