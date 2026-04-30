---
name: silo-bulk-create
description: |
  Use this skill to create multiple silos in one session from an explicit
  topic list supplied by the user. Trigger when the user names several
  topics and asks to build silos for all of them — e.g. "make silos for
  React, Next.js, and TanStack Query", "generate knowledge skills for
  these libraries: ...", or any request that implies producing more than
  one silo in a single pass from a pre-decided list.

  Parallelizes body-writing across subagents for speed and context
  hygiene. This skill assumes the topic list is already decided; for
  codebase exploration to discover silo candidates, use normal
  conversation instead.
user-invocable: true
---

# silo:silo-bulk-create

Create multiple silos in a single session by drafting topic skeletons in
the parent, getting a single batch approval from the user, then
dispatching per-silo body writing to parallel subagents.

## Prerequisites

**Load the silo rulebook (`silo:silo-concepts`) before starting.** If the
silo:silo-concepts skill was already auto-loaded into this conversation (check
the system-reminder for its content), skip this step. Otherwise, invoke
`/silo:silo-concepts` via the Skill tool to load it now.

The rulebook holds the canonical definition, classification rules, body
format, description template, and anti-patterns that this workflow depends
on. The parent uses it to judge atomicity, compose skeletons, and review
subagent output.

Also skim `silo:silo-create`'s `SKILL.md` for the interactive workflow this
one mirrors. `silo:silo-bulk-create` reuses the same concept but compresses
the interactive phases into a single batch approval, then parallelizes
body writing.

## Why bulk vs. one-at-a-time

`silo:silo-create` walks the user through one silo with full interactive
curation. `silo:silo-bulk-create` is for the case where the user already knows
several topics they want silos for and per-silo interactive curation
would be too expensive for the batch size.

The trade-off: less per-silo curation, mitigated by explicit exclusion
lists, parent-side policy review, and post-generation verification.
Atomicity still holds because the parent decides boundaries before
dispatch and rechecks them after writing.

## Your role (parent)

You are the proposer, dispatcher, and policy gate. The user curates at a
single batch approval step (Phase 3); the parent is responsible for
atomicity enforcement both before (via briefing) and after (via policy
review of subagent output).

Subagents do the heavy lifting: **Phase 4 writing subagents** each produce
one silo body in parallel.

The parent never writes silo content itself. The parent's job is:
boundary definition, briefing, dispatch, policy review, and verification.

## Workflow

### Phase 1 — Topic draft

Accept the user's topic list. For each topic:

- Draft a scope statement and a 3–5 neighbor exclusion list using the
  "Atomicity boundary judgment" section of `silo:silo-concepts`.
- If a user-provided topic is non-atomic (e.g. "frontend stack"), split
  it into atomic sub-topics and flag the split when presenting in
  Phase 3.

Then proceed to Phase 2 (parent policy review) — parent-drafted
candidates can still bundle loosely paired libraries, so the review step
is always required.

### Phase 2 — Parent policy review

Before showing candidates to the user, the parent reviews its own drafts
for policy violations. Do not rely on user-facing review as the atomicity
gate — human judgment is easier to shake than a policy check against an
explicit rulebook.

**Checklist**:

- **Does-NOT-cover quality**: each candidate's exclusion list names
  specific neighbor libraries, not vague phrases. If a candidate's list
  is empty or abstract, compose a concrete one from `silo:silo-concepts`'s
  atomicity rules.
- **Loosely paired merges**: scan candidates for libraries commonly used
  together but not tightly coupled at the API level (test runner +
  testing library, bundler + framework, ORM + migration tool, style
  engine + component library, etc.). If a candidate quietly bundles
  such a pair, split it into separate candidates.
- **Existing silo overlap**: LS `{project_root}/.claude/skills/` and
  look for existing `silo-*` directories. Drop any candidate whose
  topic is already covered by an existing silo.
- **Name shape**: each candidate name is `silo-{kebab-topic}`. Reject
  camelCase, version suffixes that belong inside the silo's scope, or
  wildly non-atomic names.

