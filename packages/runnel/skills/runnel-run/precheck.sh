#!/usr/bin/env bash
# Pre-launch checks for runnel-run.
#
# Detects environment state (protected branch, dirty tree, other active run,
# same-run duplicate, worktree policy) and emits a single decision for the
# skill to act on. The skill must still handle stale PID cleanup before
# calling this script.
#
# Usage: precheck.sh <run-name>
# Output (stdout): key: value lines describing the decision. See below.
# Exit: 0 on successful detection (including all decision kinds),
#       1 only on real errors (not a git repo, missing run dir, etc.).

set -euo pipefail

RUN_NAME="${1:-}"
if [ -z "$RUN_NAME" ]; then
  echo "precheck: missing run-name argument" >&2
  exit 1
fi

if ! git rev-parse --git-dir >/dev/null 2>&1; then
  echo "precheck: not inside a git repository" >&2
  exit 1
fi

RUN_DIR=".runnel/runs/$RUN_NAME"
if [ ! -d "$RUN_DIR" ]; then
  echo "precheck: run directory not found: $RUN_DIR" >&2
  exit 1
fi

CONFIG=".runnel/config.json"
WORKTREE_MODE=""
PROTECTED_BRANCHES=""
if [ -f "$CONFIG" ]; then
  WORKTREE_MODE=$(jq -r '.worktree // ""' "$CONFIG")
  PROTECTED_BRANCHES=$(jq -r '.branchPolicy.protected[]? // empty' "$CONFIG" | tr '\n' ' ')
fi
# Default to "ask" when unset so clean-state users still get a confirmation.
[ -z "$WORKTREE_MODE" ] && WORKTREE_MODE="ask"

BRANCH=$(git branch --show-current)
DIRTY_FILES=$(git status --porcelain | wc -l | tr -d ' ')
DIRTY="false"
[ "$DIRTY_FILES" -gt 0 ] && DIRTY="true"

PROTECTED="false"
for pb in $PROTECTED_BRANCHES; do
  if [ "$BRANCH" = "$pb" ]; then
    PROTECTED="true"
    break
  fi
done

# Scan for other live runs. Also detect same-run collision — stale PID
# cleanup is the skill's job, so any live pid for this run means a real
# duplicate and we must abort.
SAME_RUN_PID=""
ACTIVE_OTHER_RUN=""
for pidfile in .runnel/runs/*/runnel.pid; do
  [ -f "$pidfile" ] || continue
  pid=$(cat "$pidfile" 2>/dev/null || echo "")
  [ -z "$pid" ] && continue
  kill -0 "$pid" 2>/dev/null || continue

  other_run=$(basename "$(dirname "$pidfile")")
  if [ "$other_run" = "$RUN_NAME" ]; then
    SAME_RUN_PID="$pid"
  elif [ -z "$ACTIVE_OTHER_RUN" ]; then
    ACTIVE_OTHER_RUN="$other_run"
  fi
done

# Decision order: abort is highest priority, then worktree=always, then
# structural prompts, then the ask-mode confirmation, then proceed.
if [ -n "$SAME_RUN_PID" ]; then
  echo "decision: abort"
  echo "reason: same-run-active"
  echo "pid: $SAME_RUN_PID"
  exit 0
fi

if [ "$WORKTREE_MODE" = "always" ]; then
  echo "decision: auto-worktree"
  exit 0
fi

if [ -n "$ACTIVE_OTHER_RUN" ]; then
  echo "decision: prompt"
  echo "kind: worktree-recommended-active"
  echo "active_run: $ACTIVE_OTHER_RUN"
  exit 0
fi

if [ "$PROTECTED" = "true" ] && [ "$DIRTY" = "true" ]; then
  echo "decision: prompt"
  echo "kind: protected-branch-and-dirty"
  echo "branch: $BRANCH"
  echo "dirty_files: $DIRTY_FILES"
  exit 0
fi

if [ "$PROTECTED" = "true" ]; then
  echo "decision: prompt"
  echo "kind: worktree-or-branch"
  echo "branch: $BRANCH"
  exit 0
fi

if [ "$DIRTY" = "true" ]; then
  echo "decision: prompt"
  echo "kind: worktree-or-commit"
  echo "dirty_files: $DIRTY_FILES"
  exit 0
fi

if [ "$WORKTREE_MODE" = "ask" ]; then
  echo "decision: prompt"
  echo "kind: worktree-confirm"
  exit 0
fi

echo "decision: proceed"
