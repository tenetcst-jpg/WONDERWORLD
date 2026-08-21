ALTER TABLE family.children ENABLE ROW LEVEL SECURITY;
ALTER TABLE family.children FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS children_tenant ON family.children;
CREATE POLICY children_tenant ON family.children
  USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),''))
  WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),''));

ALTER TABLE family.child_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE family.child_profiles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS child_profiles_tenant ON family.child_profiles;
CREATE POLICY child_profiles_tenant ON family.child_profiles
  USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),''))
  WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),''));

ALTER TABLE family.child_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE family.child_preferences FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS child_preferences_tenant ON family.child_preferences;
CREATE POLICY child_preferences_tenant ON family.child_preferences
  USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),''))
  WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),''));

ALTER TABLE security.consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE security.consents FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS consents_tenant ON security.consents;
CREATE POLICY consents_tenant ON security.consents
  USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),''))
  WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),''));

ALTER TABLE security.consent_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE security.consent_versions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS consent_versions_tenant ON security.consent_versions;
CREATE POLICY consent_versions_tenant ON security.consent_versions
  USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),''))
  WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),''));

ALTER TABLE security.policy_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE security.policy_decisions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS policy_decisions_tenant ON security.policy_decisions;
CREATE POLICY policy_decisions_tenant ON security.policy_decisions
  USING(tenant_id IS NULL OR tenant_id=NULLIF(current_setting('app.tenant_id',true),''))
  WITH CHECK(tenant_id IS NULL OR tenant_id=NULLIF(current_setting('app.tenant_id',true),''));
