CREATE SCHEMA IF NOT EXISTS math;

CREATE TABLE math.concept_registry(
  id text PRIMARY KEY,
  domain text NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  age_bands jsonb NOT NULL,
  prerequisite_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  generator_id text NOT NULL,
  evidence_boundary text NOT NULL,
  curriculum_tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  catalog_version text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT math_concept_registry_status_check CHECK(status IN('active','deprecated','superseded')),
  CONSTRAINT math_concept_registry_age_bands_array CHECK(jsonb_typeof(age_bands)='array'),
  CONSTRAINT math_concept_registry_prerequisites_array CHECK(jsonb_typeof(prerequisite_ids)='array'),
  CONSTRAINT math_concept_registry_tags_array CHECK(jsonb_typeof(curriculum_tags)='array')
);

CREATE TABLE math.generator_versions(
  version text PRIMARY KEY,
  catalog_version text NOT NULL,
  deterministic boolean NOT NULL DEFAULT true,
  source_manifest_hash text NOT NULL,
  status text NOT NULL DEFAULT 'candidate',
  certified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT math_generator_version_status_check CHECK(status IN('candidate','certified','revoked','superseded'))
);

CREATE TABLE math.problem_sets(
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  child_id text NOT NULL,
  actor_id text NOT NULL,
  age_band text NOT NULL,
  concept_ids jsonb NOT NULL,
  difficulty integer NOT NULL,
  seed_hash text NOT NULL,
  generator_version text NOT NULL,
  content_hash text NOT NULL,
  problem_count integer NOT NULL,
  status text NOT NULL,
  request_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT math_problem_sets_age_band_check CHECK(age_band IN('2-3','4-5','6-7','8-10')),
  CONSTRAINT math_problem_sets_difficulty_check CHECK(difficulty BETWEEN 1 AND 10),
  CONSTRAINT math_problem_sets_count_check CHECK(problem_count BETWEEN 1 AND 50),
  CONSTRAINT math_problem_sets_status_check CHECK(status IN('ready','archived','deleted')),
  CONSTRAINT math_problem_sets_concepts_array CHECK(jsonb_typeof(concept_ids)='array'),
  CONSTRAINT math_problem_sets_generator_fk FOREIGN KEY(generator_version) REFERENCES math.generator_versions(version)
);

CREATE TABLE math.problem_items(
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  problem_set_id text NOT NULL,
  child_id text NOT NULL,
  sequence_number integer NOT NULL,
  concept_id text NOT NULL,
  difficulty integer NOT NULL,
  generator_id text NOT NULL,
  generator_version text NOT NULL,
  signature text NOT NULL,
  problem jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT math_problem_items_sequence_check CHECK(sequence_number BETWEEN 1 AND 50),
  CONSTRAINT math_problem_items_difficulty_check CHECK(difficulty BETWEEN 1 AND 10),
  CONSTRAINT math_problem_items_problem_object CHECK(jsonb_typeof(problem)='object'),
  CONSTRAINT math_problem_items_concept_fk FOREIGN KEY(concept_id) REFERENCES math.concept_registry(id),
  CONSTRAINT math_problem_items_generator_fk FOREIGN KEY(generator_version) REFERENCES math.generator_versions(version),
  CONSTRAINT math_problem_items_set_fk FOREIGN KEY(problem_set_id) REFERENCES math.problem_sets(id) ON DELETE CASCADE,
  UNIQUE(problem_set_id,sequence_number),
  UNIQUE(problem_set_id,signature)
);

