CREATE OR REPLACE FUNCTION family.prevent_learning_plan_revision_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Learning plan revisions are append-only.';
END;
$$;

CREATE TRIGGER learning_plan_revisions_immutable
BEFORE UPDATE OR DELETE ON family.learning_plan_revisions
FOR EACH ROW EXECUTE FUNCTION family.prevent_learning_plan_revision_mutation();

CREATE OR REPLACE FUNCTION family.validate_learning_plan_projection()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.compiled_plan->>'contentHash' IS DISTINCT FROM NEW.content_hash THEN
    RAISE EXCEPTION 'Learning plan content hash projection mismatch.';
  END IF;
  IF NEW.compiled_plan->>'ageBand' IS NULL THEN
    RAISE EXCEPTION 'Learning plan age band is required.';
  END IF;
  IF NEW.status='active' AND (NEW.parent_approved_at IS NULL OR NEW.approved_by_actor_id IS NULL) THEN
    RAISE EXCEPTION 'An active learning plan requires explicit parent approval evidence.';
  END IF;
  IF TG_OP='UPDATE' AND OLD.status IN('active','superseded') AND (
    NEW.version IS DISTINCT FROM OLD.version OR
    NEW.specification IS DISTINCT FROM OLD.specification OR
    NEW.compiled_plan IS DISTINCT FROM OLD.compiled_plan OR
    NEW.content_hash IS DISTINCT FROM OLD.content_hash
  ) THEN
    RAISE EXCEPTION 'Approved learning plan content is immutable; create a new draft.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER learning_plan_projection_guard
BEFORE INSERT OR UPDATE ON family.learning_plans
FOR EACH ROW EXECUTE FUNCTION family.validate_learning_plan_projection();
