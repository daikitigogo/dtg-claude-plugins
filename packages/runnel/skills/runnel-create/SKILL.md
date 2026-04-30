---
name: runnel-create
description: |
  Generate manifest.json and task MDs based on config.json.
  Usage: /runnel:runnel-create {flow-type}
user-invocable: true
---

# /runnel:runnel-create

Generate a prompt set (manifest.json + task MDs) for the runner (`claude -p`), based on `.runnel/config.json`, into `.runnel/runs/{run-name}/`. The quality of task MDs directly determines execution quality.

## Steps

### 1. Determine flow-type and input

The argument may take one of three forms:

| Argument form | Interpretation |
|---------------|----------------|
| Flow-type keyword (`spec` / `design` / `impl` / `e2e`) | Use as flow-type. Continue to Step 3 for input. |
| Natural language describing the work | Infer flow-type from the text. Use the whole argument as input (skip Step 3). |
| Empty | Ask the user to pick a flow-type. |

Flow-type options:

| Flow type | Purpose |
|-----------|---------|
| `spec` | Requirements definition |
| `design` | Design |
| `impl` | Implementation (TDD) |
| `e2e` | E2E testing |

When flow-type inference is ambiguous, default to `impl`. The inference is surfaced in the Step 5 proposal so the user can correct it before approval.

### 2. Load config.json

Read `.runnel/config.json`. Error if it does not exist (tell the user to run `/runnel:runnel-init` first).

### 3. Determine input

Identify the source for task breakdown. If not specified in the argument, ask the user. Accepted inputs:

- GitHub Issue URL or number (e.g. `#42`)
- Local file path (e.g. `.runnel/runs/some-run-outputs/design.md`)
- Direct description

Fetching:
- Issue: fetch via `gh issue view {number} --json title,body`
- File: read via Read tool
- If referencing existing run artifacts, confirm the path

### 4. Evaluate input

Evaluate the input against the flow type.

- **spec**: A feature overview is sufficient.
- **design**: Requirements or spec output is sufficient.
- **impl**: Rough input is fine for small changes. However, if the input involves complex algorithms or a large number of files to modify, quality may suffer without a detailed design. If there is concern, suggest starting with the design flow instead.
- **e2e**: Sufficient if the target use cases are clear.

When in doubt, communicate the risk to the user and let them decide. If the user chooses to proceed, continue as-is.

### 5. Propose task breakdown and run name

**Run name**: choose a concise kebab-case name that represents the input content.

**Agent assignment**: determined by flow type.

| Flow | Task agent |
|------|------------|
| spec | `runnel:spec-writer` |
| design | `runnel:designer` |
| impl | `runnel:tdd` |
| e2e | `runnel:e2e-dev` |

**Task breakdown criteria**:

Each task prompt is executed non-interactively via `claude -p` — the agent cannot ask clarifying questions. Prompts must be unambiguous and self-contained, with all necessary context embedded.

*Intent*: Each task should be large enough to be meaningful work, small enough that a focused agent can complete it carefully without exhausting context. Too fine → trivial churn, wasted setup tokens, verify can't pass per task. Too coarse → context exhaustion, sloppy implementation, hard to review.

*Signals to split*:
- The description naturally says "and then X, and also Y" about unrelated concerns
- The parts can be reviewed as independent units of change
- One part blocks the other (dependency → ordered tasks)

*Signals to merge*:
- Changes are tightly coupled — one is broken without the other
- Splitting would force one task to reference another task's output
- Each half alone would be trivially small (a handful of lines)
- Tasks share the same `verify` target and can't pass verify independently

*Default*: when in doubt, lean toward fewer, larger tasks. One PR's worth of coherent work often fits in one task.

*Per-flow notes*:
- **spec**: 1 task per input. Splitting rarely makes sense.
- **design**: Minimize splitting. Backend/frontend separation is expected at the flow level, so within a single design run keep DB+API together and keep component designs together — splitting makes cross-referencing harder.
- **impl**: Depends on input detail.
  - Rough input (design-while-implementing): keep as one task to hold the full picture in context.
  - Detailed design already available (from a prior design run): split by component/module — each part can be implemented standalone.
  - If `verify` is configured, each task must be able to pass verify standalone.
- **e2e**: Split aggressively by use case group. Large single tasks have been observed to drop coverage to ~50% (the agent loses track).

