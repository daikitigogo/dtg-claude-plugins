# Troubleshooting

## Error codes

Every `die()` raises a `RunnelError` with a stable `ErrorCode`. The code is the authoritative identifier — the message text varies by context, but the code does not. Grep source by code:

```bash
grep -rn "die('<CODE>'" packages/runnel/src
```

The **State at error** column describes three status.json axes:

- `task.status` — `running` / `error`
- `review_status` — `pending` / `running` / `done` / `error`
- `review_phase` — `perspectives` / `merge` / `fix` / `undefined`
- `review_error` — `{ code, message }` object or absent

| Code | Phase | State at error | Resolution options |
| --- | --- | --- | --- |
| `INIT_USAGE` | init | Pre-run, no `status.json` yet | Rerun with the correct arguments: `runnel <run-directory>`. |
| `INIT_DIRTY_TREE` | init | Pre-run | Normally caught earlier by the `/runnel:runnel-run` skill's dirty-tree check. If it leaks through: (1) commit or stash uncommitted changes, then rerun. |
| `INIT_MANIFEST_NOT_FOUND` | init | Pre-run | Place a `manifest.json` under the specified run directory. The expected path is echoed in the error message. |
| `INIT_MANIFEST_INVALID` | init | Pre-run | Fix `manifest.json` against the schema (`${CLAUDE_PLUGIN_ROOT}/schemas/manifest-schema.json`), then rerun. |
| `TASK_AGENT_FAILED` | task | `task.status=error`, no `runnel: {taskId}` commit | Claude exec-level failure (re-wrapped from `CLAUDE_EXEC_FAILED` / `CLAUDE_IS_ERROR`). Inspect `logs/{taskId}.log`. (1) Adjust the prompt / prerequisites → rerun. |
| `TASK_VERDICT_PARTIAL` | task | `task.status=error`, **partial commit present** as `runnel: {taskId}` | Agent reported `VERDICT PARTIAL` and committed partial work. Read the `reason` / `blocked` fields from the VERDICT block in `logs/{taskId}.log`. (1) Fix the upstream gap → rerun (the task re-executes and may conflict with the partial commit — revert first if needed). (2) Accept the partial work: manually edit `status.json` to set the task to `done` → rerun (the next task sees the partial work as-is). |
| `TASK_VERDICT_FAIL` | task | `task.status=error`, no commit | Agent explicitly reported `VERDICT FAIL` (fatal ambiguity, missing prerequisite). Inspect `logs/{taskId}.log`. (1) Clarify the prompt or add the missing prerequisite task → rerun. |
| `TASK_NO_CHANGES` | task | `task.status=error`, no commit | Agent finished with no staged changes. Usually a confirmation-wait, misunderstood prompt, or already-satisfied state. Inspect `logs/{taskId}.log`. (1) Fix the prompt or split the task → rerun. |
| `TASK_OUTPUT_MISSING` | task | `task.status=error`, no commit | Response-as-output flow (`spec` / `design`) finished without an `<!-- OUTPUT ... OUTPUT -->` marker block in the agent response. The deliverable contract was violated. Inspect `logs/{taskId}.log` to confirm the agent's actual output. (1) Strengthen the prompt to make the OUTPUT contract more explicit → rerun. (2) If the agent emitted a `VERDICT PARTIAL` instead, treat it as a partial completion and follow `TASK_VERDICT_PARTIAL` recovery. |
| `VERIFY_FIX_FAILED` | verify | `task.status=error`, main work commit `runnel: {taskId}` present, optionally one or more `runnel: {taskId}-verify-fix-{n}` commits | Verify command keeps failing. Three sub-cases are distinguished by message text: "ineffective (same error repeated)" / "max retries exceeded" / "fix produced no changes". Recovery is the same path for all three: (1) run the verify command manually → diagnose → fix by hand → commit → manually edit `status.json` to set the task to `done` → rerun. |
| `REVIEW_PERSPECTIVE_FAILED` | review | `review_status=error`, `review_phase=perspectives`, `review_error.code` set | Claude exec-level failure during the perspectives fan-out (re-wrapped from `CLAUDE_*`). Inspect `logs/review-<suffix>-r{n}.log`. (1) Rerun — perspectives re-executes from scratch; per-reviewer logs are overwritten. |
| `REVIEW_MERGE_FAILED` | review | `review_status=error`, `review_phase=merge`, `review_error.code` set | Two sub-causes: (a) merger agent exec failure, (b) verdict parse failure — the merger output did not contain a valid `<!-- COUNTS {…} COUNTS -->` block. Options: (1) rerun — saved perspectives (`review_logs` in `status.json`) are reused, merger re-runs from scratch. (2) Patch the verdict by hand: append a valid `COUNTS` block to `logs/review-merge-r{n}.log`, clear `review_error` and set `review_status=running` in `status.json`, then rerun — runnel reads the verdict from the patched log and proceeds to fix. |
| `REVIEW_MAX_RETRIES` | review | `review_status=error`, `review_phase=merge`, `review_error.code` set | Review loop exhausted `manifest.review.reject.maxRetries`. (1) Inspect remaining findings in `logs/review-merge-r{n}.log`, apply them by hand, commit, manually edit `status.json` to set `review_status=done` → rerun. (2) Raise `maxRetries` in `manifest.json` → rerun. |
| `REVIEW_NO_FIX_CONFIG` | review | `review_status=error`, `review_phase=merge`, `review_error.code` set | Review produced rejectable findings but `manifest.review.reject.fix` is not configured. (1) Apply the findings by hand, commit, manually edit `status.json` to set `review_status=done` → rerun. (2) Add `review.reject.fix` to `manifest.json` → rerun. |
| `REVIEW_FIX_FAILED` | review | `review_status=error`, `review_phase=fix`, `review_error.code` set | Fix agent exec failure, or the fix agent produced no staged changes while the verdict still demanded changes. Inspect `logs/review-fix-{n}.log`. (1) Apply the fixes by hand, commit, manually edit `status.json` to set `review_status=done` → rerun. |

