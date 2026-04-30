#!/usr/bin/env bash
set -euo pipefail

[[ -f "$HOME/.claude/.env" ]] && source "$HOME/.claude/.env"

message="${1:-}"

if [[ -z "$SLACK_WEBHOOK_URL" ]]; then
  echo "SLACK_WEBHOOK_URL is not set, skipping notification" >&2
  exit 0
fi

curl -s -X POST "$SLACK_WEBHOOK_URL" \
  -H 'Content-Type: application/json' \
  -d "{\"text\": \"${message//\"/\\\"}\"}"
