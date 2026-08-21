#!/usr/bin/env bash
set -euo pipefail
: "${WONDER_MEDIA_STORAGE_PATH:?WONDER_MEDIA_STORAGE_PATH is required}"
: "${WONDER_BACKUP_DIRECTORY:=./.local/backups}"
[ -d "$WONDER_MEDIA_STORAGE_PATH" ] || { printf 'Media directory does not exist: %s\n' "$WONDER_MEDIA_STORAGE_PATH" >&2; exit 1; }
mkdir -p "$WONDER_BACKUP_DIRECTORY"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
file="$WONDER_BACKUP_DIRECTORY/wonder-media-$stamp.tar.gz"
tar --numeric-owner --no-same-owner -C "$WONDER_MEDIA_STORAGE_PATH" -czf "$file" .
sha256sum "$file" > "$file.sha256"
printf 'Encrypted/offsite transfer must be applied by the deployment backup layer. Local media archive created: %s\n' "$file"
