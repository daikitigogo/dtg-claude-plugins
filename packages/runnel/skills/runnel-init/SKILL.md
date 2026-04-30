---
name: runnel-init
description: |
  Investigate the codebase and generate an optimal .runnel/config.json for the project.
  Usage: /runnel:runnel-init
user-invocable: true
---

# /runnel:runnel-init

Investigate the project to detect available tooling, then generate `.runnel/config.json` — the runnel configuration for this project.

## Steps

### 1. Check existing config

Check if `.runnel/config.json` already exists.

- If it exists, read it and warn the user that the proposal will replace the existing config.
- If `.runnel/` directory does not exist, it will be created in step 4.

### 2. Detect project environment

Scan the project for tooling relevant to the `verify` command. Use Glob and Read to check:

| Category | Files / signals to check |
|----------|-------------------------|
| Build / package | `package.json`, `pnpm-lock.yaml`, `yarn.lock`, `Cargo.toml`, `go.mod`, `pyproject.toml`, `Gemfile`, `build.gradle*`, `pom.xml` |
| Type check | `tsconfig.json` (tsc), `mypy.ini` or `pyproject.toml` [mypy] (mypy), `go.mod` (go vet) |
| Lint | `eslint.config.*`, `.eslintrc*`, `biome.json`, `ruff.toml` or `pyproject.toml` [ruff] (ruff), `.golangci.yml` (golangci-lint), `Cargo.toml` (cargo clippy), `.rubocop.yml` (rubocop) |
| Test | `vitest.config.*`, `jest.config.*`, `pytest.ini` or `pyproject.toml` [pytest] (pytest), `go.mod` (go test), `Cargo.toml` (cargo test), `.rspec` (rspec) |

For JS/TS projects, also read `package.json` scripts to discover available commands (e.g. `typecheck`, `lint`, `test`) — prefer script names over raw tool invocations.

### 3. Interactive config walkthrough

Walk the user through each config field one at a time, like `npm init`.

**Schema authority:** `${CLAUDE_PLUGIN_ROOT}/schemas/config-schema.json` is the single source of truth for all field names, types, nesting, and constraints. If the user proposes a structure that violates the schema (wrong keys, wrong nesting, wrong types), explain the schema constraint and guide them to a valid alternative. Never accept or generate JSON that contradicts the schema.

Refer to `${CLAUDE_PLUGIN_ROOT}/schemas/config-schema.json` for field definitions.

#### 3.1 `notify`

Optional path to an executable script invoked on notifications. The message is passed as the first argument (`$1`). Default: omit (disabled).

**Path rules:**
- Inside the project: use a relative path from the project root (e.g. `.runnel/notify.sh`).
- Outside the project: use `~` for the home directory (e.g. `~/.claude/notify.sh`).
- **Do not hard-code absolute paths** (e.g. `/home/alice/...`) — they break on other machines.
- Environment variables like `$HOME` are **not** expanded; use `~` instead.

```json
// omitted by default — example if enabled:
"notify": ".runnel/notify.sh"
```

**→ Wait for user response before continuing.**

#### 3.2 `maxTurns`

Safety guard against infinite loops. Keys are execution roles: `task`, `review`, `fix`. Default:

```json
"maxTurns": { "task": 100, "review": 50, "fix": 50 }
```

**→ Wait for user response before continuing.**

#### 3.3 `model`

Claude model per **flow type** (not per role). Keys are `spec`, `design`, `impl`, `e2e`. Default:

```json
"model": { "spec": "sonnet", "design": "sonnet", "impl": "sonnet", "e2e": "sonnet" }
```

Mention `"opus"` as an option for planning-heavy flows (`spec`, `design`).

**→ Wait for user response before continuing.**

#### 3.4 `reject`

Review rejection criteria. Must be wrapped in a `default` key; flow-specific overrides can be added as sibling keys. Default:

```json
"reject": { "default": { "on": ["critical", "high"], "maxRetries": 3 } }
```

Explain severity levels (`critical`, `high`, `medium`, `low`) and when flow-specific overrides (e.g. stricter for `impl`) are useful.

**→ Wait for user response before continuing.**

#### 3.5 `verify`

Verification commands keyed by **flow type**. Propose commands from tools detected in step 2. Most projects only need `impl`. Default pattern:

```json
"verify": { "impl": "<typecheck> && <lint> && <test>" }
```

Language examples:
- JS/TS: `"pnpm typecheck && pnpm lint && pnpm test"`
- Python: `"mypy . && ruff check . && pytest"`
- Go: `"go vet ./... && golangci-lint run && go test ./..."`
- Rust: `"cargo check && cargo clippy -- -D warnings && cargo test"`

**→ Wait for user response before continuing.**

#### 3.6 `reviewers`

Reviewer agent suffixes keyed by **flow type**: `spec`, `design`, `impl`, `e2e`. Walk through each flow.

**How to present reviewers**: Read agent MDs under `${CLAUDE_PLUGIN_ROOT}/agents/` and use the `flows` frontmatter field to determine which flow each reviewer is suited for. Display reviewers grouped by their applicable flows so the user can see which ones are relevant.

Display format example:

