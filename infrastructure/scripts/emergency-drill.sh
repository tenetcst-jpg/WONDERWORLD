#!/usr/bin/env bash
set -euo pipefail
: "${WONDER_EMERGENCY_ENDPOINT:?WONDER_EMERGENCY_ENDPOINT is required}"
: "${WONDER_EMERGENCY_OPERATOR_TOKEN:?WONDER_EMERGENCY_OPERATOR_TOKEN is required}"
command_id="drill-$(date -u +%Y%m%dT%H%M%SZ)-$RANDOM"
issue() {
  local mode="$1" id="$2"
  curl --fail --silent --show-error \
    -H "authorization: Bearer $WONDER_EMERGENCY_OPERATOR_TOKEN" \
    -H 'content-type: application/json' \
    -d "{\"mode\":\"$mode\",\"commandId\":\"$id\"}" \
    "$WONDER_EMERGENCY_ENDPOINT/v1/commands"
}
read_state() { curl --fail --silent --show-error "$WONDER_EMERGENCY_ENDPOINT/v1/state"; }
printf 'Activating external AI pause...\n'
issue external_ai_paused "$command_id-pause" >/dev/null
read_state | grep -q 'external_ai_paused'
printf 'Restoring Golden Stable normal mode through an explicit second command...\n'
issue normal "$command_id-restore" >/dev/null
read_state | grep -q '"mode":"normal"'
curl --fail --silent --show-error \
  -H "authorization: Bearer $WONDER_EMERGENCY_OPERATOR_TOKEN" \
  "$WONDER_EMERGENCY_ENDPOINT/v1/audit/health" | grep -q '"healthy":true'
printf 'Emergency control-plane drill passed. This script does not replace the full API/worker fallback drill.\n'
