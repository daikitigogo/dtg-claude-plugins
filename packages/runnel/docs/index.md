# Runnel Documentation

Topic-based reference for runnel internals. Each document covers one aspect of how runnel works.

| Document | Topics |
|----------|--------|
| [Execution Model](execution-model.md) | Overview, per-task commits, verify-fix loop, VERDICT handling, rerun behavior, context passing |
| [Review Phase](review-phase.md) | Multi-perspective review, merger, fix cycle, verdict handling, diff baseline |
| [Troubleshooting](troubleshooting.md) | Error codes, review rerun behavior, process crash diagnosis, recovery steps, PID lifecycle, stop mechanism, directory structure, log naming |

## Debugging a run

When `status.json` is not enough to explain what happened — e.g. a review verdict vanished, or a task succeeded mechanically but produced the wrong output — use `/runnel:runnel-trace <run-name> [task-name]`. It reads the per-attempt `ClaudeResult` entries recorded under `tasks[].metrics.attempts[]` in `status.json` and walks the corresponding Claude Code session JSONLs under `~/.claude/projects/`, offering `summary` / `tools` / `full` extraction modes.

## See also

- [README](../README.md) — Quick start and configuration reference
- [Architecture Overview](designs/architecture-overview.md) — Design decisions and system architecture
- `${CLAUDE_PLUGIN_ROOT}/schemas/config-schema.json` — config.json schema (source of truth)
- `${CLAUDE_PLUGIN_ROOT}/schemas/manifest-schema.json` — manifest.json schema (source of truth)
