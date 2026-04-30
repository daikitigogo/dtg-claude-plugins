# Architecture Overview — runnel/src Refactoring

## 1. Proposed Directory Structure

```
src/
├── index.ts                  — Entry point: CLI arg parsing, orchestration
├── types.ts                  — All shared type definitions (unchanged)
│
├── infra/                    — Infrastructure layer (no business logic)
│   ├── logger.ts             — log(), RunnelError, die()
│   ├── notify.ts             — Notification dispatch (config.notify.command)
│   ├── git.ts                — All git operations (add, commit, diff, rev-parse, hasStagedChanges)
│   ├── claude.ts             — Claude CLI spawning (runClaude + option building)
│   ├── fs.ts                 — Atomic file writes, file reading helpers
│   └── process.ts            — expandTilde, shell command execution (verify commands)
│
├── config/                   — Configuration layer
│   ├── loader.ts             — loadConfig, deepMerge
│   └── resolver.ts           — Agent/knowledge path resolution
│
├── status/                   — Run status management
│   └── status.ts             — status.json CRUD (init, read, write, getTask, setTask, etc.)
│
├── task/                     — Task execution domain
│   └── runner.ts             — runTask: prompt loading → claude execution → commit → verify loop
│
└── review/                   — Review domain
    ├── runner.ts             — runReview: retry loop orchestration
    ├── perspective.ts        — runReviewPerspectives: per-perspective execution
    ├── merge.ts              — buildMergePrompt + merge execution
    ├── verdict.ts            — parseVerdict, shouldReject, handleVerdict
    └── fix.ts                — runFixAndCommit: fix agent invocation + commit
```

**Rationale:**

- **`infra/`** isolates all external process interactions (git, claude, filesystem, shell). These are the most testable-via-mock boundaries and the most likely to change independently.
- **`config/`** is separated because config loading is a one-time startup concern, not runtime orchestration.
- **`status/`** owns the status.json lifecycle. It depends only on `infra/fs` — no business logic leaks in.
- **`task/`** and **`review/`** are the two business domains. `review/` is split into 5 focused modules to break up the current 275-line monolith.
- **`types.ts`** stays at root because every layer imports from it.

## 2. Module Responsibilities

### Root

| Module | Responsibility |
|--------|---------------|
| `index.ts` | CLI entry point. Parses argv, loads manifest/config, initializes status, calls `executeTasks` then `executeReview`. Handles top-level error boundary. |
| `types.ts` | All shared type definitions: Manifest, Task, Review, RunStatus, Config, RunContext. Pure data — no logic. |

### infra/

| Module | Responsibility |
|--------|---------------|
| `logger.ts` | Timestamped logging (`log`), `RunnelError` class, and `die()` helper. The only module that writes to stdout/stderr. |
| `notify.ts` | Sends notifications via the configured external command. Handles command existence checks and error swallowing. |
| `git.ts` | All git CLI interactions: `add`, `commit`, `diff`, `revParseHead`, `hasStagedChanges`. Single source of truth for git operations — no other module spawns git. |
| `claude.ts` | Builds Claude CLI argument arrays, spawns the claude process, writes output to log files. Delegates path resolution to `config/resolver`. |
| `fs.ts` | Atomic file writes (temp + rename pattern), typed JSON read/write helpers. Used by `status/` and other modules needing safe file I/O. |
| `process.ts` | Shell utilities: `expandTilde`, `runShellCommand` (for verify commands). Wraps `spawnSync` for non-git, non-claude shell interactions. |

### config/

| Module | Responsibility |
|--------|---------------|
| `loader.ts` | Loads and merges plugin-level and project-level `config.json` files using deep merge. Returns a fully resolved `Config` object. |
| `resolver.ts` | Resolves agent and knowledge file paths by searching candidate directories (project → plugin → home). Pure path resolution with existence checks. |

### status/

| Module | Responsibility |
|--------|---------------|
| `status.ts` | CRUD operations for `status.json`: init, read, write, get/set task status, get/set review status, check stop request. Uses `infra/fs` for atomic writes. |

### task/

| Module | Responsibility |
|--------|---------------|
| `runner.ts` | Executes a single task: reads prompt file, invokes Claude, commits changes, runs verify loop with retry. Coordinates `infra/claude`, `infra/git`, and `infra/process`. |

### review/

| Module | Responsibility |
|--------|---------------|
| `runner.ts` | Top-level review orchestration: retry loop, stop-request checks, diff computation, delegates to perspective/merge/verdict/fix modules. |
| `perspective.ts` | Runs each review perspective: reads perspective prompt files, appends diff, invokes Claude for each perspective. |
| `merge.ts` | Builds the merge prompt from multiple perspective logs and invokes Claude to consolidate them into a single verdict. |
| `verdict.ts` | Parses the PASS/FAIL verdict line, extracts severities, determines whether to reject based on configured severity thresholds. Pure logic — no I/O. |
| `fix.ts` | Invokes the fix agent with the review findings, then commits the resulting changes. |

