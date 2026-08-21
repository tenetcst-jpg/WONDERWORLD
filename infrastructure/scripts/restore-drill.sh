#!/usr/bin/env bash
set -euo pipefail
: "${1:?Usage: restore-drill.sh BACKUP_FILE TEST_DATABASE_URL}"
: "${2:?Usage: restore-drill.sh BACKUP_FILE TEST_DATABASE_URL}"
backup="$1"; target="$2"
sha256sum -c "$backup.sha256"
pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$target" "$backup"
psql "$target" -v ON_ERROR_STOP=1 <<'SQL'
SELECT count(*) AS migration_count FROM platform.migration_registry;
SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid='family.children'::regclass;
SELECT count(*) AS golden_stable_entries FROM operations.golden_stable_registry;
SQL
printf 'Restore drill completed. Run pnpm test:security against the restored database before approval.
'
