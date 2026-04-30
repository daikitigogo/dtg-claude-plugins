---
name: runnel-help
description: |
  Comprehensive guide for runnel — the Claude-based task orchestrator.
  Covers usage, config.json, task execution, verify-fix loop, VERDICT handling,
  review phase, rerun behavior, troubleshooting, and all runnel slash commands.
  Reference this whenever the user asks about runnel.
user-invocable: true
---

# /runnel:runnel-help

Answer questions about runnel by consulting `${CLAUDE_PLUGIN_ROOT}/docs/index.md` and the linked topic documents.

## Scope

This skill is **read-only** — it provides knowledge and guidance, but does NOT execute any operations. If the user's question leads to an action, direct them to the appropriate skill:

| Action | Skill |
|--------|-------|
| Generate config.json | `/runnel:runnel-init` |
| Generate manifest + task prompts | `/runnel:runnel-create` |
| Launch a run | `/runnel:runnel-run` |
| Check status | `/runnel:runnel-status` |
| Stop a run | `/runnel:runnel-stop` |
| Land results | `/runnel:runnel-land` |
| Ad-hoc review | `/runnel:runnel-review` |
| Investigate a run / trace tool use | `/runnel:runnel-trace` |

## Steps

1. Read `${CLAUDE_PLUGIN_ROOT}/docs/index.md` to identify which topic document(s) are relevant
2. Read the relevant topic document(s)
3. Answer the user's question based on the documentation
4. If the answer involves an operation, recommend the appropriate skill (see table above)