**Schema authority:** `${CLAUDE_PLUGIN_ROOT}/schemas/manifest-schema.json` is the single source of truth for all field names, types, nesting, and constraints. If the user requests a change that violates the schema (adding fields that don't exist, wrong nesting, wrong types), explain the schema constraint and guide them to a valid alternative. Never generate a manifest that contradicts the schema.

**Reviewers** (only if review is needed):
- Expand from `config.reviewers[flow]`. Each suffix becomes `runnel:reviewer-{suffix}`.
- Show the expanded list in the proposal so the user can add/remove reviewers before approval.

**Per-run overrides**: The manifest inherits values from `config.json` (model, maxTurns, reviewers, etc.), but the user can override them for this run only — without changing `config.json`. For example, to run this specific manifest with `opus` instead of `sonnet`. When presenting the proposal, mention that these values come from config and can be adjusted for this run.

**Proposal format**:

```
Run name: {kebab-case-name}
Flow: {flow-type}                 <- append "(inferred)" when derived from natural-language argument
Input: {one-line input summary}   <- show only when input was derived from natural-language argument
Model: {model} (from config — change here for this run only)

Tasks:
  1. {task-id}: {one-line description}
  2. {task-id}: {one-line description}  [notify]
  ...

Reviewers (parallel):     <- only if review exists
  - runnel:reviewer-{suffix}
  - runnel:reviewer-{suffix}

[notify] is assigned to the last task by default. Adjust here if you want notifications at different points.
Config-derived values (model, maxTurns, reviewers) can be changed for this run without modifying config.json.

Ask the user for approval (or request changes). If the inferred flow-type is wrong, the user corrects it here and the proposal is regenerated.
```

### 6. Generate files after approval

Create `.runnel/runs/{run-name}/` directory with a `prompts/` subdirectory and generate the following.

#### manifest.json

**Schema validation**: Read `${CLAUDE_PLUGIN_ROOT}/schemas/manifest-schema.json` and verify the manifest against it — confirm all required fields exist, key names match, types are correct, nesting is valid, and no extra fields are present. Fix any discrepancy before writing.

Expansion rules from config.json:

| manifest field | Source |
|----------------|--------|
| `model` | `config.model.{flow}` |
| `notify` | `config.notify` (if present) |
| `tasks[].agent` | From agent assignment table |
| `tasks[].maxTurns` | `config.maxTurns.task` |
| `tasks[].verify` | `config.verify.{flow}` (if present) |
| `tasks[].notify` | `true` on last task only if `config.notify` exists (user can adjust at proposal time) |
| `review.maxTurns` | `config.maxTurns.review` |
| `review.reject.on` | `config.reject.{flow}.on` ?? `config.reject.default.on` |
| `review.reject.maxRetries` | `config.reject.{flow}.maxRetries` ?? `config.reject.default.maxRetries` |
| `review.reject.fix.agent` | Same as task agent |
| `review.reject.fix.maxTurns` | `config.maxTurns.fix` |
| `review.reviewers[]` | `config.reviewers[flow]` expanded as `runnel:reviewer-{suffix}` |

#### Task MDs

Filename: `prompts/task-{task-id}.md`

**Density target**: ~70-80 lines per task. If a task MD exceeds ~150 lines, it is almost certainly re-stating design-doc content — pull that content out and point to it via References instead. Re-statement inflates output tokens (slowing create) and creates two sources of truth that drift over time.

**Details — what belongs**:
- Task-specific scope (what is in this task vs. neighbouring tasks)
- Judgement calls and overrides not stated in the design doc
- Concrete values that are not in the design doc (default values, interim stubs, naming choices)
- Boundaries with adjacent tasks ("X is done in next task", "Y is reused from prior task")

**Details — what does NOT belong**:
- Code snippets already in the design doc (zod schemas, type definitions, prop interfaces, etc.)
- Behavioural specs already written in the design doc
- API contracts already in the API doc
- Step-by-step instructions extracted from the design doc

**References — primary reference must be marked**: list each source with its purpose. Mark the *primary* reference (the doc the agent treats as the contract) explicitly so the agent knows where to anchor its work.

```markdown
## References

**Primary**: `docs/path/design.md` §4.1 §4.2 — implement against these sections directly
- `docs/path/api.md` §POST /endpoint — request/response shape
- silo: `silo-tanstack-query` — query key conventions
```

If the input is a rough issue or hand-written description (no design doc), References may simply point back to the input source. The Read-before-start rule (enforced in agent skills) still applies — agents will Read whatever is listed.

**Template**:

```markdown
# {task-id}

## Objective
{What this task achieves. 1-3 lines.}

## Details
{Task-specific scope, judgement calls, concrete values not in the design doc. Bullet points.}

## Target files
{Files to create or modify. List if known, omit otherwise.}

## References
{Primary reference + supporting references. See "References — primary reference must be marked" above.}

## Notes
- Do not include commit instructions — runnel commits on your behalf as `runnel: {taskId}`.
```

#### Commit instructions — DO NOT include

Task prompts MUST NOT tell the agent to commit (no "please commit", no "use Conventional Commits",
no commit-message hints). Runnel stages and commits all changes as `runnel: {taskId}` after the
agent finishes. If the agent self-commits, runner's post-stage check sees no staged changes and
fails with `TASK_NO_CHANGES`.

Conventional Commits formatting is applied later when squash-merging the runnel branch into dev —
not at task-commit time.

### 7. Report completion and suggest run

Display the list of generated files, then ask a simple y/n question:

> Run now? (y/n)

- **y** → invoke `/runnel:runnel-run {run-name}` via the Skill tool (the user already confirmed here, so `/runnel:runnel-run` should skip its own confirmation)
- **n** → tell the user they can run later with `/runnel:runnel-run {run-name}` and finish

## manifest.json examples

### impl flow

```json
{
  "flow": "impl",
  "model": "sonnet",
  "notify": "terminal-notifier -message \"$1\"",
  "tasks": [
    {
      "id": "auth-hook",
      "prompt": "./prompts/task-auth-hook.md",
      "agent": "runnel:tdd",
      "maxTurns": 100,
      "verify": "pnpm typecheck && pnpm lint && pnpm test"
    },
    {
      "id": "user-api",
      "prompt": "./prompts/task-user-api.md",
      "agent": "runnel:tdd",
      "maxTurns": 100,
      "notify": true,
      "verify": "pnpm typecheck && pnpm lint && pnpm test"
    }
  ],
  "review": {
    "maxTurns": 50,
    "reject": {
      "on": ["critical", "high"],
      "maxRetries": 3,
      "fix": {
        "agent": "runnel:tdd",
        "maxTurns": 50
      }
    },
    "reviewers": [
      "runnel:reviewer-security",
      "runnel:reviewer-correctness",
      "runnel:reviewer-conventions"
    ]
  }
}
```

### design flow

```json
{
  "flow": "design",
  "model": "opus",
  "tasks": [
    {
      "id": "db-api-design",
      "prompt": "./prompts/task-db-api-design.md",
      "agent": "runnel:designer",
      "maxTurns": 100,
      "notify": true
    }
  ],
  "review": {
    "maxTurns": 50,
    "reject": {
      "on": ["critical", "high"],
      "maxRetries": 3,
      "fix": {
        "agent": "runnel:designer",
        "maxTurns": 50
      }
    },
    "reviewers": [
      "runnel:reviewer-consistency",
      "runnel:reviewer-completeness",
      "runnel:reviewer-conventions"
    ]
  }
}
```

### e2e flow

```json
{
  "flow": "e2e",
  "model": "sonnet",
  "tasks": [
    {
      "id": "auth-flows",
      "prompt": "./prompts/task-auth-flows.md",
      "agent": "runnel:e2e-dev",
      "maxTurns": 100
    },
    {
      "id": "payment-flows",
      "prompt": "./prompts/task-payment-flows.md",
      "agent": "runnel:e2e-dev",
      "maxTurns": 100,
      "notify": true
    }
  ],
  "review": {
    "maxTurns": 50,
    "reject": {
      "on": ["critical", "high"],
      "maxRetries": 3,
      "fix": {
        "agent": "runnel:e2e-dev",
        "maxTurns": 50
      }
    },
    "reviewers": [
      "runnel:reviewer-coverage",
      "runnel:reviewer-reliability",
      "runnel:reviewer-conventions"
    ]
  }
}
```

## Notes

- If run-name already exists, confirm with the user before overwriting
- Task MDs must contain enough context — the executing agent works solely from the MD
- The generated manifest must include all required fields. See the schema for the full list.

## Reference

For runnel internals, error codes, and recovery procedures, consult `${CLAUDE_PLUGIN_ROOT}/docs/index.md` — it indexes:

- `execution-model.md` — per-task commits, verify-fix loop, VERDICT handling, context passing
- `review-phase.md` — multi-perspective review, merger, fix cycle, diff baseline
- `troubleshooting.md` — error codes, PID lifecycle, stop mechanism, directory structure

Use this when a user asks "why did X happen?" or "what does this error mean?" during skill execution, or when the skill itself encounters unexpected state.
