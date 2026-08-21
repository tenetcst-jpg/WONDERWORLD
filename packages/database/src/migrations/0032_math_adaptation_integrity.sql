CREATE OR REPLACE FUNCTION math.prevent_adaptation_evidence_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Math adaptation evidence is append-only; use a reset event or correction record.'; END; $$;
CREATE TRIGGER math_adaptation_evidence_immutable BEFORE UPDATE OR DELETE ON math.adaptation_evidence FOR EACH ROW EXECUTE FUNCTION math.prevent_adaptation_evidence_mutation();
CREATE OR REPLACE FUNCTION math.prevent_adaptation_snapshot_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Math adaptation snapshots are immutable; append a new version.'; END; $$;
CREATE TRIGGER math_adaptation_snapshots_immutable BEFORE UPDATE OR DELETE ON math.adaptation_snapshots FOR EACH ROW EXECUTE FUNCTION math.prevent_adaptation_snapshot_mutation();
COMMENT ON TABLE math.adaptation_evidence IS 'Private, purpose-limited, revisable learning evidence. It is not an IQ score, diagnosis, or permanent child label.';
