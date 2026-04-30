---
name: runnel-run
description: |
  Launch runnel in the background.
  Specify a run directory to execute tasks sequentially per manifest.json.
user-invocable: true
---

# /runnel:runnel-run

Launch runnel in the background to execute tasks per manifest.json.

## Usage

User specifies a run directory name (e.g. `/runnel:runnel-run feature-xyz`).

### When omitted

List directories under `.runnel/runs/` and ask the user which one to run.

## Run directory layout

Runs are placed under `.runnel/runs/` in the project root.

```
<project-root>/
└── .runnel/
    └── runs/
        ├── feature-xyz/                  # per-run state (gitignored)
        │   ├── manifest.json
        │   ├── prompts/
        │   │   ├── task-comp-a.md
        │   │   ├── task-comp-b.md
        │   │   └── review-security.md
        │   ├── logs/
        │   └── context/
        └── feature-xyz-outputs/          # per-task deliverables (tracked)
```

## Steps

### Phase 0: Pre-launch checks

Run these checks **before** anything else.

#### 0-1. Stale PID cleanup

If `.runnel/runs/<name>/runnel.pid` exists and its pid is no longer alive
(`kill -0 <pid>` fails), remove the stale file so precheck doesn't
misinterpret it as a live run. If the pid is alive, leave the file in place
— the next step will flag it as a same-run duplicate and abort.

#### 0-2. Run precheck

```bash
bash ${CLAUDE_PLUGIN_ROOT}/skills/runnel-run/precheck.sh <name>
```

The script detects config policy, git state, and other live runs, then
emits a single `decision` on stdout as `key: value` lines. Parse it and
branch on `decision`:

| decision | Next action |
|----------|-------------|
| `proceed` | Phase 1 |
| `auto-worktree` | Phase W |
| `abort` | Report the reason (and `pid` if present) and stop — do not launch |
| `prompt` | Render the prompt described by `kind`, then act on the user's choice (see 0-3) |

#### 0-3. Prompt handling

When `decision: prompt`, render the choice to the user **in the user's
conversation language** (follow the global CLAUDE.md language policy — do
not hard-code English). Include any context fields the precheck emitted
(`branch`, `dirty_files`, `active_run`).

| kind | Choices |
|------|---------|
| `worktree-recommended-active` | [a] Run in worktree · [b] Proceed as-is (warn: concurrent commits on the same branch) |
| `protected-branch-and-dirty` | [a] Run in worktree · [b] Create a new branch and commit/stash first |
| `worktree-or-branch` | [a] Run in worktree · [b] Create a new branch first · [c] Proceed as-is |
| `worktree-or-commit` | [a] Run in worktree · [b] Commit/stash first |
| `worktree-confirm` | [a] Run in worktree · [b] Proceed as-is |

Act on the choice:

- **Worktree** → Phase W.
- **New branch** → suggest a name by observing existing branch patterns
  (`git branch -a` — look for conventions like `feature/*`, `feat/*`,
  `runnel/*`); fall back to `runnel/<name>`. Confirm with the user, then
  `git checkout -b <suggested>`. If the tree is also dirty, commit or
  stash after switching. Re-run Phase 0 from 0-1.
- **Commit/stash** → have the user commit or stash the changes, then
  re-run Phase 0 from 0-1.
- **Proceed as-is** → Phase 1. No extra logging or flags — the user
  accepted the risk explicitly.

---

### Phase W: Worktree launch

#### W-1. Create worktree

```bash
git worktree add .runnel/worktrees/<name> -b runnel/<name> HEAD
```

If the branch `runnel/<name>` already exists, remove the old worktree and branch first:

```bash
git worktree remove .runnel/worktrees/<name> --force 2>/dev/null
git branch -D runnel/<name> 2>/dev/null
git worktree add .runnel/worktrees/<name> -b runnel/<name> HEAD
```

#### W-2. Symlink run directory

Link the run directory into the worktree so that per-run state (logs,
context, status.json, etc.) lives in the original tree and survives worktree
deletion. Per-task deliverables go to a *sibling* directory
`runs/<name>-outputs/` that **stays inside the worktree** so its commits land
on the runnel branch and are visible to review's `git diff`:

```bash
mkdir -p .runnel/worktrees/<name>/.runnel/runs

# Per-run state — symlink to original tree (persists after worktree deletion)
ln -s "$(pwd)/.runnel/runs/<name>" ".runnel/worktrees/<name>/.runnel/runs/<name>"

# Per-task deliverables — real directory inside worktree (tracked by git)
mkdir -p ".runnel/worktrees/<name>/.runnel/runs/<name>-outputs"
```

#### W-3. Launch in worktree

```bash
cd .runnel/worktrees/<name>
nohup node ${CLAUDE_PLUGIN_ROOT}/dist/runnel.js .runnel/runs/<name> > .runnel/runs/<name>/logs/runnel.log 2>&1 &
echo $! > .runnel/runs/<name>/runnel.pid
cd -
```

#### W-4. Report

Print:
- PID and log file path
- Worktree location: `.runnel/worktrees/<name>`
- Reminder: commits land on branch `runnel/<name>`, not on the current branch
- After runnel completes, integrate commits via cherry-pick or `/runnel:runnel-land`
- To clean up the worktree manually: `git worktree remove .runnel/worktrees/<name> && git branch -D runnel/<name>`

Skip to end (do NOT continue to Phase 1).

---

### Phase 1: Normal launch

1. Verify `.runnel/runs/<name>/manifest.json` exists
2. Read manifest.json and display the task list to the user
3. **Confirmation gate**:
   - If invoked directly by the user → ask for confirmation before launching
   - If invoked from `/runnel:runnel-create` (the user already confirmed) → skip confirmation and proceed immediately
4. Launch in background:

```bash
nohup node ${CLAUDE_PLUGIN_ROOT}/dist/runnel.js .runnel/runs/<name> > .runnel/runs/<name>/logs/runnel.log 2>&1 &
echo $! > .runnel/runs/<name>/runnel.pid
```

5. Report launch completion (PID, log file path)

## Notes

- If `status.json` already exists, inform the user this will be a re-run

## Reference

For runnel internals, error codes, and recovery procedures, consult `${CLAUDE_PLUGIN_ROOT}/docs/index.md` — it indexes:

- `execution-model.md` — per-task commits, verify-fix loop, VERDICT handling, context passing
- `review-phase.md` — multi-perspective review, merger, fix cycle, diff baseline
- `troubleshooting.md` — error codes, PID lifecycle, stop mechanism, directory structure

Use this when a user asks "why did X happen?" or "what does this error mean?" during skill execution, or when the skill itself encounters unexpected state.
