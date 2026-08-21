# WE-S6 — Story Media and Character Continuity v1.0

**Status:** IMPLEMENTATION LOCKED  
**Parent architecture:** Story OS v1.1, Media Gateway, Adaptive Resilience Amendment A-01

## Locked scope

- Optional cover, page-scene and narration jobs separated from text publication.
- Character Visual Genome and deterministic continuity prompts.
- Provider-independent image and narration ports.
- Deterministic Golden Stable SVG illustration provider and browser-speech narration manifest.
- Quarantine, checksum, content-type validation, versioned assets and private storage paths.
- Independent media status and partial-failure states.
- Outbox-routed `story-media` worker stream with idempotent processing, bounded attempts, leases, cancellation and cost ceilings.

## Non-negotiable boundaries

- A media failure cannot unpublish or hide a valid story.
- Browser and Story OS cannot call external media providers directly.
- Character identity traits remain stable across a story.
- External media processing requires current consent, policy, capability, budget and emergency-state approval.
- Private family media cannot be deduplicated into public cross-tenant access.

## Golden Stable behaviour

Local deterministic SVG covers and browser speech remain available without external providers.
