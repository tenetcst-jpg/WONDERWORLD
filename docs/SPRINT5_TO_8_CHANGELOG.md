# Sprint 5–8 Change Log

## Sprint 5 — Child Story Experience

Added secure family onboarding, an accessible story reader, honest progress stages, cancellation, versioned offline manifests, true offline story reopening, device-scoped reading-position recovery, bounded reconnectable reading events, same-origin media caching, difficult-word highlighting, dictionary cards, pronunciation, known-word marking, reading sessions and normalized child/parent feedback.

## Sprint 6 — Media and Character Continuity

Added Character Visual Genomes, deterministic continuity prompts, optional cover/page-scene/narration jobs, private object storage, quarantine checks, cost ceilings, partial-failure states, a dedicated media worker and Golden Stable local media providers.

## Sprint 7 — Founder Operations and Data Control

Added redacted execution traces, provider/model evidence, accepted-result cost accounting, private family exports, governed child deletion, backup/restore tooling, Founder emergency commands and a basic Founder console.

## Sprint 8 — Certification and Candidate Release

Added a C4 certification registry and candidate runner, explicit live blockers, private-alpha scenarios, Docker services for media and Founder operations, CI candidate/release modes, resilience/security/integration suites, lockfile workspace completeness and Codex lock records.

## Important corrections included

- Media scheduling now uses the dedicated `media.create` policy action.
- Export artifacts have an authorized download API and private no-store response.
- Outbox events route story generation, media work and platform events to separate streams.
- Media jobs distinguish maximum approved cost from actual cost.
- Certification candidate mode reports blockers without pretending failure of the implementation build; release mode fails closed.
