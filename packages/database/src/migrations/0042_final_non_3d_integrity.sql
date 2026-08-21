CREATE OR REPLACE FUNCTION platform.prevent_final_evidence_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Certified activity evidence is append-only.'; END $$;

CREATE TRIGGER mission_events_immutable BEFORE UPDATE OR DELETE ON experience.mission_events
FOR EACH ROW EXECUTE FUNCTION platform.prevent_final_evidence_mutation();
CREATE TRIGGER school_submissions_immutable BEFORE UPDATE OR DELETE ON school.submissions
FOR EACH ROW EXECUTE FUNCTION platform.prevent_final_evidence_mutation();
CREATE TRIGGER cios_decisions_immutable BEFORE UPDATE OR DELETE ON cios.activity_decisions
FOR EACH ROW EXECUTE FUNCTION platform.prevent_final_evidence_mutation();
CREATE TRIGGER cios_events_immutable BEFORE UPDATE OR DELETE ON cios.interaction_events
FOR EACH ROW EXECUTE FUNCTION platform.prevent_final_evidence_mutation();

CREATE OR REPLACE FUNCTION school.require_parent_approved_connection()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status='active' AND (NEW.parent_approved_at IS NULL OR NEW.approved_by_actor_id IS NULL) THEN
    RAISE EXCEPTION 'An active School Bridge connection requires explicit parent approval.';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER school_connection_approval_guard BEFORE INSERT OR UPDATE ON school.connections
FOR EACH ROW EXECUTE FUNCTION school.require_parent_approved_connection();

CREATE OR REPLACE FUNCTION experience.require_confirmed_capture_evidence()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status='confirmed' AND (NEW.parent_transcription IS NULL OR NEW.confirmed_by_actor_id IS NULL OR NEW.confirmed_at IS NULL) THEN
    RAISE EXCEPTION 'Worksheet interpretation requires adult-confirmed transcription.';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER worksheet_capture_confirmation_guard BEFORE INSERT OR UPDATE ON experience.worksheet_captures
FOR EACH ROW EXECUTE FUNCTION experience.require_confirmed_capture_evidence();
