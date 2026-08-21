DO $$
DECLARE target record;
BEGIN
  FOR target IN SELECT * FROM (VALUES
    ('experience','daily_journeys'),('experience','mission_events'),('experience','story_worlds'),
    ('experience','worksheet_packs'),('experience','worksheet_captures'),
    ('school','connections'),('school','assignments'),('school','submissions'),
    ('cios','activity_decisions'),('cios','interaction_events')
  ) AS tables(schema_name,table_name)
  LOOP
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY',target.schema_name,target.table_name);
    EXECUTE format('ALTER TABLE %I.%I FORCE ROW LEVEL SECURITY',target.schema_name,target.table_name);
    EXECUTE format('CREATE POLICY %I ON %I.%I USING(tenant_id=NULLIF(current_setting(''app.tenant_id'',true),'''')) WITH CHECK(tenant_id=NULLIF(current_setting(''app.tenant_id'',true),''''))',target.table_name||'_tenant',target.schema_name,target.table_name);
  END LOOP;
END $$;
