---
name: runnel-review
description: |
  Run runnel reviewer agents on-demand against a diff, file, inline text, or
  document, without launching a full runnel flow. Invoke only when the user
  explicitly calls this skill (e.g. via /runnel:runnel-review) — do not
  auto-trigger on generic review requests, since the user may have their own
  review workflow. Asks which flow (spec/design/impl/e2e) applies, lets the
  user pick reviewers per flow, dispatches them in parallel via the Agent
  tool, then aggregates findings. No merger step — the main agent
  consolidates results.
user-invocable: true
---

# /runnel:runnel-review

Run runnel reviewer agents on-demand without launching a full flow. Works on source files, diffs, inline snippets, and spec/design documents.

## When to use

- Quick review of existing code or docs (not a diff).
- Review only part of a diff.
- You just want findings — no verify/fix loop, no auto-apply.

For review inside a flow, use `/runnel:runnel-create` + `/runnel:runnel-run`. This skill is ad-hoc only.

## Steps

### Step 1: Resolve review target

The user typically states the target when invoking (e.g. "review this diff", "review src/foo.ts", or pastes text). Otherwise ask: "What should I review — diff, file path, or inline text?"

- **diff** → pick the range (working tree / staged / last commit / custom) by asking the user, then capture the diff.
- **file path** → Read the file(s). For directories, Glob for source files and confirm the set.
- **inline** → use as-is. Can be code, requirements, design notes — anything.

### Step 2: Confirm the flow

Ask the user which flow applies:

```
Which flow should this be reviewed as?
  - spec:   requirements / use cases
  - design: design docs / DB & API contracts / architecture
  - impl:   production code / unit & integration tests
  - e2e:    end-to-end test code
```

- If one flow is obvious from the content, suggest it and confirm (e.g. "looks like impl — ok?").
- **Default: one target → one flow.** Only split across flows when the target contains clearly distinct artifacts (e.g. a design doc plus implementation code in the same diff). Splitting:
  - diff → by `diff --git` block
  - file → one file = one flow
  - inline → split by content
- If the user asks to run the same target under multiple flows, push back — reviewers for mismatched flows produce noise. Proceed only after explicit confirmation.

### Step 3: Pick reviewers per flow

Build the reviewer menu from **agent frontmatter**, which is the canonical source:

1. Glob `${CLAUDE_PLUGIN_ROOT}/agents/reviewer-*.md`.
2. Read each file's frontmatter `flows: [...]` field and `description` field.
3. Keep reviewers whose `flows` array contains the selected flow.
4. Mark reviewers that are listed in the user's `.runnel/config.json` `reviewers.{flow}` as "default" (pre-selected). Reviewers not in config are still selectable — the whole point of this skill is to run reviewers beyond the configured set when useful.

Agent frontmatter is the source of truth for each reviewer's focus and flows. Frontmatter wins on conflict.

Present:

```
Reviewers available for {flow} (★ = in config.reviewers.{flow}):
  1. ★ {reviewer-a} — {description from frontmatter}
  2. ★ {reviewer-b} — {description from frontmatter}
  3.   {reviewer-c} — {description from frontmatter}
  ...
Which to run? (comma-separated numbers / "all" / empty = defaults only)
```

Gates:
- Show `reviewer-diff-quality` only when the target is a diff (it is diff-only by design).
- Cross-flow reviewers (e.g. `reviewer-conventions`) appear in every flow's menu because their frontmatter `flows` covers all flows.

### Step 4: Dispatch reviewers in parallel

For every selected reviewer, call the Agent tool with:

- `subagent_type`: `runnel:reviewer-{name}` (plugin prefix is mandatory per CLI spec; without it the agent is silently ignored).
- `description`: short label (e.g. `"impl security review"`).
- `prompt`: built per target type (below).

**Launch all reviewers in a single message** (parallel tool calls) so they run concurrently.

#### Prompt templates

