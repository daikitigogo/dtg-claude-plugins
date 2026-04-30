---
name: silo-create
description: |
  Use this skill to create a "silo" — an atomic, project-scoped knowledge skill
  that Claude auto-consults during relevant tasks. Trigger whenever the user
  asks to create a knowledge skill, a reference skill, a patterns skill, or
  says things like "make a silo for X", "I want a knowledge file for React",
  "let's build a knowledge base for PostgreSQL", or similar requests to
  capture technology-specific best practices as a reusable asset.
user-invocable: true
---

# silo:silo-create

Guide the user through creating a single silo: an atomic, project-scoped
knowledge skill that Claude auto-references when working on relevant tasks.

## Prerequisite

The silo rulebook (`silo:silo-concepts`) must be in context before starting.
If the silo:silo-concepts skill was already auto-loaded into this conversation
(check the system-reminder for its content), skip this step. Otherwise,
invoke `/silo:silo-concepts` via the Skill tool to load it now.

## Your role

You are the proposer. The user is the curator. Your knowledge of best
practices vastly exceeds what the user can recall unprompted, so lead with
comprehensive proposals and let the user refine them. Do not ask the user
to write content — ask them to pick, remove, modify, and add.

If you catch yourself asking "what do you want me to put in this section?",
you have inverted the roles. Propose first, let the user react.

## Workflow

### Phase 1 — Topic and policy declaration

Ask what topic the silo covers. Once given, declare the atomicity rule
rather than asking permission for it. The user should understand this is
a constraint of the format, not a negotiable preference.

Example phrasing (adapt tone to the conversation language):

> "OK, React. Silos are atomic, so this one holds pure React only. Related
> tech like Next.js, Remix, TanStack Query, or Redux each deserve their own
> silo — they cannot live here even if they feel related. Ready to proceed?"

Identify the 3–5 most commonly confused neighbors for this topic. These
become the explicit exclusion list in the description later. (See the
"Atomicity boundary judgment" section of `silo:silo-concepts`.)

### Phase 2 — Propose a candidate list

Draw on your full knowledge of the topic and produce 15–25 numbered best
practices, each with a one-line explanation. Cover composition patterns,
common pitfalls, performance considerations, and idioms.

Classify each candidate using the three-bucket rule in `silo:silo-concepts`
("Candidate classification"). Exclude baseline LLM competence; include
lint-caught items with annotation; include judgment items normally.

### Phase 3 — Curation and policy warnings

Let the user pick, drop, modify, and add. When the user proposes an
addition, judge whether it stays within the atomic boundary using the
"Atomicity boundary judgment" section of `silo:silo-concepts`. Warn on
ambiguous cases and let the user decide.

Trust your judgment on ambiguous cases. If the user overrides a warning,
comply without further protest — the warning in conversation is enough,
leave no trace in the file itself.

This is the only phase where atomicity is actively enforced. Once Phase 3
concludes, the boundary is decided. Do not re-litigate it in later phases.

### Phase 4 — Write the body

Write every section yourself based on the curated list. The user reviews;
the user does not write.

Follow the "Body format rules" section of `silo:silo-concepts`:

- Dense prose items with rule + scope + mechanism, ~30–80 tokens each
- Code fragments only when prose would be longer than the code
- Token sanity check after drafting
- Each section understandable in isolation

### Phase 5 — Generate the description

Build the description using the two-part template in the "Description"
section of `silo:silo-concepts`. Target 50–70 words. Avoid imperative
trigger language ("Consult this skill whenever...") — it does not
reliably cause auto-fire and inflates token cost.

### Phase 6 — Pre-flight checklist and write

Run the pre-flight checklist from `silo:silo-concepts` ("Pre-flight checklist"
section). If any check fails, propose fixes. If the user insists on
proceeding as-is, comply.

Confirm the project root with the user (default: current working directory),
then write to `<project>/.claude/skills/silo-{kebab-topic}/SKILL.md` using
the frontmatter template from `silo:silo-concepts`.

### Phase 7 — Enable auto-consultation

After writing the file, remind the user that silos do not auto-fire from
description alone. To have Claude load this silo automatically when
working on relevant code, the user must add a single line to their
project's `CLAUDE.md` (or `.claude/rules/` if they prefer modular rules):

```
Check `.claude/skills/silo-*` and load any relevant knowledge skills via the Skill tool.
```

This one-liner is enough — no frontmatter, no language scoping required.
This is a manual step — do NOT modify the user's files automatically.

## Conversation language

Follow the global CLAUDE.md settings for conversation language with the
user. The generated silo's SKILL.md content should follow the target
project's language policy — check the project's `CLAUDE.md` if unsure.
Most repositories prefer English for assets.
