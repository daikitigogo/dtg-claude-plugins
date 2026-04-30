---
name: runnel-trace
description: |
  Investigate a runnel run by inspecting the underlying Claude session logs.
  Given a run name (and optionally a task name), locate each session's JSONL
  file and report tool-use timelines, tool arguments/results, or the full
  transcript on demand. Use this whenever you need to understand *what an
  agent actually did* during a run — e.g. when status.json looks clean but
  the output is wrong, when a review verdict vanishes, or when a task
  reports an error whose root cause is not obvious from logs alone.
user-invocable: true
---

# /runnel:runnel-trace

Read-only investigator for runnel runs. Reconstructs what an agent actually did by parsing the Claude Code session logs referenced by `status.json`.

## When to use

- A task succeeded mechanically but produced wrong output — look at which tools it called.
- A review verdict went missing (see issue #198) — inspect the merger's tool sequence.
- An error bubbled up but the message is unhelpful — walk the full transcript.
- You want a quick timeline of what a reviewer actually inspected.

This skill never modifies the run. It only reads `.runnel/runs/<run>/status.json` and the Claude session JSONLs.

## Usage

```
/runnel:runnel-trace [run-name] [task-name]
```

Both args are optional. When either is omitted, show a numbered picker.

## Steps

### Step 1: Resolve the run

If `run-name` is given, proceed. Otherwise list runs and ask.

```bash
ls -1t .runnel/runs/
```

`-t` sorts by mtime so the most recent run is first. Present as:

```
Runs:
  1. feature-xyz          [latest]
  2. error-code-refactor
  3. disallow-tools
Pick a number, or re-invoke with the name.
```

### Step 2: Load status.json and collect sessionIds

Read `.runnel/runs/<run-name>/status.json`. Session IDs live in two places:

- **Tasks** — `tasks[].metrics.attempts[].sessionId` (array of per-attempt `ClaudeResult`: main invocation plus each verify-fix iteration).
- **Review rounds** — `review_metrics.rounds[]` has three slots per round:
  - `perspectives.<name>.sessionId` (one per reviewer)
  - `merge.sessionId` (when merge ran)
  - `fix.sessionId` (when fix ran)

Starter jq to enumerate everything with a label:

```bash
jq -r '
  ( .tasks[] | select(.metrics.attempts)
      | .id as $tid | .metrics.attempts
      | to_entries[] | "task/\($tid):\(.key) \(.value.sessionId)" ),
  ( (.review_metrics.rounds // []) | to_entries[] as $r
      | ( $r.value.perspectives | to_entries[]
          | "review[\($r.key)]/perspectives/\(.key) \(.value.sessionId)" ),
        ( $r.value.merge | select(.) | "review[\($r.key)]/merge \(.sessionId)" ),
        ( $r.value.fix   | select(.) | "review[\($r.key)]/fix \(.sessionId)" ) )
' .runnel/runs/<run>/status.json
```

(The jq above is a starting point — if the file's shape differs from what `status.json` actually contains, probe first with `jq '. | keys' status.json` and adapt.)

### Step 3: Resolve task scope

If `task-name` is given, filter sessionIds to that task only (`tasks[] | select(.id=="<task>") | .metrics.attempts[].sessionId`). Review-round sessions are excluded unless the user also asks for them.

If `task-name` is omitted **and** there is more than one task with attempts, show a numbered picker. Mark the **last entry** in `tasks[]` as `[latest]` — tasks run in manifest order, so the tail is most recent:

```
Tasks in run 'feature-xyz':
  1. comp-a
  2. comp-b
  3. e2e-test            [latest]
  4. review              (review rounds — pick to inspect reviewers/merge/fix)
Pick a number, or press Enter to trace the whole run.
```

If only one task has attempts, skip the picker.

If no sessionIds are present anywhere (pre-session-tracking run), report:

```
This run predates session tracking (no sessionIds in status.json).
Nothing to trace. Newer runs expose sessionIds under
tasks[].metrics.attempts[] and review_metrics.rounds[].
```

and stop.

### Step 4: Locate JSONL files

Session logs live at `~/.claude/projects/<cwd-slug>/<sessionId>.jsonl`, where `<cwd-slug>` is the absolute cwd with every `/` replaced by `-`.

**Derive the slug at runtime** — never hardcode a path:

```bash
SLUG=$(pwd | sed 's|/|-|g')
ROOT="$HOME/.claude/projects/$SLUG"
```

For each sessionId collected in Step 2/3:

```bash
FILE="$ROOT/<sessionId>.jsonl"
[ -f "$FILE" ] || echo "missing: $FILE"
```

If a JSONL is missing (Claude Code may have pruned old logs), warn and continue with whatever remains. If all are missing, stop and tell the user.

### Step 5: Probe the JSONL schema

The session log format is Claude Code's internal contract and may drift between CLI versions. Before running the extraction filters, confirm the shape:

```bash
head -3 "$FILE" | jq '.'
```

Typical top-level keys (as of Claude Code 2.1.x):

| Key | Notes |
|-----|-------|
| `type` | `user` / `assistant` / `system` / `file-history-snapshot` / `pr-link` / ... |
| `timestamp` | ISO 8601 |
| `sessionId`, `uuid`, `parentUuid` | identity + message chain |
| `message.content` | `assistant`: array of `{type: text\|thinking\|tool_use, ...}`. `user`: array of `tool_result` objects or a plain string. |
| `message.usage` | token counts (assistant only) |

If the probe shows unfamiliar keys, adjust the filters in Step 6 before running them at scale.

### Step 6: Pick a mode and extract

Ask the user which mode (default `summary` if nothing is said):

| Mode | What you get | When to use |
|------|--------------|-------------|
| `summary` | Tool-use timeline + truncated assistant text (first ~200 chars per event) | Quick "what happened" overview |
| `tools` | Per tool call: name, input digest, and head of the matching tool_result | Inspect specific calls |
| `full` | Intermediate text + full tool inputs/outputs + errors | Deep debugging (think issue #198) |

#### summary

```bash
jq -r '
  select(.type=="assistant") | .timestamp as $t
  | .message.content[]?
  | if   .type=="tool_use" then "\($t)  TOOL   \(.name)  \((.input|tostring)[:120])"
    elif .type=="text"     then "\($t)  TEXT   \((.text)[:200])"
    else empty end
' "$FILE"
```

#### tools

Emit tool_use and then pair each with its `tool_result` via `tool_use_id`:

```bash
jq -r '
  select(.type=="assistant") | .timestamp as $t
  | .message.content[]? | select(.type=="tool_use")
  | "[\($t)] \(.id)  \(.name)\n  input: \((.input|tostring)[:400])"
' "$FILE"

jq -r '
  select(.type=="user") | .message.content
  | if type=="array" then .[]? | select(.type=="tool_result")
    else empty end
  | "  result \(.tool_use_id): \((.content|tostring)[:400])"
' "$FILE"
```

Merge the two streams by id when presenting. For long results, keep the first ~400 chars and note `...truncated`.

#### full

Pretty-print everything, but keep it navigable:

```bash
jq '.' "$FILE" | less    # or write to a tempfile if the user prefers
```

For multi-sessionId scopes (verify-fix iterations, review rounds), **process one JSONL at a time** and label each with its origin:

```
[task=comp-a iter=0] ...
[task=comp-a iter=1] ...
[review round=0 perspectives=security] ...
[review round=0 merge] ...
```

### Step 7: Present and offer next action

Keep the output scannable: group by origin, show one event per line for `summary`/`tools`, use sparse blank lines for `full`.

After presenting, offer:

- Drill into a specific tool call by id (switch to `full` for that one event).
- Switch mode and re-run on the same scope.
- Narrow to a different task or round.
- Stop.

## Notes

- **Schema drift.** Claude Code's session log format is internal. This skill probes before parsing (Step 5) rather than hardcoding keys. If filters return empty, re-probe and adapt.
- **Absolute paths.** The session log directory is derived from `$HOME` and `pwd` at runtime. Do not hardcode `/home/<user>/...` anywhere in the output or follow-up commands.
- **Retention.** Claude Code may prune old session JSONLs. A missing file for a real sessionId means the log is gone, not that the run failed.
- **Read-only.** This skill never writes to `.runnel/runs/`, never touches the working tree, and never re-invokes agents.

## Example

```
User: /runnel:runnel-trace feature-xyz e2e-test
Skill:
  Found 2 attempts for task 'e2e-test' (main + 1 verify-fix).
  Both JSONLs present. Which mode — summary / tools / full?

User: tools
Skill:
  [task=e2e-test iter=0]
  [2026-04-21T09:12:03Z] toolu_abc  Read
    input: {"file_path":"packages/runnel/src/task/runner.ts"}
    result toolu_abc: "     1  import { ...\n     2  ..."
  [2026-04-21T09:12:05Z] toolu_def  Bash
    input: {"command":"pnpm test --filter runnel"}
    result toolu_def: "PASS src/task/runner.test.ts ..."
  ...
```

## Reference

For runnel internals, error codes, and recovery procedures, consult `${CLAUDE_PLUGIN_ROOT}/docs/index.md` — it indexes:

- `execution-model.md` — per-task commits, verify-fix loop, VERDICT handling, context passing
- `review-phase.md` — multi-perspective review, merger, fix cycle, diff baseline
- `troubleshooting.md` — error codes, PID lifecycle, stop mechanism, directory structure

Use this when a user asks "why did X happen?" or "what does this error mean?" during skill execution, or when the skill itself encounters unexpected state.
