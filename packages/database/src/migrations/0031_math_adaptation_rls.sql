ALTER TABLE math.adaptation_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE math.adaptation_evidence FORCE ROW LEVEL SECURITY;
CREATE POLICY math_adaptation_evidence_tenant_policy ON math.adaptation_evidence
  USING(tenant_id=current_setting('app.tenant_id',true))
  WITH CHECK(tenant_id=current_setting('app.tenant_id',true));

ALTER TABLE math.adaptation_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE math.adaptation_snapshots FORCE ROW LEVEL SECURITY;
CREATE POLICY math_adaptation_snapshots_tenant_policy ON math.adaptation_snapshots
  USING(tenant_id=current_setting('app.tenant_id',true))
  WITH CHECK(tenant_id=current_setting('app.tenant_id',true));

ALTER TABLE math.misconception_hypotheses ENABLE ROW LEVEL SECURITY;
ALTER TABLE math.misconception_hypotheses FORCE ROW LEVEL SECURITY;
CREATE POLICY math_misconception_hypotheses_tenant_policy ON math.misconception_hypotheses
  USING(tenant_id=current_setting('app.tenant_id',true))
  WITH CHECK(tenant_id=current_setting('app.tenant_id',true));

ALTER TABLE math.adaptation_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE math.adaptation_decisions FORCE ROW LEVEL SECURITY;
CREATE POLICY math_adaptation_decisions_tenant_policy ON math.adaptation_decisions
  USING(tenant_id=current_setting('app.tenant_id',true))
  WITH CHECK(tenant_id=current_setting('app.tenant_id',true));

ALTER TABLE math.adaptation_resets ENABLE ROW LEVEL SECURITY;
ALTER TABLE math.adaptation_resets FORCE ROW LEVEL SECURITY;
CREATE POLICY math_adaptation_resets_tenant_policy ON math.adaptation_resets
  USING(tenant_id=current_setting('app.tenant_id',true))
  WITH CHECK(tenant_id=current_setting('app.tenant_id',true));
