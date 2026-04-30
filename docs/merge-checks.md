# Merge Checks

Checks performed before merging a PR. Referenced from the project CLAUDE.md "Merge Checks" section and consumed by the `merge-pr` skill.

## Design Doc Deviation Check

| Target | Document | Check |
| --- | --- | --- |
| `packages/runnel/src/**` | `packages/runnel/docs/execution-model.md`, `packages/runnel/docs/review-phase.md`, `packages/runnel/docs/troubleshooting.md` | Behavioral changes in source do not contradict the docs (status transitions, log file structure, retry counts, etc.) |
| `packages/runnel/agents/**` | `packages/runnel/README.md` | Agent additions, removals, or renames are reflected in the Agents section |
| `packages/runnel/skills/**` | `packages/runnel/README.md`, `packages/runnel/skills/runnel-help/SKILL.md`, `packages/runnel/docs/index.md` | Skill additions/removals are reflected in: README Skills table, runnel-help action table, docs/index.md topic sections (when relevant) |
