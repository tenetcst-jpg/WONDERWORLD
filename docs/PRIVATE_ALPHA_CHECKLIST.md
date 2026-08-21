# Wonder Engine Golden Vertical Slice — Private Alpha Gate

A private alpha may begin only after every mandatory item is supported by reproducible evidence.

## Build and supply chain
- Frozen lockfile install succeeds from a clean checkout.
- Lint, strict type-check, unit, integration, security and architecture suites pass.
- Containers run as non-root and vulnerability scans have no unresolved critical findings.
- Software bill of materials and signed build metadata are preserved.

## Security and privacy
- Every migration applies to a clean database and from the prior certified version.
- Forced PostgreSQL RLS blocks cross-family reads and writes for every protected table.
- Child sessions cannot access consent, export, deletion, parent or Founder operations.
- Consent revocation cancels queued work and blocks publication or external egress.
- Secrets, tokens, raw private prompts and unsafe rejected content do not enter ordinary logs.

## Story and reading quality
- All four age bands pass Story Quality Constitution benchmarks.
- One targeted repair is the maximum.
- Dictionary annotations retain exact offsets and work without a network connection.
- The reader passes keyboard, screen-reader, large-text, reduced-motion and high-contrast checks.
- Negative feedback receives equal acknowledgement and does not create permanent identity labels.

## Media
- Cover, page image and narration failures never unpublish valid text.
- Character continuity profiles remain stable across every scene.
- Every media asset passes type, size, checksum, executable-content and tenant checks.
- Golden Stable SVG and browser narration remain available without external providers.

## Founder and family control
- Founder trace explains routes, costs, quality gates, fallback and media without exposing unnecessary private content.
- Accepted-result cost includes failed and repair calls.
- Export produces a tenant-scoped integrity-checked artifact.
- Child deletion revokes sessions and capabilities, cancels work, removes active evidence and deletes media objects.

## Resilience and emergency
- Duplicate events and worker crashes do not publish or charge twice.
- Redis, PostgreSQL and provider failures activate bounded recovery.
- Fresh-environment restoration preserves RLS, consent, audit and Golden Stable mappings.
- The out-of-band emergency plane pauses external AI when Hermes and the normal dashboard are unavailable.
- Restoration requires authorized human action.

## Final gate
Run the certification runner with runtime evidence enabled only inside the approved Docker/CI and browser certification environments. Issue and sign the Release Passport only when it reports zero hard-gate blockers.
