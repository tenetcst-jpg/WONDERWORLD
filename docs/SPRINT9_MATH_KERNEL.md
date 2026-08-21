# Sprint 9 — Deterministic Math Kernel

Sprint 9 adds the first Wonder Math Lab foundation to the locked Story Golden Slice repository.

## What was added

- `domains/math-kernel`: exact arithmetic, concept catalog, seeded generators, units, geometry, verification, misconception classification and persistence service.
- Database migrations `0027–0029`: math registry, generator version, problem sets, immutable problem items, append-only answer checks, tenant-binding foreign keys and forced RLS.
- Three governed API routes for creating, reading and checking family mathematics problem sets.
- New policy actions for parent creation and parent/child reading and answer submission.
- Unit, integration, resilience, architecture and tenant-security tests.
- Codex lock `WE-S9-DETERMINISTIC-MATH-KERNEL-v1.0`.

## Deterministic authority path

```text
Canonical concept ID
→ validated age band and difficulty
→ seeded generator
→ exact rational answer specification
→ deterministic visual model and worked solution
→ private persisted problem
→ public projection without answer
→ normalized child answer
→ exact verification and bounded mistake hypothesis
→ append-only evidence
```

## Data boundary

Generated answers and worked solutions are stored in the private problem payload. The child-facing projection contains only the prompt, response type, options, visual models and optional unit hint. Child evidence remains family-private and is not promoted to global learning in Sprint 9.

## Certification boundary

Static TypeScript, architecture, deterministic replay and pure-kernel validation can be performed without network access. PostgreSQL migration execution, forced-RLS attacks and API tests still require the Docker certification environment before a Release Passport can include Sprint 9.
