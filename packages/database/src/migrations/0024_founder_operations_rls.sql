ALTER TABLE operations.data_workflows ENABLE ROW LEVEL SECURITY; ALTER TABLE operations.data_workflows FORCE ROW LEVEL SECURITY;
CREATE POLICY operations_data_workflows_tenant ON operations.data_workflows USING(tenant_id=current_setting('app.tenant_id',true)) WITH CHECK(tenant_id=current_setting('app.tenant_id',true));
