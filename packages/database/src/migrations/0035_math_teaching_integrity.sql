CREATE OR REPLACE FUNCTION math.prevent_teaching_event_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Math teaching events are append-only.';
END;
$$;

CREATE TRIGGER math_teaching_events_immutable
BEFORE UPDATE OR DELETE ON math.teaching_events
FOR EACH ROW EXECUTE FUNCTION math.prevent_teaching_event_mutation();

CREATE OR REPLACE FUNCTION math.validate_teaching_lesson_projection()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.lesson->>'lessonId' IS DISTINCT FROM NEW.id THEN
    RAISE EXCEPTION 'Teaching lesson JSON identity mismatch.';
  END IF;
  IF NEW.lesson->>'childId' IS DISTINCT FROM NEW.child_id THEN
    RAISE EXCEPTION 'Teaching lesson child identity mismatch.';
  END IF;
  IF NEW.lesson->>'contentHash' IS DISTINCT FROM NEW.content_hash THEN
    RAISE EXCEPTION 'Teaching lesson content hash mismatch.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER math_teaching_lesson_projection_guard
BEFORE INSERT OR UPDATE ON math.teaching_lessons
FOR EACH ROW EXECUTE FUNCTION math.validate_teaching_lesson_projection();

COMMENT ON TABLE math.teaching_lessons IS
  'Private deterministic visual lesson plans. Rendering instructions are bounded data, never executable model code.';
COMMENT ON TABLE math.teaching_events IS
  'Purpose-limited interaction evidence. No speed ranking, diagnosis, or engagement manipulation.';
