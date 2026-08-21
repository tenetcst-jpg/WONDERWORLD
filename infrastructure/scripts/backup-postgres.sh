#!/usr/bin/env bash
set -euo pipefail
: "${WONDER_DATABASE_URL:?WONDER_DATABASE_URL is required}"
: "${WONDER_BACKUP_DIRECTORY:=./.local/backups}"
mkdir -p "$WONDER_BACKUP_DIRECTORY"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
file="$WONDER_BACKUP_DIRECTORY/wonder-$stamp.dump"
pg_dump --format=custom --no-owner --no-privileges "$WONDER_DATABASE_URL" > "$file"
sha256sum "$file" > "$file.sha256"
printf 'Backup created: %s
' "$file"
