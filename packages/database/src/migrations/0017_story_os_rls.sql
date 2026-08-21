DO $$
DECLARE rec record;
BEGIN
  FOR rec IN
    SELECT * FROM (VALUES
      ('story','requests'),('story','profile_snapshots'),('story','plans'),('story','candidates'),
      ('story','quality_reviews'),('story','repair_attempts'),('story','published_stories'),
      ('story','story_pages'),('story','story_characters'),('story','story_fingerprints'),
      ('operations','model_executions')
    ) AS x(schema_name,table_name)
  LOOP
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', rec.schema_name, rec.table_name);
    EXECUTE format('ALTER TABLE %I.%I FORCE ROW LEVEL SECURITY', rec.schema_name, rec.table_name);
    EXECUTE format(
      'CREATE POLICY %I ON %I.%I USING (tenant_id = current_setting(''app.tenant_id'', true)) WITH CHECK (tenant_id = current_setting(''app.tenant_id'', true))',
      rec.schema_name||'_'||rec.table_name||'_tenant_policy', rec.schema_name, rec.table_name
    );
  END LOOP;
END $$;