Always state flow, target type, and scope, then the content. Reviewers infer the target type from this framing (see each reviewer's "Input Contract").

- **diff** — embed the diff body inline:
  ```
  Review the following diff from a {flow} perspective.
  Target type: diff
  Scope: changed lines only

  ```diff
  {diff body}
  ```
  ```
- **file** — pass paths only and let the reviewer Read them itself (keeps the prompt small and lets the reviewer pull surrounding context via its Read/Grep/Glob tools). Restrict scope explicitly so the reviewer does not wander:
  ```
  Review the following file(s) from a {flow} perspective.
  Target type: file(s)
  Scope: analyze only the listed files in full; do not expand to unrelated files.

  Files:
  - {path1}
  - {path2}
  ```
- **inline** — embed the snippet:
  ```
  Review the following snippet from a {flow} perspective.
  Target type: inline
  Scope: analyze the whole snippet.

  ```
  {pasted content}
  ```
  ```

Size guard: if an inline diff/snippet is large enough to risk prompt overflow, write it to a temp path under `.runnel/` and switch to the file template referencing that path.

### Step 5: Aggregate findings

Once all reviewers return, parse each reviewer's report and build a unified summary. Do **not** call `runnel:review-merger` — merger's job is to produce an action plan for auto-fix, which is out of scope here. This skill only surfaces findings.

#### Parsing contract

Reviewer output follows a fixed block shape (see e.g. `reviewer-security.md` "Review Output Format"):

```
[SEVERITY] {Issue Title}
File: {path}:{line}
Issue: {description}
Fix: {suggestion}
```

Extract each `^\[(CRITICAL|HIGH|MEDIUM|LOW)\]` block, preserving `File:` / `Issue:` / `Fix:` verbatim. Do not paraphrase the body — re-wording loses precision.

#### Deduplication

Collapse findings where `File:{path}:{line}` and issue substance match across reviewers. List contributing reviewers in `(by: ...)`.

#### Output format

```
Review summary: {N_critical} critical, {N_high} high, {N_medium} medium, {N_low} low

[CRITICAL] {file}:{line} — {issue title}  (by: reviewer-a, reviewer-b)
  Issue: {...}
  Fix:   {...}
...
```

Special cases:
- **No findings from any reviewer** → report `PASS — no issues found` with the list of reviewers run.
- **Reviewer returned empty or unparseable output** → list it under a `Reviewer status` footer (`reviewer-X: no report`) and continue. Do not retry silently.

### Step 6: Offer next action

Ask the user: "Want to act on any of these? Specify a finding or 'none'." On a pick, explain in more detail; only apply a fix if the user explicitly asks for one.

## Example

User: "review the staged diff"

1. Step 1 — capture `git diff --cached`.
2. Step 2 — diff touches `src/auth.ts` only → suggest `impl`, user confirms.
3. Step 3 — Glob reviewer agents, filter by `flows` containing `impl`, mark defaults from config. User picks `security, correctness, diff-quality`.
4. Step 4 — single message with three Agent tool calls:
   - `subagent_type: runnel:reviewer-security`, prompt = diff template.
   - `subagent_type: runnel:reviewer-correctness`, prompt = diff template.
   - `subagent_type: runnel:reviewer-diff-quality`, prompt = diff template.
5. Step 5 — parse each report, dedupe, emit summary. If all clean, `PASS`.
6. Step 6 — offer to act on a specific finding.

## Notes

- Reviewer dispatch requires `subagent_type: runnel:reviewer-{name}`. Missing prefix = silent no-op (CLI spec).
- If the target matches no flow, ask the user to pick one instead of guessing.
- This skill surfaces findings only. For the full review → merge → auto-fix loop, use a runnel flow with `review` configured.

## Reference

For runnel internals, error codes, and recovery procedures, consult `${CLAUDE_PLUGIN_ROOT}/docs/index.md` — it indexes:

- `execution-model.md` — per-task commits, verify-fix loop, VERDICT handling, context passing
- `review-phase.md` — multi-perspective review, merger, fix cycle, diff baseline
- `troubleshooting.md` — error codes, PID lifecycle, stop mechanism, directory structure

Use this when a user asks "why did X happen?" or "what does this error mean?" during skill execution, or when the skill itself encounters unexpected state.
