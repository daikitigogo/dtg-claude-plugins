# runnel

A task orchestrator for Claude Code that automates agent execution with built-in quality assurance loops.

## Design Philosophy

Claude Code agents are powerful — but running multi-step workflows inside a single conversation leads to context exhaustion and instruction drift.

runnel solves this with a clear separation: **"Control on the system side, work on the agent side."** A Node.js process handles loop control, task sequencing, and state management, while each step is delegated to a fresh agent via `claude -p`. Agents always operate with a clean context; the program guarantees reliable control flow.

Each development phase — requirements (spec), architecture (design), implementation (impl), and end-to-end testing (e2e) — is an independent flow with its own quality assurance cycle:

1. **Task execution** — Sequential tasks, each committed independently, with context summaries passed forward
2. **Verify-fix loop** — Automated verification (tests, lint, typecheck) with self-healing retries
3. **Multi-perspective review** — Parallel reviewer agents evaluate the diff; a merger consolidates findings into a verdict
4. **Review-fix loop** — If critical issues are found, the fix agent addresses them and the review repeats

This "execute → verify → review → fix" cycle runs per flow, not as a single end-to-end pipeline. You choose which phase to automate, when.

## How It Works

```
/runnel:runnel-init          Generate .runnel/config.json for your project
        │
        ▼
/runnel:runnel-create impl   Generate manifest.json + task prompts
        │
        ▼
/runnel:runnel-run           Launch orchestration in background
        │
        ├─ Task 1 ──► claude -p (agent) ──► git commit
        │     └─ verify fail? ──► fix agent ──► re-verify (up to 3×)
        │
        ├─ Task 2 ──► claude -p (agent) ──► git commit
        │     └─ (context from Task 1 passed forward)
        │
        ├─ ...
        │
        └─ Review phase
              ├─ Reviewer agents run in parallel
              ├─ Merger consolidates findings ──► verdict
              └─ Reject? ──► fix agent ──► re-review (configurable retries)
        │
        ▼
/runnel:runnel-land          Squash runnel commits + land results
```

## Quick Start

### 1. Install

```
/plugin marketplace add daikitigogo/dtg-claude-plugins
/plugin install runnel
```

### 2. Initialize

Run `/runnel:runnel-init` in your project. This detects your tooling and generates `.runnel/config.json`.

### 3. Create a flow

```
/runnel:runnel-create impl
```

This generates a manifest with task prompts under `.runnel/runs/{name}/`. Edit the generated task prompts to describe what you want built.

### 4. Run

```
/runnel:runnel-run {name}
```

The orchestrator runs in the background. Each task spawns a fresh agent, commits its changes, and passes context to the next task.

### 5. Monitor and land

```
/runnel:runnel-status {name}   # Check progress
/runnel:runnel-stop {name}     # Graceful stop if needed
/runnel:runnel-land {name}     # Land results and clean up
```

## Flows

Each flow targets a specific development phase. Flows are independent — run them separately as needed.

| Flow | Task Agent | Use Case |
|------|-----------|----------|
| `spec` | `spec-writer` | Requirements are vague and need structuring |
| `design` | `designer` | Specs exist but architecture/contracts are needed |
| `impl` | `tdd` | Writing code test-first based on a design |
| `e2e` | `e2e-dev` | Creating E2E tests from use case specifications |

## Skills

| Skill | Description |
|-------|-------------|
| `/runnel:runnel-init` | Detect project environment and generate `.runnel/config.json` |
| `/runnel:runnel-create {flow}` | Generate manifest and task prompts for a flow |
| `/runnel:runnel-run [name]` | Launch orchestration in the background |
| `/runnel:runnel-status [name]` | Show execution progress and metrics |
| `/runnel:runnel-stop [name]` | Request graceful stop |
| `/runnel:runnel-land [name]` | Squash runnel commits, move artifacts to permanent locations (spec/design), and clean up the run directory |
| `/runnel:runnel-review` | Ad-hoc review of a diff, file, or inline text (no full flow needed) |
| `/runnel:runnel-trace [run] [task]` | Trace a run by reading the Claude session logs referenced in `status.json` (summary / tools / full) |
| `/runnel:runnel-help` | Ask questions about runnel (execution model, troubleshooting, etc.) |

## Agents

Agents are selected automatically based on flow type — no manual configuration needed.

**Task agents** execute the primary work for each flow:

| Agent | Role |
|-------|------|
| `spec-writer` | Transforms vague requests into structured specifications |
| `designer` | Produces TDD-ready designs (schemas, APIs, components) |
| `tdd` | Writes code test-first, targeting 80%+ coverage |
| `e2e-dev` | Creates E2E tests from use cases, runs them, self-heals on failure |

**Reviewer agents** evaluate quality from different perspectives:

| Agent | Focus |
|-------|-------|
| `reviewer-security` | Injection, auth, data exposure, input validation |
| `reviewer-correctness` | Logic bugs, edge cases, error handling |
| `reviewer-performance` | N+1 queries, unnecessary recomputation, async I/O |
| `reviewer-completeness` | Coverage gaps relative to requirements |
| `reviewer-maintainability` | Coupling, cohesion, complexity |
| `reviewer-conventions` | Adherence to project conventions and linter configs |
| `reviewer-testability` | Test coverage and test quality |
| `reviewer-context` | Alignment with existing code and impact on callers |
| `reviewer-diff-quality` | Change minimality and unrelated change contamination |
| `reviewer-consistency` | Terminology, naming, and ID scheme consistency |
| `reviewer-clarity` | Specification ambiguity and acceptance criteria |
| `reviewer-coverage` | E2E use case coverage and error-case coverage |
| `reviewer-reliability` | Flaky test causes and timing dependencies |
| `reviewer-feasibility` | Implementability and estimation risks |

The `review-merger` agent consolidates all reviewer findings into a single verdict and action plan.

Which reviewers run for each flow is configured in `config.json` — see Configuration below.

## Configuration

`.runnel/config.json` is the single source of truth. Generate it with `/runnel:runnel-init`.

```jsonc
{
  // Path to an executable for notifications (optional).
  // The notification message is passed as the first argument ($1).
  "notify": "~/bin/runnel-notify",

  // Max turns per agent invocation
  "maxTurns": {
    "task": 100,
    "review": 50,
    "fix": 50
  },

  // Model per flow type
  "model": {
    "spec": "opus",
    "design": "opus",
    "impl": "sonnet",
    "e2e": "sonnet"
  },

  // When to reject and retry
  "reject": {
    "default": {
      "on": ["critical", "high"],
      "maxRetries": 3
    }
  },

  // Reviewer perspectives per flow
  "reviewers": {
    "spec": ["clarity", "completeness", "consistency", "conventions"],
    "design": ["completeness", "consistency", "feasibility", "conventions"],
    "impl": ["security", "correctness", "performance", "conventions", "testability", "maintainability", "diff-quality", "context"],
    "e2e": ["diff-quality", "context", "coverage", "reliability", "conventions"]
  },

  // Verification commands per flow (optional)
  "verify": {
    "impl": "pnpm typecheck && pnpm lint && pnpm test"
  }
}
```

For detailed documentation on execution model, verify-fix loop, review phase, and troubleshooting, use `/runnel:runnel-help` or browse the [docs/](docs/) directory directly.

## Requirements

- [Claude Code](https://docs.anthropic.com/en/docs/claude-code) CLI
- Node.js >= 20

## License

[MIT](../../LICENSE)

## Contributing

See [CONTRIBUTING.md](../../CONTRIBUTING.md) for details.
