# WE-S5 — Child Story Experience v1.0

**Status:** IMPLEMENTATION LOCKED  
**Parent architecture:** GVSIS v1.0, Story OS v1.1, Adaptive Resilience Amendment A-01

## Locked scope

- Accessible page and continuous story reader.
- Minimal reading-session evidence rather than exhaustive interaction tracking.
- Offline story manifest, versioned service-worker cache, true offline reopening and device-scoped reading-position recovery.
- English core preloaded dictionary, difficult-word annotations, exact offsets, pronunciation, meaning, examples and known-word marking.
- Parent/child reading settings including font scaling, reduced motion, contrast and highlight density.
- Child and parent feedback with equal acknowledgement of positive and negative responses.
- Feedback normalization before any personalization candidate is created.
- Narrative Silence Mode and child-safe recovery messaging.

## Non-negotiable boundaries

- Ordinary word lookup cannot require a paid LLM call.
- Highlighting cannot rely on colour alone and cannot overwhelm a page.
- One reaction cannot become a permanent child identity or global learning rule.
- Offline data remains tenant- and child-scoped. Cached manifests and authorized same-origin media must not cross profiles or tenants.
- Failed reading-event uploads may queue locally for bounded replay after reconnection; they cannot invent a server reading session.
- Unsupported languages fail honestly.

## Golden Stable behaviour

Saved stories, local dictionary cards, cached authorized media, the last device reading position and the complete Tier C reader remain available when external AI or the network is unavailable.

## Change control

Any alteration to evidence collection, vocabulary authority, child feedback weighting or offline privacy requires impact analysis, tests and a new lock version.