```
Available reviewers by flow:

  spec:   clarity, completeness, consistency
  design: completeness, consistency, feasibility
  impl:   context, conventions, correctness, diff-quality, maintainability, performance, security, testability
  e2e:    context, conventions, correctness, coverage, reliability
```

Then propose a default set per flow and let the user adjust.

```json
"reviewers": { "spec": [...], "design": [...], "impl": [...], "e2e": [...] }
```

- **`conventions` vs `context`**: these can conflict when existing code violates project rules. Check `.claude/rules/` and `CLAUDE.md` — if coding conventions are well-documented, prefer `conventions` and omit `context`. If rules are thin, prefer `context`. Explain the trade-off and let the user decide.

**→ Wait for user response before continuing.**

#### 3.7 `branchPolicy`

Branches on which runnel must not be launched directly. `runnel-run`'s precheck prompts the user to switch branches or use a worktree when the current branch matches. Optional — omit to disable the protected-branch check.

**How to propose defaults**: detect candidates before asking the user:

- `git symbolic-ref refs/remotes/origin/HEAD` — the remote default branch (typically `main` or `master`).
- `git branch -a` — look for long-lived branches like `dev`, `develop`, `staging`, `release/*`.

Show the detection result and a proposed default, then let the user edit or approve.

```json
// typical default when both main and dev exist
"branchPolicy": { "protected": ["main", "dev"] }
```

**→ Wait for user response before continuing.**

#### 3.8 `worktree`

Worktree policy for `runnel-run`. Optional — omit to use `"ask"` behavior.

- `"always"` — every launch runs in an isolated worktree. Use when branch hygiene matters more than launch speed.
- `"none"` — worktree is proposed only when structurally required (dirty tree, another active run, protected branch). Fastest default for solo projects.
- `"ask"` — same as `"none"`, plus a confirmation prompt even on clean state. Default.

```json
"worktree": "ask"
```

**→ Wait for user response before continuing.**

#### 3.9 Final review

After all fields are confirmed, assemble the complete JSON and show it for final review, then proceed to step 4.

### 4. Generate config after approval

1. Create `.runnel/` directory if it does not exist
2. **Schema validation**: Read `${CLAUDE_PLUGIN_ROOT}/schemas/config-schema.json` and verify the final JSON against it — confirm all required fields exist, key names match, types are correct, and nesting is valid. Fix any discrepancy before writing.
3. Write `.runnel/config.json` with the validated config
4. Write `.runnel/.gitignore` (create if missing; leave untouched if it already exists)

   Runnel commits task outputs per-task so that reviews run against `git diff`.
   Per-run state (prompts, logs, status, context handoff files) lives under
   `runs/<name>/` and is noisy — ignore it. Per-task deliverables live under
   `runs/<name>-outputs/` (a sibling of the run dir, not a child) and **must**
   be tracked so that spec/design-style flows produce a visible diff for their
   review step. The sibling layout lets worktree mode keep `runs/<name>/` as a
   single symlink to the original tree while `runs/<name>-outputs/` is a real
   directory inside the worktree (so deliverables are tracked by the worktree's
   git).

   Write this content:

   ```gitignore
   # Managed by /runnel:runnel-init — ignore per-run state, track per-task deliverables

   # Per-run state under runs/<name>/ is runtime artifacts (logs, status, prompts, etc.).
   runs/*/

   # Per-task deliverables under runs/<name>-outputs/ must be tracked for review.
   !runs/*-outputs/

   worktrees/
   ```

5. **Commit gate**: Before suggesting the next step, prompt the user to commit the generated files so that subsequent `runnel-run` worktrees start clean.

   - List the files just written (`.runnel/config.json`, `.runnel/.gitignore`, and `.runnel/notify.sh` if present) and ask: "Commit these now?"
   - **Yes** → stage those files and create a commit with message `chore(runnel): initialize config`.
   - **No** → stop here and tell the user: "Commit or stash `.runnel/` before running `/runnel:runnel-create` or `/runnel:runnel-run`. Otherwise the worktree will be dirty on launch."

   Rationale: `runnel-run`'s worktree mode creates `.runnel/worktrees/<name>/.runnel/` inside the worktree. If the init artifacts (especially `.runnel/.gitignore`) are not yet committed, HEAD has no gitignore and the worktree reports dirty immediately.

   Note: do **not** inspect `branchPolicy` here. Init artifacts are project config; let the project's normal commit workflow apply. Protected-branch enforcement belongs to `runnel-run`.

6. Report what was generated and suggest a next step (`/runnel:runnel-create {suggested-flow}`)

## Notes

- The generated config must include all required fields. See the schema for the full list.

## Reference

For runnel internals, error codes, and recovery procedures, consult `${CLAUDE_PLUGIN_ROOT}/docs/index.md` — it indexes:

- `execution-model.md` — per-task commits, verify-fix loop, VERDICT handling, context passing
- `review-phase.md` — multi-perspective review, merger, fix cycle, diff baseline
- `troubleshooting.md` — error codes, PID lifecycle, stop mechanism, directory structure

Use this when a user asks "why did X happen?" or "what does this error mean?" during skill execution, or when the skill itself encounters unexpected state.