**Action on violations**:

- *Minor* (abstract exclusion list, name shape, stale overlap): fix
  directly before Phase 3.
- *Major* (loosely paired merge): split the candidate and carry the fix
  into Phase 3 with an explicit note when presenting — e.g. "I
  originally drafted a single `silo-vitest` that bundled
  testing-library-react, but split it into `silo-vitest` and
  `silo-testing-library-react` because they are separate knowledge
  domains".

### Phase 3 — Skeleton proposal and batch approval

Present the candidates to the user as a numbered list. For each
candidate, show:

1. **Name**: `silo-{kebab-topic}`
2. **Scope**: one-line scope statement
3. **Does NOT cover**: the 3–5 neighbor exclusion list
4. **Estimated items**: rough item count (e.g. "15–20 items")
5. **Target path**: `{project_root}/.claude/skills/silo-{kebab-topic}/SKILL.md`

If the parent corrected any candidates in Phase 2, note the corrections
inline (e.g. "split from the user's original `silo-vitest` request").

Ask the user which candidates to materialize. Accept answers like "all",
"1, 3, 5", "skip 2 and 4", or free-form corrections to scope or
exclusions.

If the user corrects a candidate, apply the correction and re-display
the affected row. Loop until the user approves the final selection.

**This is the only user-facing approval step.** After the user says "go"
(or equivalent), do not ask per-silo confirmation again.

Confirm the project root with the user before dispatch (default: current
working directory).

### Phase 4 — Parallel subagent dispatch

Split approved topics into **waves of at most 6** to avoid API rate-limit
stress. If the batch is ≤6, dispatch a single wave; otherwise dispatch
waves sequentially and wait for each wave to complete before starting
the next.

For each wave, dispatch all subagents in **a single message with multiple
Agent tool calls** (parallel tool-call pattern). Each subagent:

- `subagent_type: general-purpose`
- `model: sonnet` (explicit — silo body writing is pattern-application,
  and opus is overkill here)
- `description`: short label like "Write silo-react"
- `prompt`: the briefing template below

#### Writing subagent briefing template

Every subagent prompt must be self-contained. The subagent starts cold
and has none of the parent's conversation context, so include everything.

```
You are writing a single silo file. A silo is an atomic, project-scoped
knowledge skill. Follow the instructions below exactly.

## Step 1 — Load the silo rulebook

Invoke the Skill tool with skill: "silo:silo-concepts" to load the silo
rulebook into your context. Read it carefully and treat it as your
rulebook for all subsequent steps.

## Step 2 — Your assignment

- Topic: {topic name, e.g. "React"}
- Silo name: silo-{kebab-topic}
- Scope: {one-line scope statement}
- Does NOT cover (exclusion list): {comma-separated neighbors}
- Target path: {absolute target path}

## Step 3 — Write the silo

1. Draft 15–25 candidate items using the three-bucket classification
   from the silo rulebook. Exclude baseline LLM competence;
   include lint-caught items with annotation; focus depth on judgment
   knowledge.
2. Check each item against the exclusion list. If an item touches an
   excluded neighbor, drop it or rewrite it to stay on the atomic topic.
3. Write the body using the dense-prose format (rule + scope +
   mechanism, ~30–80 tokens per item). Add code fragments only when
   prose would be longer than the code. Run the token sanity check
   after drafting.
4. Compose the description using the two-part template in the
   silo rulebook. The description MUST begin with scope plus
   an explicit "does NOT cover" list matching the exclusion list above,
   and end with a keyword-dense "Covers:" list. Target 50–70 words.
   Do NOT include imperative trigger language
   ("Consult this skill whenever...").
5. Use this frontmatter shape (user-invocable MUST be false):

   ---
   name: silo-{kebab-topic}
   description: |
     {two-part description}
   user-invocable: false
   ---

## Step 4 — Run the pre-flight checklist

Before writing the file, verify every item in the "Pre-flight checklist"
section of the silo rulebook. If any check fails, fix it before
writing.

## Step 5 — Write the file

Write the complete SKILL.md to the target path using the Write tool.

## Step 6 — Report back

Return a short summary: the target path, the final item count, and any
items you considered but dropped for atomicity reasons. Do NOT include
the full body in your summary — the parent will read the file directly.
```