## 3. Dependency Graph

```
                    ┌──────────┐
                    │ index.ts │
                    └────┬─────┘
                         │
              ┌──────────┼──────────┐
              ▼          ▼          ▼
         ┌────────┐ ┌────────┐ ┌────────┐
         │ config │ │  task  │ │ review │
         └───┬────┘ └───┬────┘ └───┬────┘
             │          │          │
             ▼          ▼          ▼
         ┌─────────────────────────────┐
         │           infra             │
         └──────────────┬──────────────┘
                        ▼
                  ┌──────────┐
                  │ types.ts │
                  └──────────┘
```

### Allowed dependency directions (strict layering)

```
Layer 0 (bottom):  types.ts         — depends on nothing
Layer 1:           infra/*           — depends on types only
Layer 2:           config/*, status/ — depends on infra + types
Layer 3:           task/, review/    — depends on config, status, infra, types
Layer 4 (top):     index.ts          — depends on everything below
```

### Detailed module-level dependencies

| Module | Imports from |
|--------|-------------|
| `types.ts` | (none) |
| `infra/logger.ts` | (none) |
| `infra/notify.ts` | `types` |
| `infra/git.ts` | `infra/logger` |
| `infra/fs.ts` | (none) |
| `infra/claude.ts` | `config/resolver`, `infra/logger`, `types` |
| `infra/process.ts` | (none) |
| `config/loader.ts` | `types`, `infra/logger` |
| `config/resolver.ts` | `infra/logger` |
| `status/status.ts` | `types`, `infra/fs` |
| `task/runner.ts` | `types`, `infra/claude`, `infra/git`, `infra/process`, `infra/logger` |
| `review/perspective.ts` | `types`, `infra/claude`, `infra/logger` |
| `review/merge.ts` | `infra/claude`, `infra/fs` |
| `review/verdict.ts` | `types`, `infra/logger` |
| `review/fix.ts` | `types`, `infra/claude`, `infra/git`, `infra/logger` |
| `review/runner.ts` | `types`, `infra/git`, `infra/logger`, `status/status`, `review/perspective`, `review/merge`, `review/verdict`, `review/fix` |
| `index.ts` | `config/loader`, `status/status`, `task/runner`, `review/runner`, `types`, `infra/logger`, `infra/notify`, `infra/git` |

### Forbidden dependencies (enforced by `import/no-cycle` + convention)

- `infra/*` must NOT import from `config/`, `status/`, `task/`, `review/`
- `config/*` must NOT import from `status/`, `task/`, `review/`
- `status/*` must NOT import from `task/`, `review/`
- `task/*` must NOT import from `review/*`
- `review/*` must NOT import from `task/*`

**Exception:** `infra/claude.ts` imports `config/resolver.ts` — this is a pragmatic cross-layer dependency because argument building requires path resolution. Alternative: pass resolved paths as arguments (purer but more boilerplate).

## 4. Migration Mapping

| Current location | Lines | New location | Notes |
|-----------------|-------|-------------|-------|
| `types.ts` (all) | 1-90 | `types.ts` | Unchanged — stays at root |
| `utils.ts` → `RunnelError`, `log`, `die` | 1-20 | `infra/logger.ts` | Core logging and error primitives |
| `utils.ts` → `expandTilde` | 22-27 | `infra/process.ts` | Shell/path utility |
| `utils.ts` → `notify` | 29-46 | `infra/notify.ts` | Own module — distinct concern from logging |
| `config.ts` → `deepMerge`, `loadConfig` | 1-51 | `config/loader.ts` | Direct move |
| `resolver.ts` (all) | 1-38 | `config/resolver.ts` | Direct move |
| `status.ts` → `atomicWrite` | 10-14 | `infra/fs.ts` | Generic file utility extracted |
| `status.ts` → remaining | 16-83 | `status/status.ts` | Uses `infra/fs.atomicWrite` |
| `executor.ts` → `RunClaudeOptions`, `runClaude` | 10-53 | `infra/claude.ts` | Claude process spawning |
| `executor.ts` → `gitAdd`, `gitHasStagedChanges`, `gitCommit` | 55-68 | `infra/git.ts` | Centralized git ops |
| `executor.ts` → `runVerifyCommand` | 70-80 | `infra/process.ts` | Shell command execution |
| `executor.ts` → `runTask` | 82-157 | `task/runner.ts` | Task orchestration |
| `review.ts` → `gitDiff`, `gitRevParseHead`, `gitAdd`, `gitHasStagedChanges`, `gitCommit` | 9-39 | `infra/git.ts` | Deduplicated — currently duplicated across executor.ts and review.ts |
| `review.ts` → `buildMergePrompt` | 41-59 | `review/merge.ts` | Merge prompt construction |
| `review.ts` → `parseVerdict`, `shouldReject` | 62-87 | `review/verdict.ts` | Pure verdict logic |
| `review.ts` → `extractReviewConfig` | 98-107 | `review/runner.ts` | Config extraction stays with the runner |
| `review.ts` → `runReviewPerspectives` | 109-146 | `review/perspective.ts` | Per-perspective execution |
| `review.ts` → `runFixAndCommit` | 148-174 | `review/fix.ts` | Fix agent invocation |
| `review.ts` → `handleVerdict` | 178-214 | `review/verdict.ts` | Verdict decision logic |
| `review.ts` → `runSingleReview` | 216-241 | `review/runner.ts` | Inline into retry loop |
| `review.ts` → `runReview` | 243-274 | `review/runner.ts` | Top-level review orchestration |
| `index.ts` → `getGitHead` | 25-31 | `infra/git.ts` | Moved to centralized git module |
| `index.ts` → `getPluginDir` | 20-23 | `index.ts` | Stays — entry-point concern |
| `index.ts` → `executeTasks`, `executeReview`, `main` | 33-157 | `index.ts` | Stays — top-level orchestration |

