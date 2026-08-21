#!/usr/bin/env bash
set -euo pipefail
: "${1:?Usage: restore-media-drill.sh BACKUP_FILE EMPTY_TARGET_DIRECTORY}"
: "${2:?Usage: restore-media-drill.sh BACKUP_FILE EMPTY_TARGET_DIRECTORY}"
backup="$1"; target="$2"
sha256sum -c "$backup.sha256"
mkdir -p "$target"
[ -z "$(find "$target" -mindepth 1 -maxdepth 1 -print -quit)" ] || { printf 'Target must be empty.\n' >&2; exit 1; }
tar -xzf "$backup" -C "$target" --no-same-owner
find "$target" -type l -print -quit | grep -q . && { printf 'Symlinks are not permitted in restored media.\n' >&2; exit 1; } || true
printf 'Media restoration completed at %s. Validate database checksums and tenant links before approval.\n' "$target"