Fill in the `{placeholders}` from the Phase 3 approval before dispatching.

Wait for all subagents in a wave to complete before starting the next
wave.

### Phase 5 — Verification

After all waves complete, the parent reads each generated file and
performs a spot-check:

- **Frontmatter**: `user-invocable: false` is set; `name` matches the
  planned name; description is present.
- **Description shape**: opens with scope and an explicit "does NOT
  cover" list; ends with a keyword-dense `Covers:` list; stays around
  50–70 words with no imperative trigger language.
- **Exclusion compliance**: body contains no mention of excluded
  neighbors (grep each exclusion keyword against the body — any hit is
  a warning, not necessarily a failure, since the keyword may appear
  legitimately).
- **Section independence**: spot-check a few sections to confirm they
  read as standalone reference material, not as cross-references.
- **Token sanity**: scan for items that look suspiciously short (< 20
  tokens) or suspiciously long (> 150 tokens).

For each file, mark verification as **OK**, **Warning** (minor issue,
flag to user), or **Fail** (serious violation, offer to regenerate).

### Phase 6 — Report

Present a single summary to the user:

```
Generated N silos:
  ✓ silo-react       (18 items) — OK
  ✓ silo-nextjs      (15 items) — OK
  ⚠ silo-postgres    (22 items) — Warning: "redis" appears in body (line 47)
  ✗ silo-graphql     (12 items) — Fail: description missing exclusion list

Wave 1: 3 silos in parallel
Wave 2: 1 silo

Next steps:
- Warnings: review the flagged lines and confirm they are acceptable.
- Failures: I can regenerate, or you can edit manually.
```

Ask the user how to handle warnings and failures. Regenerate on request
by dispatching a single writing subagent for the affected silo.

### Phase 7 — Enable auto-consultation

After the report, remind the user that silos do not auto-fire from
description alone. To have Claude load these silos automatically when
working on relevant code, the user must add a single line to their
project's `CLAUDE.md` (or `.claude/rules/` if they prefer modular rules):

```
Check `.claude/skills/silo-*` and load any relevant knowledge skills via the Skill tool.
```

One line covers all generated silos — no frontmatter, no per-technology
scoping required. This is a manual step — do NOT modify the user's
files automatically.

## Failure handling

- **Writing subagent fails to produce a file**: record the failure in
  the Phase 6 report. Offer to retry with a single fresh subagent.
- **Subagent writes to the wrong path**: verification will catch this.
  Move the file or regenerate.
- **API rate-limit error during dispatch**: reduce the wave size to 3
  and retry the affected wave.

## Anti-patterns to avoid

- **Skipping Phase 2 policy review**: user-facing review alone is
  insufficient. The parent is the primary atomicity gate on the drafts
  before they reach the user.
- **Dispatching all N topics in a single wave for large N**: API rate
  limits will bite. Wave cap is 6.
- **Inverting roles**: the parent does not write silo bodies in bulk
  mode. If you find yourself drafting silo content, you have inverted
  the dispatch model.
- **Re-asking for confirmation per silo after Phase 3**: approval is
  batch-level. Do not add per-silo confirmation loops mid-workflow.
- **Skipping Phase 5 verification**: verification is load-bearing
  because per-silo interactive review was skipped earlier. Do not
  skip it.
- **Collapsing a non-atomic user request without flagging**: if the
  user asks for `silo-frontend`, split it into atomic sub-topics *and*
  tell them you split it. Silent reshaping of user intent is not
  acceptable.

## Conversation language

Follow the global CLAUDE.md settings for conversation language with
the user. Generated silo content should follow the target project's
language policy — check the project's `CLAUDE.md` if unsure. Most
repositories prefer English for assets.