Codes omitted from the table:

- `CLAUDE_EXEC_FAILED` / `CLAUDE_IS_ERROR` — raised inside `infra/claude.ts` and always caught + re-wrapped by the caller as a phase-scoped code (`TASK_AGENT_FAILED`, `VERIFY_FIX_FAILED`, `REVIEW_PERSPECTIVE_FAILED`, `REVIEW_MERGE_FAILED`, `REVIEW_FIX_FAILED`). They never surface directly to the user.
- `STOP_REQUESTED` — not a failure. See [Stop mechanism](#stop-mechanism).

## Review rerun behavior

`review_phase` identifies where the review loop resumes on rerun. The value is advanced **before** each step runs — so if the process dies mid-step, the phase still points at the step that was interrupted.

| `review_phase` on rerun | `review_status` | Action on rerun |
| --- | --- | --- |
| `undefined` | `pending` | Begin at perspectives. |
| `perspectives` | `running` / `error` | Re-run perspectives from scratch (per-reviewer logs are overwritten). |
| `merge` | `running` / `error` | Reuse saved `review_logs`; re-run merger only. |
| `fix` | `running` / `error` | Reuse the latest `review-merge-r{n}.log`; re-run fix only. |
| `undefined` | `done` | Skip review entirely. |

Notes:

- When `review_status=error`, `review_error.code` identifies which step failed — consult [Error codes](#error-codes) for the matching Resolution options.
- When `review_status=running` with no `review_error`, the process was killed externally. `review_phase` still identifies the resume point; see [Process crash diagnosis](#process-crash-diagnosis).

## Process crash diagnosis

If a run terminates without writing a final `status.json` — external `SIGKILL`, OOM killer, power loss — neither a `RunnelError` nor a graceful shutdown ran. Diagnose by inspecting the filesystem:

1. **Read `status.json`.** Which task (or review phase) was in flight? Look at `task.status=running` or `review_status=running` + `review_phase`.
2. **Check `git log`.** Per-task commits (`runnel: <taskId>`, `runnel: <taskId>-verify-fix-<n>`, `runnel: review-fix-<n>`) reveal how far the previous run got.
3. **Tail the relevant log** — `logs/{taskId}.log`, `logs/{taskId}-verify-fix-*.log`, `logs/review-*-r*.log`, or `logs/runnel.log` — to see what the agent was doing when it died.
4. **Map the state to [Error codes](#error-codes).** Follow the matching code's Resolution options:
   - `task.status=running` → use the log tail to classify which task-phase code applies (commonly `TASK_AGENT_FAILED`; if a VERDICT block is present in the log, use `TASK_VERDICT_*`).
   - `review_status=running` with `review_phase` set → use the matching `REVIEW_*` code.

Rerun via `/runnel:runnel-run <name>`. Completed tasks are skipped, the review loop resumes at `review_phase`, and the stale PID file is auto-cleaned by the skill.

## Recovery steps

General pattern for any error:

1. Read the relevant log (see the [Error codes](#error-codes) table for the file name).
2. Apply a manual fix if the resolution calls for one. Commit before rerunning whenever you've edited the tree — runnel expects a clean working tree at launch.
3. Rerun with `/runnel:runnel-run <name>`. Completed tasks are skipped automatically.

## PID file lifecycle

- Created by the `/runnel:runnel-run` skill at launch: `.runnel/runs/<name>/runnel.pid`
- Automatically deleted on process exit (both normal and abnormal termination)
- On the next `/runnel:runnel-run`, stale PID detection is performed:
  - PID file exists and process is alive → error (already running)
  - PID file exists but process is dead → remove stale PID and proceed

## Stop mechanism

Use `/runnel:runnel-stop <run-name>` to request a graceful stop. This sets `stop_requested: true` in `status.json`.

- **The current task runs to completion.** The flag is checked before each task and before the review phase; when observed, the runner raises `STOP_REQUESTED` via `die()` and exits with no `review_error` set.
- `STOP_REQUESTED` is not a failure and does not appear in the [Error codes](#error-codes) table — the next `/runnel:runnel-run` clears `stop_requested` and resumes where the stop interrupted.
- For immediate termination, kill the process directly: `kill $(cat .runnel/runs/<name>/runnel.pid)`. Use [Process crash diagnosis](#process-crash-diagnosis) to recover afterwards.

## Plugin directory structure

`${CLAUDE_PLUGIN_ROOT}` points to the runnel plugin installation directory:

```
${CLAUDE_PLUGIN_ROOT}/
  agents/               # Agent MDs (reviewer-*, review-merger, designer, spec-writer, tdd, e2e-dev)
  schemas/              # JSON schemas
    config-schema.json  # .runnel/config.json schema
    manifest-schema.json # manifest.json schema
  skills/               # Skill MDs (init, create, run, status, stop, land, help)
  dist/                 # Compiled runtime (runnel.js)
```

## Directory structure and log files

```
.runnel/runs/
  <run-name>/                        # Per-run state (gitignored)
    manifest.json                    # Task definitions and flow config
    status.json                      # Execution state (auto-managed)
    runnel.pid                       # Process ID (auto-managed)
    prompts/                         # Task prompt files
      task-*.md
    context/                         # Runner-managed context handoff
      {taskId}.md                    # Auto-generated context summaries
    logs/                            # Execution logs
      runnel.log                     # Main process log
      {taskId}.log                   # Task agent log
      {taskId}.log.prompt            # Assembled prompt sent to claude -p (sidecar)
      {taskId}-verify-fix-{n}.log
      {taskId}-verify-fix-{n}.log.prompt
      review-{suffix}-r{n}.log       # Reviewer agent log (suffix from agent name)
      review-{suffix}-r{n}.log.prompt
      review-merge-r{n}.log          # Review merge log
      review-merge-r{n}.log.prompt
      review-fix-{n}.log             # Review fix agent log
      review-fix-{n}.log.prompt
  <run-name>-outputs/                # Per-task deliverables (tracked in git)
    {taskId}.md                      # Spec/design deliverables (response-as-output flows)
```

Each `*.log` is the agent's output; the matching `*.log.prompt` sidecar is the
fully-assembled prompt that was passed to `claude -p` for that invocation.
The sidecar is written **before** the invocation, so it remains available even
if the run failed (exec error, `is_error`, crash). Use it to debug malformed
prompts, audit context the agent received on a retry, or iterate on prompt
templates.
