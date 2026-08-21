CREATE OR REPLACE FUNCTION math.prevent_problem_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Published deterministic math problems are immutable; create a new problem set.';
END;
$$;

CREATE TRIGGER math_problem_items_immutable
BEFORE UPDATE ON math.problem_items
FOR EACH ROW EXECUTE FUNCTION math.prevent_problem_mutation();

CREATE OR REPLACE FUNCTION math.prevent_answer_check_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Math answer checks are append-only evidence.';
END;
$$;

CREATE TRIGGER math_answer_checks_immutable
BEFORE UPDATE ON math.answer_checks
FOR EACH ROW EXECUTE FUNCTION math.prevent_answer_check_mutation();

CREATE OR REPLACE FUNCTION math.validate_problem_payload()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.problem->>'problemId' IS DISTINCT FROM NEW.id THEN
    RAISE EXCEPTION 'Math problem payload ID does not match row ID.';
  END IF;
  IF NEW.problem->>'conceptId' IS DISTINCT FROM NEW.concept_id THEN
    RAISE EXCEPTION 'Math problem payload concept does not match row concept.';
  END IF;
  IF NEW.problem->'answerSpec' IS NULL OR NEW.problem->'workedSolution' IS NULL THEN
    RAISE EXCEPTION 'Math problem payload lacks answer or worked solution.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER math_problem_payload_validation
BEFORE INSERT ON math.problem_items
FOR EACH ROW EXECUTE FUNCTION math.validate_problem_payload();
