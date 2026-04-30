# silo

A Claude Code plugin for creating atomic, project-scoped knowledge skills that Claude auto-consults during relevant tasks.

## What is a Silo?

A **silo** is a SKILL.md file that teaches Claude best practices for a specific topic — React, SQL migrations, accessibility, or any domain where expert judgment matters. Unlike general documentation, silos are:

- **Atomic** — one topic per silo, no mixing (e.g., pure React — never React + Next.js)
- **Auto-consulted** — Claude references them automatically based on context, not on user command
- **Project-scoped** — stored in your project at `.claude/skills/silo-{topic}/SKILL.md`

Silos capture the kind of knowledge that sits between "an LLM already knows this" and "a linter catches this" — the judgment calls, subtle gotchas, and best practices that experienced developers carry in their heads.

## Skills

| Skill | Description |
|-------|-------------|
| `/silo:silo-create` | Interactive single-silo creation with guided curation |
| `/silo:silo-bulk-create` | Batch creation from a topic list, with parallel subagent dispatch |
| `/silo:silo-concepts` | Canonical rulebook — definitions, format rules, and anti-patterns |

## How It Works

### Single creation (`/silo:silo-create`)

An interactive workflow where the skill proposes and the user curates:

1. **Topic declaration** — specify the topic; skill confirms atomicity and identifies neighboring topics to exclude
2. **Candidate proposal** — skill proposes 15–25 best-practice items, classified by knowledge type
3. **Curation** — pick, drop, modify, or add items; skill enforces the atomicity boundary
4. **Body writing** — skill writes dense reference content (~30–80 tokens per item)
5. **Description & pre-flight** — generates the auto-consultation trigger description and runs verification checks
6. **File write** — saves to `.claude/skills/silo-{topic}/SKILL.md`

### Batch creation (`/silo:silo-bulk-create`)

For creating multiple silos at once from a pre-decided topic list:

1. Provide your topic list
2. Skill reviews topics for atomicity, overlap, and naming
3. Single batch approval of all silo skeletons
4. Parallel subagent dispatch (up to 6 at a time) writes all silo bodies
5. Verification pass checks every generated silo

### The rulebook (`/silo:silo-concepts`)

The canonical reference for what makes a good silo. Both creation skills load this before starting. Covers:

- **Candidate classification** — what to include vs. exclude (baseline LLM knowledge, linter-caught rules, judgment knowledge)
- **Atomicity boundary** — how to decide when a topic needs splitting
- **Body format** — dense prose, ~30–80 tokens per item, code fragments only for syntax traps
- **Description template** — two-part structure (scope + exclusion, keyword-dense covers) optimized for rules-based routing
- **Anti-patterns** — monolithic silos, tutorial prose, codebase-dependent content

## Quick Start

### 1. Install

```
/plugin marketplace add daikitigogo/dtg-claude-plugins
/plugin install silo
```

### 2. Discover what to silo-ize

Ask Claude to analyze your project and suggest topics:

```
/silo:silo-concepts What knowledge should be silo-ized for this project?
```

### 3. Discuss and refine

Review the proposals with Claude. Decide which topics are worth capturing, refine boundaries, and finalize your topic list.

### 4. Create silos

Create all silos at once from your finalized list:

```
/silo:silo-bulk-create
```

Or create a single silo interactively:

```
/silo:silo-create
```

### Result

```
your-project/
└── .claude/
    └── skills/
        ├── silo-react/
        │   └── SKILL.md
        ├── silo-sql-migrations/
        │   └── SKILL.md
        └── silo-accessibility/
            └── SKILL.md
```

The best time to set up silos is at the start of a project, giving Claude domain expertise from day one.

## Enabling auto-consultation

Silos are listed in Claude's system-reminder but do **not** auto-fire from the `description` alone — the model will not invoke the Skill tool on a silo unless a project instruction tells it to. To have Claude load silos automatically when working on relevant code, add a single line to your project's `CLAUDE.md` (or `.claude/rules/` if you prefer modular rules):

```markdown
Check `.claude/skills/silo-*` and load any relevant knowledge skills via the Skill tool.
```

This one-liner is enough — it was verified to reliably trigger Skill tool invocation for matching silos, without any frontmatter or language-specific wording. See [docs/claude-cli-specs.md](../../docs/claude-cli-specs.md#description-only-auto-fire-experiment-issue-195) for the experiment details.

`silo:silo-create` and `silo:silo-bulk-create` surface this reminder at the end of their workflow but do not modify your files automatically.

## Requirements

- [Claude Code](https://docs.anthropic.com/en/docs/claude-code) CLI

## License

[MIT](../../LICENSE)

## Contributing

See [CONTRIBUTING.md](../../CONTRIBUTING.md) for details.
