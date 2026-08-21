-- Sprint 12 repairs typing and static-analysis defects without changing the
-- deterministic mathematics contracts or their public version identifiers.
-- These engines are still candidates, so record their exact repaired source
-- fingerprints through a forward-only migration before any certification.

UPDATE math.generator_versions
SET source_manifest_hash = '774991f4dc229306bde9f51857d1474888c8e5c300818c396a0c6801427f2274'
WHERE version = 'math-kernel-1.0.0' AND status = 'candidate';

UPDATE math.adaptation_engine_versions
SET source_manifest_hash = 'a705009e6ef6c48c1700a25a150ca2fb908697dbd4c716551d88fd31770f3462'
WHERE version = 'math-adaptation-1.0.0' AND status = 'candidate';

UPDATE math.teaching_engine_versions
SET source_manifest_hash = 'c58bc45c7e6a31ed16bb2398d03d893b70042714d4ccc536bf5d5e00d9162be3'
WHERE version = 'math-teaching-1.0.0' AND status = 'candidate';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM math.generator_versions
    WHERE version = 'math-kernel-1.0.0'
      AND source_manifest_hash = '774991f4dc229306bde9f51857d1474888c8e5c300818c396a0c6801427f2274'
  ) THEN RAISE EXCEPTION 'Sprint 12 Math Kernel fingerprint amendment failed'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM math.adaptation_engine_versions
    WHERE version = 'math-adaptation-1.0.0'
      AND source_manifest_hash = 'a705009e6ef6c48c1700a25a150ca2fb908697dbd4c716551d88fd31770f3462'
  ) THEN RAISE EXCEPTION 'Sprint 12 Adaptive Math fingerprint amendment failed'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM math.teaching_engine_versions
    WHERE version = 'math-teaching-1.0.0'
      AND source_manifest_hash = 'c58bc45c7e6a31ed16bb2398d03d893b70042714d4ccc536bf5d5e00d9162be3'
  ) THEN RAISE EXCEPTION 'Sprint 12 Visual Math fingerprint amendment failed'; END IF;
END $$;
