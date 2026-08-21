# Wonder World 0.18.0 — Complete Non-3D Product Candidate

Wonder World is a private, parent-guided learning world that joins governed story creation, an accessible child reader, deterministic adaptive mathematics and Professor Cog's visual Math Lab.

This repository is a **private-alpha implementation candidate**, not a production Release Passport. Live PostgreSQL, provider, browser/device, chaos, restoration, emergency and accessibility evidence must still pass in the certified release environment.

## Implemented foundation

| Sprint | Locked implementation |
|---|---|
| 1–8 | Secure family foundation, Hermes, Story OS, child reader, media continuity, Founder controls and candidate certification |
| 9 | Exact rational arithmetic, 25 canonical concepts, seeded generation, deterministic verification and worked solutions |
| 10 | Evidence-based adaptive practice, bounded misconception hypotheses, spaced review and private/resettable learning profiles |
| 11 | Deterministic visual lesson compiler, accessible Math Lab, gated hints and Professor Cog teaching state machine |
| 11.1 | Professor Genome, gesture and tool choreography, Obsidian HoloSlate, full-screen teaching and companion mode |
| 12 | Repository repair, Wonder World public identity, unified family shell, friendly profile continuity, local story library and expanded validation |
| 13 | Parent-guided four-week learning plans, explicit approval and revision history, plus direct Story Studio and Math Lab activity paths |
| 14 | Pressure-free daily journeys, real-world missions and child-respected pause/skip/decline controls |
| 15 | Persistent Story Worlds, reusable characters and deterministic continuity anchors |
| 16 | Untimed Math Games, answer-redacted printable worksheets and private parent-confirmed worksheet capture |
| 17 | Parent Insights, story search, account/data controls and responsive accessibility states |
| 18 | Parent-approved School Bridge and explainable non-3D CIOS activity orchestration |

Wonder Engine remains the internal governed platform. Wonder World is the public family product.

## Experience path

```text
Family setup and purpose-specific permissions
→ Story Studio or Math Lab
→ governed Story OS or deterministic Math Kernel
→ accessible Reader or Professor Cog visual lesson
→ private family feedback and learning evidence
```

The Math Kernel remains the mathematical authority. Professor Cog controls presentation, not truth. Routine visual teaching makes no external AI call.

## Quick local setup

Requirements: Node 22+, pnpm 11+, and Docker with Compose for live database checks.

```bash
pnpm install --frozen-lockfile
pnpm dev:keys
pnpm local:up
```

Open `/?mathDemo=1` in the local web app to launch the deterministic Professor Cog demonstration.

## Validation

```bash
pnpm verify
```

The command checks lint, strict types, architecture contracts through the final non-3D build, unit, integration and security suites, all workspace builds, static candidate validation and certification. Tests requiring a live PostgreSQL service remain skipped until that release environment is supplied.

## Environment

Copy `.env.example` and provide the PostgreSQL, emergency-control and storage settings described there. External text/image providers remain optional and must have separate consent, capability and certification evidence before use. The Golden Stable story, SVG and browser narration paths remain available without an external provider.

Key commands:

```bash
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration
pnpm test:security
pnpm build
pnpm verify
```

## Completed boundary

- Daily Journey, Story Worlds, Math Games, printable worksheets, private worksheet capture, Parent Insights, School Bridge and non-3D CIOS are implemented.
- The VPS and all hosted environments remain untouched.
- External story/media providers are adapter-ready but not live-qualified in this artifact.
- Production activation is forbidden until a valid Release Passport is issued.

## Deferred: 3D Features

3D images, 3D models, 3D elements, interactive 3D objects, 3D scenes/worlds, 3D engines and related asset-generation pipelines are intentionally deferred until the completed non-3D application has passed live testing and validation. The GAW 3D World and Professor GLDS are not implemented in this build.

See `docs/FINAL_NON_3D_RELEASE.md`, `docs/NON_3D_FEATURE_COMPLETION_MATRIX.md` and `VALIDATION.md` for the final audit.