CREATE TABLE math.answer_checks(
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  problem_set_id text NOT NULL,
  problem_id text NOT NULL,
  child_id text NOT NULL,
  actor_id text NOT NULL,
  submitted_answer jsonb NOT NULL,
  normalized_answer jsonb,
  is_correct boolean NOT NULL,
  feedback_code text NOT NULL,
  mistake jsonb,
  result jsonb NOT NULL,
  verifier_version text NOT NULL,
  request_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT math_answer_checks_feedback_check CHECK(feedback_code IN('correct','try_again','invalid_format','wrong_unit','unsupported_answer_type')),
  CONSTRAINT math_answer_checks_submitted_object CHECK(jsonb_typeof(submitted_answer)='object'),
  CONSTRAINT math_answer_checks_result_object CHECK(jsonb_typeof(result)='object'),
  CONSTRAINT math_answer_checks_set_fk FOREIGN KEY(problem_set_id) REFERENCES math.problem_sets(id) ON DELETE CASCADE,
  CONSTRAINT math_answer_checks_problem_fk FOREIGN KEY(problem_id) REFERENCES math.problem_items(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX family_children_id_tenant_unique ON family.children(id,tenant_id);
CREATE UNIQUE INDEX math_problem_sets_id_tenant_unique ON math.problem_sets(id,tenant_id);
CREATE UNIQUE INDEX math_problem_items_id_tenant_unique ON math.problem_items(id,tenant_id);

ALTER TABLE math.problem_sets
  ADD CONSTRAINT math_problem_sets_child_tenant_fk
  FOREIGN KEY(child_id,tenant_id) REFERENCES family.children(id,tenant_id) ON DELETE CASCADE;
ALTER TABLE math.problem_items
  ADD CONSTRAINT math_problem_items_child_tenant_fk
  FOREIGN KEY(child_id,tenant_id) REFERENCES family.children(id,tenant_id) ON DELETE CASCADE,
  ADD CONSTRAINT math_problem_items_set_tenant_fk
  FOREIGN KEY(problem_set_id,tenant_id) REFERENCES math.problem_sets(id,tenant_id) ON DELETE CASCADE;
ALTER TABLE math.answer_checks
  ADD CONSTRAINT math_answer_checks_child_tenant_fk
  FOREIGN KEY(child_id,tenant_id) REFERENCES family.children(id,tenant_id) ON DELETE CASCADE,
  ADD CONSTRAINT math_answer_checks_set_tenant_fk
  FOREIGN KEY(problem_set_id,tenant_id) REFERENCES math.problem_sets(id,tenant_id) ON DELETE CASCADE,
  ADD CONSTRAINT math_answer_checks_problem_tenant_fk
  FOREIGN KEY(problem_id,tenant_id) REFERENCES math.problem_items(id,tenant_id) ON DELETE CASCADE;

CREATE INDEX math_problem_sets_child_created_idx ON math.problem_sets(tenant_id,child_id,created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX math_problem_items_set_sequence_idx ON math.problem_items(tenant_id,problem_set_id,sequence_number);
CREATE INDEX math_answer_checks_problem_created_idx ON math.answer_checks(tenant_id,problem_id,created_at DESC);
CREATE INDEX math_answer_checks_child_created_idx ON math.answer_checks(tenant_id,child_id,created_at DESC);

INSERT INTO math.generator_versions(version,catalog_version,deterministic,source_manifest_hash,status)
VALUES('math-kernel-1.0.0','wonder-math-concepts-1.0',true,'d2a3be1e59e3cbb93f5e693503c4c332f51005ef2daf66ddae7f4a365da7959a','candidate');

INSERT INTO math.concept_registry(id,domain,title,description,age_bands,prerequisite_ids,generator_id,evidence_boundary,curriculum_tags,catalog_version)
VALUES
('WE-MATH-COUNT-TO-10','counting','Count to 10','Count a visible collection of up to ten objects.','["2-3","4-5","6-7","8-10"]','[]','count-objects','This concept describes curriculum content, not a permanent trait of a child.','["counting","cardinality"]','wonder-math-concepts-1.0'),
('WE-MATH-COUNT-TO-20','counting','Count to 20','Count a visible collection of up to twenty objects.','["4-5","6-7","8-10"]','["WE-MATH-COUNT-TO-10"]','count-objects','This concept describes curriculum content, not a permanent trait of a child.','["counting","cardinality"]','wonder-math-concepts-1.0'),
('WE-MATH-COMPARE-QUANTITIES','number-sense','Compare quantities','Decide which quantity is greater, smaller, or equal.','["2-3","4-5","6-7","8-10"]','["WE-MATH-COUNT-TO-10"]','compare-quantities','This concept describes curriculum content, not a permanent trait of a child.','["comparison","greater-than","less-than"]','wonder-math-concepts-1.0'),
('WE-MATH-NUMBER-BEFORE-AFTER','number-sense','Before and after','Identify the whole number immediately before or after another number.','["4-5","6-7","8-10"]','["WE-MATH-COUNT-TO-20"]','before-after','This concept describes curriculum content, not a permanent trait of a child.','["number-sequence"]','wonder-math-concepts-1.0'),
('WE-MATH-ADD-WITHIN-10','addition','Add within 10','Combine two quantities with a total no greater than ten.','["4-5","6-7","8-10"]','["WE-MATH-COUNT-TO-10"]','addition','This concept describes curriculum content, not a permanent trait of a child.','["addition","part-whole"]','wonder-math-concepts-1.0'),
('WE-MATH-ADD-WITHIN-20','addition','Add within 20','Add whole numbers with a total no greater than twenty.','["6-7","8-10"]','["WE-MATH-ADD-WITHIN-10"]','addition','This concept describes curriculum content, not a permanent trait of a child.','["addition","regrouping-foundation"]','wonder-math-concepts-1.0'),
('WE-MATH-SUBTRACT-WITHIN-10','subtraction','Subtract within 10','Find how many remain after removing part of a quantity.','["4-5","6-7","8-10"]','["WE-MATH-COUNT-TO-10"]','subtraction','This concept describes curriculum content, not a permanent trait of a child.','["subtraction","part-whole"]','wonder-math-concepts-1.0'),
('WE-MATH-SUBTRACT-WITHIN-20','subtraction','Subtract within 20','Subtract whole numbers without producing a negative result.','["6-7","8-10"]','["WE-MATH-SUBTRACT-WITHIN-10"]','subtraction','This concept describes curriculum content, not a permanent trait of a child.','["subtraction","regrouping-foundation"]','wonder-math-concepts-1.0'),
('WE-MATH-PLACE-VALUE-TENS-ONES','place-value','Tens and ones','Interpret two-digit numbers as tens and ones.','["6-7","8-10"]','["WE-MATH-COUNT-TO-20"]','place-value','This concept describes curriculum content, not a permanent trait of a child.','["base-ten","place-value"]','wonder-math-concepts-1.0'),
('WE-MATH-PLACE-VALUE-HUNDREDS','place-value','Hundreds, tens, and ones','Interpret three-digit numbers by place.','["8-10"]','["WE-MATH-PLACE-VALUE-TENS-ONES"]','place-value','This concept describes curriculum content, not a permanent trait of a child.','["base-ten","place-value"]','wonder-math-concepts-1.0'),
('WE-MATH-MULTIPLY-EQUAL-GROUPS','multiplication','Equal groups','Represent multiplication as equal groups.','["6-7","8-10"]','["WE-MATH-ADD-WITHIN-20"]','multiplication','This concept describes curriculum content, not a permanent trait of a child.','["equal-groups","repeated-addition"]','wonder-math-concepts-1.0'),
('WE-MATH-MULTIPLICATION-FACTS','multiplication','Multiplication facts','Use multiplication facts with age-appropriate factors.','["8-10"]','["WE-MATH-MULTIPLY-EQUAL-GROUPS"]','multiplication','This concept describes curriculum content, not a permanent trait of a child.','["multiplication","fact-family"]','wonder-math-concepts-1.0'),
('WE-MATH-DIVIDE-EQUAL-SHARES','division','Equal shares','Share a quantity equally with no remainder.','["6-7","8-10"]','["WE-MATH-MULTIPLY-EQUAL-GROUPS"]','division','This concept describes curriculum content, not a permanent trait of a child.','["equal-sharing","fact-family"]','wonder-math-concepts-1.0'),
('WE-MATH-FRACTION-IDENTIFY','fractions','Identify a fraction','Name the fraction represented by equal parts.','["6-7","8-10"]','["WE-MATH-DIVIDE-EQUAL-SHARES"]','fraction-identify','This concept describes curriculum content, not a permanent trait of a child.','["fractions","part-whole"]','wonder-math-concepts-1.0'),
('WE-MATH-FRACTION-COMPARE-COMMON-DENOMINATOR','fractions','Compare fractions','Compare fractions that have the same denominator.','["8-10"]','["WE-MATH-FRACTION-IDENTIFY"]','fraction-compare','This concept describes curriculum content, not a permanent trait of a child.','["fractions","comparison"]','wonder-math-concepts-1.0'),
('WE-MATH-FRACTION-EQUIVALENT','fractions','Equivalent fractions','Recognize two fractions with the same value.','["8-10"]','["WE-MATH-FRACTION-IDENTIFY"]','fraction-equivalent','This concept describes curriculum content, not a permanent trait of a child.','["fractions","equivalence"]','wonder-math-concepts-1.0'),
('WE-MATH-MEASURE-LENGTH-COMPARE','measurement','Compare lengths','Compare lengths expressed in compatible metric units.','["6-7","8-10"]','["WE-MATH-COMPARE-QUANTITIES"]','measurement-compare','This concept describes curriculum content, not a permanent trait of a child.','["measurement","length"]','wonder-math-concepts-1.0'),
('WE-MATH-METRIC-LENGTH-CONVERT','measurement','Convert metric length','Convert whole-number lengths between millimetres, centimetres, and metres.','["8-10"]','["WE-MATH-MEASURE-LENGTH-COMPARE"]','measurement-convert','This concept describes curriculum content, not a permanent trait of a child.','["measurement","unit-conversion"]','wonder-math-concepts-1.0'),
('WE-MATH-TIME-HOUR-HALF-QUARTER','time','Read a clock','Read time to the hour, half hour, and quarter hour.','["6-7","8-10"]','["WE-MATH-NUMBER-BEFORE-AFTER"]','clock-read','This concept describes curriculum content, not a permanent trait of a child.','["time","analogue-clock"]','wonder-math-concepts-1.0'),
('WE-MATH-MONEY-COIN-TOTALS','money','Count coin values','Add generic coin values and express the total in cents.','["6-7","8-10"]','["WE-MATH-ADD-WITHIN-20"]','money-total','This concept describes curriculum content, not a permanent trait of a child.','["money","addition"]','wonder-math-concepts-1.0'),
('WE-MATH-GEOMETRY-SHAPE-ATTRIBUTES','geometry','Shape attributes','Identify a two-dimensional shape from its attributes.','["2-3","4-5","6-7","8-10"]','[]','shape-attributes','This concept describes curriculum content, not a permanent trait of a child.','["geometry","shape-properties"]','wonder-math-concepts-1.0'),
('WE-MATH-GEOMETRY-RECTANGLE-PERIMETER','geometry','Rectangle perimeter','Find the distance around a rectangle.','["8-10"]','["WE-MATH-ADD-WITHIN-20","WE-MATH-GEOMETRY-SHAPE-ATTRIBUTES"]','rectangle-perimeter','This concept describes curriculum content, not a permanent trait of a child.','["geometry","perimeter"]','wonder-math-concepts-1.0'),
('WE-MATH-GEOMETRY-RECTANGLE-AREA','geometry','Rectangle area','Find the number of square units covering a rectangle.','["8-10"]','["WE-MATH-MULTIPLY-EQUAL-GROUPS","WE-MATH-GEOMETRY-SHAPE-ATTRIBUTES"]','rectangle-area','This concept describes curriculum content, not a permanent trait of a child.','["geometry","area"]','wonder-math-concepts-1.0'),
('WE-MATH-PATTERN-NEXT-NUMBER','patterns','Continue a number pattern','Apply a visible arithmetic rule to find the next term.','["6-7","8-10"]','["WE-MATH-ADD-WITHIN-10"]','number-pattern','This concept describes curriculum content, not a permanent trait of a child.','["patterns","algebraic-thinking"]','wonder-math-concepts-1.0'),
('WE-MATH-DATA-READ-BAR-CHART','data','Read a bar chart','Read a value shown in a simple bar chart.','["6-7","8-10"]','["WE-MATH-COUNT-TO-20"]','bar-chart','This concept describes curriculum content, not a permanent trait of a child.','["data","representation"]','wonder-math-concepts-1.0');
