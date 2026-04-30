---
name: silo-concepts
description: |
  Silo plugin reference — rules, policies, and judgment guide for silos
  (atomic, project-scoped knowledge skills at
  .claude/skills/silo-{topic}/SKILL.md). Consult this skill whenever silos
  come up, especially:
  - surveying a codebase for silo candidates, deciding which topics deserve
    a silo, or answering "what should I silo in this project?"
  - explaining what a silo is, onboarding to the plugin, or clarifying the
    three non-negotiable properties (atomic, auto-consulted, project-scoped)
  - reviewing a silo draft for atomicity, scope, or description quality
  - deciding whether a topic belongs in one silo or should be split
  - writing or fixing a silo frontmatter description
  Do not answer silo policy questions from memory — load this skill first
  so recommendations stay aligned with the current rulebook.

  To create or edit a silo file, route to silo:silo-create (single) or
  silo:silo-bulk-create (batch) — both workflows re-read this rulebook.
user-invocable: true
---

# Silo concept reference

You now have the silo rulebook loaded in context. Apply these rules when
discussing, evaluating, or planning silos. To generate silo files, use
`silo:silo-create` (single, interactive) or `silo:silo-bulk-create` (batch from a
topic list) — both workflows re-read this same rulebook when they start.

This document defines what a silo is and the rules for building one. It
is the canonical reference for any workflow that creates, updates, or
audits silos.

## What is a silo?

A silo is a knowledge skill with three non-negotiable properties:

1. **Atomic** — contains exactly one topic. A `silo-react` holds pure React
   only, never Next.js or TanStack Query. Mixing destroys trust: if React
   knowledge mentions TanStack Query, Claude may recommend it even when the
   project does not use it.
2. **Auto-consulted** — `user-invocable: false`. The description is the only
   trigger mechanism, so description quality is everything.
3. **Project-scoped** — lives at `<project>/.claude/skills/silo-{topic}/SKILL.md`.

Silos are reference material for Claude, not tutorials for humans. Prefer
dense bullets over narrative prose.

## Rules vs silos — where does the knowledge belong?

Both `.claude/rules/` and silos deliver knowledge to Claude automatically.
The silo plugin draws the following line between the two:

| Dimension | `.claude/rules/` | Silo |
|---|---|---|
| **Purpose** | Project-specific norms — *how we do things here* | Portable technical knowledge — *how this technology works* |
| **Examples** | Coding conventions, test strategy, documentation style, commit message format | React best practices, Supabase RLS patterns, Playwright idioms |
| **Trigger** | `paths:` frontmatter — auto-loaded when editing matching files | A rule telling Claude to scan `.claude/skills/silo-*`; the rule matches file type, and `description` keywords discriminate which silo to load |
| **Scope** | Tied to one project; lives in the project repo | Portable across projects; lives in `<project>/.claude/skills/silo-*/` |
| **Lifespan** | Evolves with the project's conventions | Stable until the technology itself changes |

**Decision rule**: if the knowledge would still be true in a different
project that uses the same technology, it belongs in a silo. If it only
makes sense given this project's choices (directory layout, naming
conventions, test framework configuration), it belongs in a rule.

Borderline case — a rule says "use Vitest for all tests" (project norm),
while a silo holds "prefer `vi.spyOn` over manual mocks for module-level
functions" (Vitest knowledge). Both fire when editing test files, but they
answer different questions: *what tool to use* vs *how to use the tool well*.

## Candidate classification (the three buckets)

When drawing up best-practice items for a topic, classify each candidate
into one of three buckets:

| Bucket | Treatment | Example (React) |
|---|---|---|
| Baseline LLM competence | **Exclude** — adds noise without value | "Do not mutate state directly", "Use `===` over `==`" |
| Commonly caught by linters or type checkers | **Include with annotation** — preserve the knowledge, note the tool | "Rules of Hooks `(typically enforced by eslint-plugin-react-hooks)`" |
| Judgment knowledge not caught by static analysis | **Include normally** | "Colocate state with its closest consumer", "Derive state instead of syncing via `useEffect`" |

The silo's value lies in the third bucket — knowledge that distinguishes
good code but is not automatically enforced. Focus depth there.

**Do not explore the user's codebase** to determine which linters are
active. A silo is a portable knowledge asset; tying it to a point-in-time
lint configuration makes it go stale. Annotation preserves knowledge; the
user can curate further if their own setup makes an annotated item redundant.

**Stay language-agnostic**. The "commonly caught by linters" bucket refers
to the typical static-analysis landscape of the target topic's ecosystem,
not TypeScript/ESLint specifically. A `silo-python` might annotate an item
as `(typically caught by mypy or ruff)`. Do not anchor examples or
assumptions to TypeScript/JavaScript tooling unless the topic actually
lives in that ecosystem.

## Atomicity boundary judgment

A silo holds exactly one topic. When an item sits on the line between two
topics, warn clearly and let the curator decide. Example — "Suspense with
data fetching" for a React silo:

> "This touches React's Suspense primitive, which is fine, but the data
> fetching part usually lives in libraries like TanStack Query. Do you want
> to keep it limited to the `React.lazy` / `<Suspense>` primitive, or move
> it to a separate silo?"

Trust judgment on ambiguous cases. If the curator overrides a warning,
comply without further protest — the warning in conversation is enough,
leave no trace in the file itself.

Before writing the body, identify the 3–5 most commonly confused neighbors
for this topic. These become the explicit exclusion list in the description.

A recurring failure mode is merging libraries that commonly appear together
but are not tightly coupled at the API level (e.g. test runner + testing
library, bundler + framework, ORM + migration tool). Merge only when the
shared client / API surface makes separation artificial — for example, an
auth SDK that also owns RLS queries through the same client instance.
When in doubt, split.

