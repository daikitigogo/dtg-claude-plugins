---
name: runnel-stop
description: |
  Send a stop request to a running runnel process.
  Sets the stop_requested flag to true in status.json.
user-invocable: true
---

# /runnel:runnel-stop

Send a stop request to a running orchestration.

## Usage

User specifies a run directory name (e.g. `/runnel:runnel-stop feature-xyz`).

### When omitted

Search `.runnel/runs/` for active runs (PID file exists and process is alive).

- **One found**: target it for stopping
- **Multiple found**: list them and ask which one
- **None found**: display "No active runs"

## Steps

1. Verify `.runnel/runs/<name>/status.json` exists
2. Display current status to the user
3. Set `stop_requested` to `true` in status.json:

```bash
tmp=$(mktemp)
jq '.stop_requested = true' .runnel/runs/<name>/status.json > "$tmp" && mv "$tmp" .runnel/runs/<name>/status.json
```

4. Report that the stop request was sent

## Notes

- runnel checks the flag before the next task execution (the current task runs to completion)
- For immediate termination, suggest killing the process via PID:

```bash
kill $(cat .runnel/runs/<name>/runnel.pid)
```

## Reference

For runnel internals, error codes, and recovery procedures, consult `${CLAUDE_PLUGIN_ROOT}/docs/index.md` — it indexes:

- `execution-model.md` — per-task commits, verify-fix loop, VERDICT handling, context passing
- `review-phase.md` — multi-perspective review, merger, fix cycle, diff baseline
- `troubleshooting.md` — error codes, PID lifecycle, stop mechanism, directory structure

Use this when a user asks "why did X happen?" or "what does this error mean?" during skill execution, or when the skill itself encounters unexpected state.
