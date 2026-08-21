# Sprint 4 Change Brief

## From Sprint 3 to Sprint 4

Sprint 3 supplied the governed Hermes runtime. Sprint 4 connects that runtime to the first specialist operating system and publication path.

### New domain intelligence

- Deterministic Story DNA, character roles, page beats, emotional arc, signature moment and causal ending design
- Four age-band plans: 2–3, 4–5, 6–7 and 8–10
- Recent-story fingerprints and similarity rejection
- Structured prompt and response contracts
- Deterministic Golden Stable story generation

### New governance

- Mandatory one-use model capability tokens
- Current consent, family membership and child-profile version rechecks
- Certified route, privacy, cost and emergency checks
- Quarantine before specialist validation
- One repair maximum
- Story specialist approval followed by Hermes publication approval
- Atomic publishing with cancellation and emergency race protection

### New reliability controls

- Request hashes and idempotency conflicts
- Advisory-lock serialization for story and Hermes requests
- Recoverable reservation leases
- Worker processing leases and longer outbox leases
- Idempotent Hermes request/context/plan recovery
- Duplicate-delivery containment
- Text-first publication independent of optional media

### New persistence and APIs

- `story.*` tables and `operations.model_executions`
- Forced tenant RLS for every new table
- Story creation, status, cancellation and child-scoped read endpoints
- New events, model evidence, quality findings, repair records, fingerprints and fallback records


## v1.1 Dictionary and difficult-word amendment

- Added a preloaded, versioned offline dictionary package.
- Added deterministic word normalization, variant lookup and child-safe definitions.
- Added age-aware difficult-word selection with a bounded unique-word budget per page.
- Added exact text offsets so the child reader can highlight every selected occurrence safely.
- Added dictionary pack ID/version and vocabulary annotations to published story pages.
- Kept model-proposed pronunciation words as non-authoritative hints.
- Added honest unsupported-language behaviour and tests preventing English-definition leakage into other languages.
- Added migration `0018_story_dictionary_annotations.sql`.