## Body format rules

Silos are reference material consumed by LLMs (typically Sonnet) during
implementation and review. Format decisions should optimize two axes
simultaneously: **token cost per item** (silos are read repeatedly) and
**applicability** (can the consumer apply the rule to unfamiliar code).

### Default item format — dense prose with three clauses

1. **Rule** (imperative)
2. **Scope** — when/where the rule applies (omit only if the rule itself
   makes scope obvious)
3. **Mechanism** — what breaks when violated, or why the rule holds

Target ~30–80 tokens per item. Example:

> - Declare state in the lowest component that both reads and writes it.
>   Lifting it higher causes sibling subtrees to re-render on every
>   update, even when they do not depend on the state.

**The real failure mode is abstraction, not length.** A one-line bullet
like "Colocate state (minimizes re-renders)" is cheap in tokens but
useless at consumption time — the LLM reader cannot tell *where* state
belongs. Three specific clauses carry enough signal for the consumer to
judge edge cases in code it has never seen.

### When a code fragment is warranted

Only when prose would be longer than the code itself. This is almost
always syntax-level traps:

> - `useMemo(fn, [dep])` runs `fn` on every render — the argument must
>   be a function that *returns* the value:
>   ```
>   useMemo(() => fn(), [dep])
>   ```

Use a **2–4 line minimal fragment**, not a full Good/Bad block. The
fragment is the most token-efficient way to convey a syntax trap.

### Not reasons to add code

- "The rule feels important" — importance is orthogonal to format
- "Code is clearer" — for concept-level rules, dense prose beats code
  per token because the reader does not need to reverse-engineer intent
  from syntax
- "Readers learn from examples" — silo readers are LLMs applying rules,
  not humans learning concepts

### Token sanity check after drafting

- Typical item: 30–80 tokens
- Under 20 tokens → almost certainly too abstract; expand with scope
  and mechanism
- Over 150 tokens → probably drifting into tutorial; trim

A silo can have zero code fragments and still be excellent. A silo
where every item is a code block is almost certainly bloated.

### Section independence

Each section must stand alone. Avoid cross-references to other silos or
external sections — a reader should be able to understand any section in
isolation.

## Description (two-part template)

Silos do not auto-fire from description alone — a `.claude/rules/` entry
is required to have Claude invoke the Skill tool automatically (see the
"Enabling auto-consultation" section below). The description's job is
therefore **discrimination**: help Claude pick the right silo among many
once a rule has told it to look.

Keep descriptions short. Two parts:

```yaml
description: |
  {Topic} best practices (pure {topic} — does NOT cover
  {neighbor1}, {neighbor2}, {neighbor3}).
  Covers: {keyword-dense list of sub-topics}.
```

### Part rationale

- **Scope + exclusion** prevents cross-silo confusion. Name only the top
  3–5 neighbors; an unbounded list is noise.
- **Keyword-dense covers** lets Claude match on sub-topic terms the user
  mentions (e.g. `useMemo`, `key prop`, `reconciliation`).

Target 50–70 words. Avoid imperative trigger language like
"Consult this skill whenever..." — it does not cause auto-fire and
adds token weight on every conversation.

## Enabling auto-consultation

A silo is listed in the system-reminder but will not be invoked via the
Skill tool unless the user has a project instruction telling Claude to
load relevant silos. Recommend the user add a single line to their
project's `CLAUDE.md` (or `.claude/rules/` if they prefer modular rules):

```
Check `.claude/skills/silo-*` and load any relevant knowledge skills via the Skill tool.
```

The one-liner is enough — no frontmatter, no language scoping needed.
The silo workflows do not modify the user's files; surfacing this step
is a responsibility of the creation skills.

## Frontmatter template

```yaml
---
name: silo-{kebab-topic}
description: |
  {two-part description from the template above}
user-invocable: false
---
```

## Pre-flight checklist

Before writing a silo file, verify:

- [ ] `user-invocable: false` is set
- [ ] Description opens with scope plus an explicit `does NOT cover` list
- [ ] Description ends with a keyword-dense `Covers:` list
- [ ] Description stays around 50–70 words (no imperative trigger language)
- [ ] Body contains no mention of excluded technologies
- [ ] Every section is understandable in isolation

## Anti-patterns

- **Monolithic silos**: a `silo-react` that quietly includes Next.js and
  TanStack Query sections. The whole point collapses.
- **Tutorial prose**: silos are Claude-facing reference material, not a
  blog post. Dense bullets outperform narrative paragraphs for retrieval.
- **Excluding lint-covered knowledge**: lint coverage is a reason to
  annotate, not to drop the item. Knowledge lost is hard to recover;
  annotations are cheap.
- **Codebase-dependent silos**: do not scan the user's lint config to
  tailor exclusions. Silos must be portable and survive configuration
  changes.
- **TS/JS tunnel vision**: the "commonly caught by static analysis" bucket
  depends on the topic's ecosystem. Do not default to ESLint examples for
  a `silo-python` or `silo-rust`.
- **Imperative trigger language in the description**: phrases like
  "Consult this skill whenever..." or "You MUST invoke..." do not
  reliably cause auto-fire and just inflate every conversation's token
  cost. Rely on `.claude/rules/` for invocation instead.
- **Asking the curator to write content**: the curator curates; the
  proposer proposes and writes. If you find yourself asking "what do you
  want me to put in the hooks section?", you have inverted the roles.

## Language policy

The generated silo's SKILL.md content should follow the target project's
language policy — check the project's `CLAUDE.md` if unsure. Most
repositories prefer English for assets.
