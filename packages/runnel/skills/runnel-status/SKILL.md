---
name: runnel-status
description: |
  Display the execution status of runnel.
  Reads status.json and reports progress and task states.
user-invocable: true
---

# /runnel:runnel-status

Display the execution status of an orchestration run.

## Usage

User specifies a run directory name (e.g. `/runnel:runnel-status feature-xyz`).

### When omitted

Search `.runnel/runs/` for active runs (PID file exists and process is alive).

- **One found**: show its status
- **Multiple found**: list them and ask which one
- **None found**: display "No active runs". Show recent completed/error runs if any

## Steps

1. Read `.runnel/runs/<name>/status.json`
2. Display the following:
   - Run ID
   - Stop request flag
   - Status of each task (`pending` / `running` / `done` / `error`)
   - Status of the review (`pending` / `running` / `done` / `error`). If `review_status` is absent, the manifest has no review section — omit the review line entirely.
   - Current review phase from `review_phase` (`perspectives` / `merge` / `fix`). Shown only while status is `running` or `error`.
   - If `review_error` is set (object with `code` and `message`), show it on the following line as `Error: [<code>] <message>`.
   - Whether the process is alive (check via PID file)
3. Show the tail of the log for recent activity:

```bash
tail -20 .runnel/runs/<name>/logs/runnel.log
```

4. End the response with a hint that detailed metrics (per-round perspectives / merge / fix breakdown) live in `status.json`:

```
For full details: ! cat .runnel/runs/<name>/status.json
```

## Display example

```
Run: run-20260327-140000 (feature-xyz)
Status: running (PID: 12345)
Stop requested: false

Tasks:
  [done]    comp-a       2m 39s | $0.58 | 25,000 in / 7,946 out tokens | 15 turns
  [done]    comp-b       1m 12s | $0.32 | 18,000 in / 5,200 out tokens | 10 turns
  [running] e2e-test
  [pending] review

Review: [running] phase=merge    (verdict pending, fix iteration may follow)

Total:                   3m 51s | $0.90 | 43,000 in / 13,146 out tokens

--- Recent log ---
[2026-03-27 14:05:00] Task completed: comp-a
[2026-03-27 14:05:01] Task started: comp-b

For full details: ! cat .runnel/runs/feature-xyz/status.json
```

### Review status / phase labels

Review state is the combination of `review_status` and `review_phase` from `status.json`.

**`review_status` values** (field is optional — absent means the manifest has no review section; omit the review line entirely in that case):

- `pending` — review configured but not started yet
- `running` — review in progress (show `review_phase` alongside)
- `done` — review complete (show metrics line)
- `error` — a review phase failed (show `review_phase` and `review_error`)

**`review_phase` values** (shown while `review_status` is `running` or `error`):

- `perspectives` — reviewer agents running in parallel
- `merge` — merger consolidating findings into verdict
- `fix` — fix agent applying corrections from verdict

**Display format**:

- `running` / `error`: `Review: [<status>] phase=<phase>`
- `pending` / `done`: `Review: [<status>]`

When `review_error` is present (object with `code` and `message`), append on the next line: `Error: [<code>] <message>`.

### Metrics formatting rules

- **Duration**: convert `durationMs` to human-readable (e.g. `2m 39s`, `45s`, `1h 2m 15s`)
- **Cost**: format as `$X.XX` (2 decimal places)
- **Tokens**: format with comma separators, show both input and output (e.g. `25,000 in / 7,946 out tokens`)
- **Turns**: show `numTurns` for tasks (e.g. `15 turns`)
- **Verify fixes**: show only if `verifyFixCount > 0` (e.g. `2 verify fixes`)
- **Review retries**: show `retryCount` if > 0 (e.g. `2 retries`)
- **Total**: sum all task metrics + review metrics for duration, cost, and tokens
- Only show top-level aggregated metrics. Do not expand `review_metrics.rounds[]` here — the `! cat status.json` hint covers that need.
- Only show metrics for completed tasks/reviews (tasks with `metrics` field present)

## Error guidance

When any task shows `error` status, or the review phase has a `review_error` field set, refer to `${CLAUDE_PLUGIN_ROOT}/docs/troubleshooting.md` for error resolution steps before suggesting actions to the user. This ensures accurate recovery guidance rather than ad-hoc investigation.

## Reference

For runnel internals, error codes, and recovery procedures, consult `${CLAUDE_PLUGIN_ROOT}/docs/index.md` — it indexes:

- `execution-model.md` — per-task commits, verify-fix loop, VERDICT handling, context passing
- `review-phase.md` — multi-perspective review, merger, fix cycle, diff baseline
- `troubleshooting.md` — error codes, PID lifecycle, stop mechanism, directory structure

Use this when a user asks "why did X happen?" or "what does this error mean?" during skill execution, or when the skill itself encounters unexpected state.