## 5. Design Principles

### P1: Strict layered architecture

Dependencies flow downward only: `index → domain → infra → types`. No upward or lateral cross-domain imports. Enforced by `import/no-cycle` lint rule and code review convention.

### P2: Single Responsibility per module

Each file owns exactly one concern. If a module's description requires "and", it should be split. Target: every file under 100 lines (enforced by `max-lines-per-function`).

### P3: Infrastructure monopoly

All external process interactions (git, claude, filesystem, shell) go through `infra/` modules. Domain modules (`task/`, `review/`) never call `spawnSync` or `writeFileSync` directly. This makes domain logic testable without process mocks.

### P4: No git duplication

The current codebase has `gitAdd`, `gitHasStagedChanges`, `gitCommit` duplicated in both `executor.ts` and `review.ts`. The new structure centralizes all git operations in `infra/git.ts`. One definition, one place to change.

### P5: Pure logic modules where possible

`review/verdict.ts` is pure: it takes strings in and returns structured data out. No I/O, no side effects. This pattern should be preferred wherever business logic can be separated from I/O.

### P6: Configuration as resolved values, not file paths

Domain modules receive resolved configuration objects (e.g., `RunContext`, `ReviewConfig`), never raw file paths that require further resolution. Path resolution happens once at startup or in `config/` layer.

### P7: Respect lint constraints as architecture guardrails

- `max-lines-per-function: 100` — prevents god-functions
- `max-params: 4` — forces use of option objects for complex functions
- `max-depth: 4` — prevents deeply nested control flow
- `import/no-cycle` — prevents circular dependencies
- `noExcessiveCognitiveComplexity: 15` — keeps functions comprehensible

These are not just style rules — they are architectural invariants that keep the codebase modular.

### P8: Zero new dependencies

The bundle must remain dependency-free. All modules use only Node.js built-ins (`child_process`, `fs`, `path`, `os`, `url`).

## 6. Estimated Line Counts (Post-Refactor)

| Module | Est. lines | Current source |
|--------|-----------|----------------|
| `index.ts` | ~80 | index.ts (trimmed) |
| `types.ts` | ~90 | types.ts (unchanged) |
| `infra/logger.ts` | ~20 | utils.ts subset |
| `infra/notify.ts` | ~20 | utils.ts subset |
| `infra/git.ts` | ~50 | executor.ts + review.ts (deduplicated) |
| `infra/claude.ts` | ~50 | executor.ts subset |
| `infra/fs.ts` | ~15 | status.ts subset |
| `infra/process.ts` | ~20 | executor.ts + utils.ts subset |
| `config/loader.ts` | ~50 | config.ts |
| `config/resolver.ts` | ~35 | resolver.ts |
| `status/status.ts` | ~70 | status.ts (uses infra/fs) |
| `task/runner.ts` | ~75 | executor.ts subset |
| `review/runner.ts` | ~60 | review.ts (orchestration) |
| `review/perspective.ts` | ~40 | review.ts subset |
| `review/merge.ts` | ~35 | review.ts subset |
| `review/verdict.ts` | ~45 | review.ts subset |
| `review/fix.ts` | ~30 | review.ts subset |
| **Total** | **~785** | **~900 (current)** |

All files stay well under 100 lines. Total line count decreases due to deduplication of git operations.
