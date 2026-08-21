# WE-S4-STORY-TEXT-v1.0 — Implementation Lock

**Status:** LOCKED — implementation architecture complete, environment certification pending.

## Locked scope

Sprint 4 establishes the first governed Story OS text pipeline on top of Hermes and the Secure Family Foundation.

The lock requires:

- deterministic Story DNA and bounded narrative plans before any model call;
- immutable, minimal child-profile snapshots;
- recoverable and idempotent story/Hermes request creation;
- certified provider-independent model routing;
- mandatory task-bound, one-use model capabilities;
- live consent, role, profile-version, budget, cancellation and emergency checks;
- structured output quarantine;
- Story Quality Constitution hard gates;
- at most one targeted repair;
- Story OS approval and Hermes Publication Gate approval;
- atomic text publication separated from optional media;
- deterministic Golden Stable fallback;
- tenant RLS, audits, costs, events, fingerprints and recovery evidence;
- processing and outbox leases that contain duplicate delivery;
- no direct browser/provider or Story OS/provider coupling.

## Immutable rules

1. Generated does not mean published.
2. A model cannot publish, grant itself authority or bypass specialist validation.
3. A story request cannot silently exceed its cost budget.
4. Revoked consent or authority must stop future external use and publication.
5. One failed model route cannot make WonderNest unusable.
6. Optional media failure cannot destroy approved story text.
7. A repeated request cannot create a second charge or publication.
8. A changed request body cannot reuse an old idempotency key.
9. Emergency controls and Golden Stable remain independent of external AI.
10. Full PostgreSQL/RLS and live emergency certification is required before private alpha.

## Adaptive resilience

```text
Prevent → Detect → Contain → Fallback → Recover → Explain
→ Learn Safely → Adapt Safely → Prevent Better
```

No locked constitutional, privacy, authority or publication boundary may be weakened through autonomous adaptation.
