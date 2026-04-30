# Execution Model

## Overview

Runnel executes tasks sequentially per manifest.json, with each task delegated to a fresh Claude agent via `claude -p`. The basic flow is:

1. **Task execution** — each task runs a Claude agent with a prompt. After the agent finishes, runnel stages all changes and commits them as `runnel: {taskId}`
2. **Verify** (optional) — validates task output via a shell command
3. **Review** (optional) — parallel multi-perspective review, merge, and verdict. Reviews operate on `git diff`, so per-task commits are what make review work
4. **Done** — all tasks and reviews complete

## Preconditions

- **Clean working tree required**: `/runnel:runnel-run` checks for uncommitted changes before starting a new run. Because runnel commits per-task with `git add -A`, a dirty tree would bundle unrelated edits into the first task's commit. If the tree is dirty, the skill offers two options: commit/stash to clean the tree, or run in a temporary git worktree (`.runnel/worktrees/<name>`). The worktree approach creates an isolated copy at HEAD so the original tree stays untouched. The node runtime (`index.ts`) retains its own dirty check as a safety net for direct CLI invocations.
- **Every task must produce a commit**: if an agent finishes without any staged changes (confirmation wait, misunderstood prompt, already-satisfied state, etc.), the run aborts with a clear error. Silent no-op tasks are treated as a bug, not a success. This rule applies to the main task commit, verify-fix commits, and review-fix commits.
- **`.runnel/.gitignore`**: `/runnel:runnel-init` writes a nested `.gitignore` under `.runnel/` that ignores `runs/<name>/` (per-run state — prompts, logs, status, context summaries) but un-ignores `runs/<name>-outputs/` (per-task deliverables). The sibling layout — outputs as a sibling of the run dir, not a child — is what lets worktree mode keep `runs/<name>/` as a single symlink to the original tree while `runs/<name>-outputs/` is a real directory inside the worktree (so deliverables are tracked by the worktree's git and visible to review's `git diff`).

## Output auto-save (response-as-output flows)

Some flows treat the agent's response body itself as the primary deliverable (`spec`, `design`). For these flows the agent has no `Write` tool — it cannot create files directly. Instead, the prompt requires the agent to wrap the deliverable in an `<!-- OUTPUT ... OUTPUT -->` marker block; runnel extracts the block contents and writes them to `<runDir>-outputs/<taskId>.md` before staging and committing. Anything outside the OUTPUT markers (narrative, VERDICT, CONTEXT_SUMMARY) is excluded from the saved deliverable.

| Flow | Execution model | `<runDir>-outputs/<taskId>.md` written by runner? |
| --- | --- | --- |
| `spec`, `design` | OUTPUT-marker block is the deliverable; no Write tool | Yes |
| `impl`, `e2e` | Agent writes source files via Write tool | No |

The set of flows is controlled by `RESPONSE_AS_OUTPUT_FLOWS` in `src/task/runner.ts`. The prompt wording under `## Output` differs accordingly — response-as-output flows get the OUTPUT-marker contract under `## Output (Required)`, other flows get the original `## Output directory` hint.

**Missing OUTPUT marker**: response-as-output flows that complete without an OUTPUT block abort with `TASK_OUTPUT_MISSING`. The contract is strict so that contract violations surface immediately rather than silently writing log noise as a deliverable.

**VERDICT interaction**: `PARTIAL` still saves the OUTPUT block when present (so review can inspect what was produced before runnel halted), but a missing OUTPUT block under `PARTIAL` is tolerated — partial completion may legitimately mean "no deliverable yet". `FAIL` skips the save entirely — runnel halts without committing, and the outputs dir stays clean.

## Verify-fix loop

When a task has a `verify` field (a shell command), a verify-fix loop runs after task completion:

1. Execute the verify command
2. If it passes, move on
3. If it fails, spawn a fix agent with the error output and original task context
4. Re-run the verify command
5. Repeat up to **3 verify attempts** (`VERIFY_MAX_RETRIES`); on the 3rd failure the run aborts (so fix runs at most 2 times)

**Early abort on same error**: if two consecutive verify failures produce identical output, the loop aborts immediately. This prevents wasting tokens when a fix has no effect.

**Fix agent context**: the fix prompt includes the original task prompt, the failed command, and the error output. This allows the fix agent to judge whether the fix is within the task's scope.

**Fix agent**: the same agent as the task agent is used for verify-fix (no separate fix agent configuration needed).

**Verify instruction in task prompt**: when a task has a verify command, the instruction is also included in the main task prompt so the agent can self-validate before finishing.

## Task VERDICT (PARTIAL / FAIL)

Task agents (spec-writer, designer, tdd, e2e-dev) emit a verdict marker when they cannot finish a task. Runnel extracts the verdict from the task log after the agent exits.

VERDICT is a progress gradient:

| Verdict | Meaning | Runner behavior |
| --- | --- | --- |
| (no markers) | Task completed normally | Stage changes → commit → continue |
| `PARTIAL` | Some progress made, but a portion is blocked by an upstream issue (missing input, implementation gap, missing accessibility hook, etc.) | Stage changes → commit if any → abort run with PARTIAL message |
| `FAIL` | Zero progress was possible (fatal unknown, no input to work from, etc.) | Abort run **without** committing |

Both PARTIAL and FAIL are **one-shot fatal stops** — runnel does not retry. The intent is to surface upstream issues early rather than producing garbage output or hacky workarounds.

**Recovery**: read the verdict reason from `logs/{taskId}.log`, fix the upstream issue manually (clarify the prompt, fix the implementation, add the missing attribute, etc.), then rerun. Completed tasks are skipped automatically.

**Why PARTIAL commits**: when an agent has done legitimate partial work (e.g., e2e-dev wrote 8 of 10 tests honestly and the other 2 require an implementation fix), throwing away that work on rerun would be wasteful. Committing it preserves the progress so post-fix reruns only re-do the blocked portion.

## Rerun behavior

Runnel tracks progress in `status.json` (located in the run directory), enabling safe reruns:

- **Done tasks are skipped**: tasks with status `done` are not re-executed
- **Error tasks are re-executed**: tasks with status `error` resume from where they failed
- **`start_hash`**: the git HEAD commit hash captured at the first run. Preserved across reruns, used as the baseline for review diffs (`git diff start_hash..HEAD`)

Task status transitions: `pending` → `running` → `done` | `error`

On rerun, the existing `run_id` and `start_hash` are preserved. This means review diffs always cover the full range of changes from the original starting point.

## Context passing between tasks

Tasks pass context to downstream tasks via summary markers:

1. Each task agent is instructed to include a context summary in its output (markers: `<!-- CONTEXT_SUMMARY ... CONTEXT_SUMMARY -->`)
2. The summary is extracted from the log and saved as `context/{taskId}.md`
3. Downstream tasks receive accumulated summaries from all prior completed tasks under a `## Prior Task Context` section
4. This avoids redundant codebase exploration across tasks

**Why `context/` is separate from `<runDir>-outputs/`**: review runs against `git diff`, and the outputs sibling dir is tracked so that spec/design flows get a meaningful diff. If context summaries lived alongside deliverables they would pollute that diff with runner-internal handoff files. Keeping them in `context/` under the gitignored `runs/<name>/` cleanly separates agent artifacts from runner infrastructure.

**Note**: verify-fix prompts do not include summary instructions (fixes are scoped corrections, not exploratory work).
