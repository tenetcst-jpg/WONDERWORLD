# Golden Vertical Slice 0.8.0 — Certification Runbook

The candidate archive deliberately withholds a production Release Passport. Execute these gates in isolated environments with synthetic families.

## 1. Static and build gate

```bash
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm architecture:check
node tests/architecture/sprint8.architecture.test.mjs
pnpm test
pnpm build
```

Preserve dependency scan, container scan, SBOM and signed build metadata.

## 2. PostgreSQL and RLS gate

Apply all migrations to a clean database and upgrade a copy of the previous certified schema. Run integration and security suites using the same non-superuser role as production.

```bash
WONDER_DATABASE_URL="$CERT_DATABASE_URL" pnpm db:migrate
TEST_DATABASE_URL="$CERT_DATABASE_URL" pnpm test:integration
TEST_DATABASE_URL="$CERT_DATABASE_URL" pnpm test:security
```

Capture evidence for `DB-RLS-LIVE` only after cross-tenant reads and writes are denied for family, child, consent, Hermes, story, reading, media and data-workflow tables.

## 3. Together AI qualification gate

Use a dedicated restricted certification credential. Qualify the exact model ID, provider endpoint, prompt version, age bands and JSON schema. Test malformed output, timeout, unsafe output, weak ending, one targeted repair, cost ceiling and route revocation. Revoke the certification credential after the run.

## 4. Chaos gate

Inject worker termination after provider response, duplicate outbox delivery, Redis interruption, PostgreSQL restart before publication, consent revocation during media generation and emergency pause during external egress. Verify no double publish, double charge or cross-tenant result.

## 5. Backup restoration gate

```bash
WONDER_DATABASE_URL="$SOURCE_URL" infrastructure/scripts/backup-postgres.sh
infrastructure/scripts/restore-drill.sh "$DB_BACKUP" "$EMPTY_RESTORE_URL"
WONDER_MEDIA_STORAGE_PATH="$MEDIA_PATH" infrastructure/scripts/backup-media.sh
infrastructure/scripts/restore-media-drill.sh "$MEDIA_BACKUP" "$EMPTY_MEDIA_TARGET"
```

Run tenant, consent, audit, media checksum and Golden Stable tests against the restored environment before recording `BACKUP-RESTORE-LIVE`.

## 6. Emergency drill gate

Use both the out-of-band plane and a controlled in-flight story job. Confirm new external calls stop, active jobs are cancelled or contained, Golden Stable remains useful, audit integrity remains healthy and restoration requires an authorized second command.

## 7. Browser accessibility gate

Test keyboard-only use, screen reader labels and reading order, 200% text, reduced motion, high contrast, offline saved story, reconnect, low-memory Tier C and no-colour-only vocabulary highlighting.

## 8. Release Passport

After real evidence exists for every hard gate:

```bash
export WONDER_CERT_RUNTIME_EVIDENCE='DB-RLS-LIVE,TOGETHER-LIVE,CHAOS-LIVE,BACKUP-RESTORE-LIVE,EMERGENCY-DRILL-LIVE,A11Y-BROWSER-LIVE'
export WONDER_REQUIRE_RELEASE_PASSPORT=true
pnpm certify:release
```

Setting evidence identifiers without performing the corresponding tests is a governance violation. A signed passport should be added only by the release-signing service after zero blockers.
