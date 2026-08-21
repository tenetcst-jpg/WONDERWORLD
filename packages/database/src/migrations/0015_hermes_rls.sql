DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['requests','executions','context_envelopes','context_items','plans','tasks','task_dependencies','routing_decisions','publication_reviews','fallback_activations','decision_records']
  LOOP
    EXECUTE format('ALTER TABLE hermes.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE hermes.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON hermes.%I USING (tenant_id = current_setting(''app.tenant_id'', true)) WITH CHECK (tenant_id = current_setting(''app.tenant_id'', true))', 'hermes_'||t||'_tenant_policy', t);
  END LOOP;
END $$;
