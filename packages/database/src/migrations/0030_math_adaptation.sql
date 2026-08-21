CREATE TABLE math.adaptation_engine_versions(
  version text PRIMARY KEY,
  graph_version text NOT NULL,
  evidence_version text NOT NULL,
  selector_version text NOT NULL,
  source_manifest_hash text NOT NULL,
  status text NOT NULL,
  certified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT math_adaptation_engine_status CHECK(status IN('candidate','certified','revoked','superseded'))
);

INSERT INTO math.adaptation_engine_versions(
  version,graph_version,evidence_version,selector_version,source_manifest_hash,status)
VALUES(
  'math-adaptation-1.0.0','wonder-math-concepts-1.0','math-evidence-1.0.0',
  'math-selector-1.0.0','60e34681b9b61003e2bd09667c5f7f8ec043770b0d6bac245d32cc96211a3485','candidate');

CREATE TABLE math.adaptation_evidence(
 id text PRIMARY KEY, tenant_id text NOT NULL, child_id text NOT NULL, answer_check_id text NOT NULL,
 concept_id text NOT NULL, problem_id text NOT NULL, problem_signature text NOT NULL, difficulty integer NOT NULL,
 age_band text NOT NULL, evidence jsonb NOT NULL, validity text NOT NULL, evidence_weight numeric(6,3) NOT NULL, request_hash text NOT NULL,
 occurred_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT math_adaptation_evidence_answer_unique UNIQUE(tenant_id,answer_check_id),
 CONSTRAINT math_adaptation_evidence_validity_check CHECK(validity IN('valid','noisy','excluded')),
 CONSTRAINT math_adaptation_evidence_json CHECK(jsonb_typeof(evidence)='object'),
 CONSTRAINT math_adaptation_evidence_child_fk FOREIGN KEY(child_id,tenant_id) REFERENCES family.children(id,tenant_id) ON DELETE CASCADE,
 CONSTRAINT math_adaptation_evidence_check_fk FOREIGN KEY(answer_check_id) REFERENCES math.answer_checks(id) ON DELETE CASCADE,
 CONSTRAINT math_adaptation_evidence_concept_fk FOREIGN KEY(concept_id) REFERENCES math.concept_registry(id)
);
CREATE TABLE math.adaptation_snapshots(
 id text PRIMARY KEY, tenant_id text NOT NULL, child_id text NOT NULL, concept_id text NOT NULL, version integer NOT NULL,
 snapshot jsonb NOT NULL, confidence text NOT NULL, stage text NOT NULL, next_review_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,child_id,concept_id,version),
 CONSTRAINT math_adaptation_snapshot_json CHECK(jsonb_typeof(snapshot)='object'),
 CONSTRAINT math_adaptation_snapshot_confidence CHECK(confidence IN('insufficient','emerging','supported','strong','disputed')),
 CONSTRAINT math_adaptation_snapshot_stage CHECK(stage IN('unseen','introduced','guided','independent','retained','transferred')),
 CONSTRAINT math_adaptation_snapshot_child_fk FOREIGN KEY(child_id,tenant_id) REFERENCES family.children(id,tenant_id) ON DELETE CASCADE,
 CONSTRAINT math_adaptation_snapshot_concept_fk FOREIGN KEY(concept_id) REFERENCES math.concept_registry(id)
);
CREATE TABLE math.misconception_hypotheses(
 id text PRIMARY KEY, tenant_id text NOT NULL, child_id text NOT NULL, concept_id text NOT NULL, code text NOT NULL,
 status text NOT NULL, confidence numeric(5,3) NOT NULL, hypothesis jsonb NOT NULL, expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT math_misconception_status CHECK(status IN('provisional','supported','disputed','superseded')),
 CONSTRAINT math_misconception_confidence CHECK(confidence BETWEEN 0 AND 1),
 CONSTRAINT math_misconception_json CHECK(jsonb_typeof(hypothesis)='object'),
 CONSTRAINT math_misconception_child_fk FOREIGN KEY(child_id,tenant_id) REFERENCES family.children(id,tenant_id) ON DELETE CASCADE,
 CONSTRAINT math_misconception_concept_fk FOREIGN KEY(concept_id) REFERENCES math.concept_registry(id)
);
CREATE TABLE math.adaptation_decisions(
 id text PRIMARY KEY, tenant_id text NOT NULL, child_id text NOT NULL, selected_concept_id text NOT NULL,
 action text NOT NULL, target_difficulty integer NOT NULL, decision jsonb NOT NULL, valid_until timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT math_adaptation_action CHECK(action IN('introduce','repeat_similar','alternate_representation','prerequisite_probe','transfer_check','retention_review','advance','pause','no_action')),
 CONSTRAINT math_adaptation_difficulty CHECK(target_difficulty BETWEEN 1 AND 10),
 CONSTRAINT math_adaptation_decision_json CHECK(jsonb_typeof(decision)='object'),
 CONSTRAINT math_adaptation_decision_child_fk FOREIGN KEY(child_id,tenant_id) REFERENCES family.children(id,tenant_id) ON DELETE CASCADE,
 CONSTRAINT math_adaptation_decision_concept_fk FOREIGN KEY(selected_concept_id) REFERENCES math.concept_registry(id)
);
CREATE TABLE math.adaptation_resets(
 id text PRIMARY KEY, tenant_id text NOT NULL, child_id text NOT NULL, concept_id text NOT NULL, reason text NOT NULL,
 actor_id text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT math_adaptation_reset_reason CHECK(length(reason) BETWEEN 3 AND 500),
 CONSTRAINT math_adaptation_reset_child_fk FOREIGN KEY(child_id,tenant_id) REFERENCES family.children(id,tenant_id) ON DELETE CASCADE,
 CONSTRAINT math_adaptation_reset_concept_fk FOREIGN KEY(concept_id) REFERENCES math.concept_registry(id)
);
CREATE INDEX math_adaptation_evidence_child_concept_idx ON math.adaptation_evidence(tenant_id,child_id,concept_id,occurred_at DESC);
CREATE INDEX math_adaptation_snapshot_latest_idx ON math.adaptation_snapshots(tenant_id,child_id,concept_id,version DESC);
CREATE INDEX math_misconception_latest_idx ON math.misconception_hypotheses(tenant_id,child_id,concept_id,code,created_at DESC);
CREATE INDEX math_adaptation_decision_child_idx ON math.adaptation_decisions(tenant_id,child_id,created_at DESC);
