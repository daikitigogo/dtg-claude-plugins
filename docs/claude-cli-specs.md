# Claude Code CLI (`claude -p`) Verified Behavior

These are empirically verified behaviors, not official documentation.
CLI specs may change in future versions — re-verify if behavior seems inconsistent.

## `--agent`

Verified: 2026-04-06

| Input | Result |
|-------|--------|
| `pluginName:agentName` (e.g. `runnel:tdd-guide`) | Agent applied correctly |
| `agentName` only (e.g. `tdd-guide`) | Agent NOT applied (runs as plain Claude) |
| Non-existent name (e.g. `runnel-tdd-guide`) | Silently ignored (no error, agent not applied) |
| Absolute path | Error |

Key facts:
- Plugin agents require `pluginName:agentName` format
- Non-existent agent names fail silently — difficult to detect via tests
- Absolute paths are rejected

## `--add-dir`

Verified: 2026-04-06

| Input | Result |
|-------|--------|
| Absolute path (e.g. `/tmp`) | Works |
| Relative path (e.g. `../..`) | Works |

What `--add-dir` discovers ([official ref](https://code.claude.com/docs/en/permissions#additional-directories-grant-file-access-not-configuration)):

| Setting | Discovered |
|---------|------------|
| `.claude/skills/` skills | Yes (live reload) |
| `.claude/settings.json` `enabledPlugins`, `extraKnownMarketplaces` | Yes |
| CLAUDE.md, `.claude/rules/` | Only with `CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1` |
| subagents, commands, hooks, etc. | No |

### Skill file placement

| Path | Discovered |
|------|------------|
| `{add-dir}/skills/{name}/SKILL.md` | No |
| `{add-dir}/.claude/skills/{name}.md` (flat file) | No |
| `{add-dir}/.claude/skills/{name}/SKILL.md` (directory structure) | Yes |

Only `{add-dir}/.claude/skills/{name}/SKILL.md` directory structure is recognized.

## `--plugin-dir`

Verified: 2026-04-18

| Condition | Result |
|-----------|--------|
| Same-name plugin already installed globally | `--plugin-dir` wins (source: `@inline`) |
| Plugin directory structure (package root with `skills/`, `agents/`) | Works |

Key facts:
- `--plugin-dir` overrides installed plugins of the same name
- Source changes from `{name}@{marketplace}` to `{name}@inline`
- Useful for testing plugin changes before release

Verification method:
- `--output-format stream-json` init event contains a `plugins` array
- Each entry has `path` and `source`, so the effective plugin resolution is observable

```json
{
  "name": "runnel",
  "path": "/path/to/local/packages/runnel",
  "source": "runnel@inline"
}
```

## CWD context auto-loading

Verified: 2026-04-14

When `claude -p` runs in a directory, the following are auto-loaded into the session context (no `--add-dir` or env var needed):

| Path | Auto-loaded |
|------|-------------|
| `./CLAUDE.md` | Yes |
| `./.claude/rules/*.md` | Yes |

Key facts:
- `.claude/rules/*.md` also reaches agent context when using `--agent`
- This differs from the `--add-dir` case, where CLAUDE.md / `.claude/rules/` require `CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1`

## Agent MD vs rules priority

Verified: 2026-04-14

When agent MD and `.claude/rules/*.md` contain instructions on the same topic:

| Scenario | Outcome |
|----------|---------|
| Agent MD and rule conflict on the same point | Agent MD wins |
| Rule adds a non-conflicting instruction | Both apply (stacked) |

Implication:
- Agent MD should state only general policy, letting project-specific rules layer on via `.claude/rules/`
- Over-specifying agent MD prevents project-level customization

## Plugin skill discovery

Verified: 2026-04-07

| Condition | Discovered |
|-----------|------------|
| `user_invocable: true` skill in plugin `skills/` directory | Yes (appears in skill list) |
| `user_invocable: false` skill in plugin `skills/` directory | Yes (listed in system-reminder with description) |

Key facts:
- Plugin skills at `{plugin-root}/skills/{name}/SKILL.md` are auto-discovered when the plugin is enabled
- `user_invocable: false` skills are listed in system-reminder but see "Skill tool invocation triggers" below
- No `--add-dir` is needed for installed plugin skills

## Skill tool invocation triggers (`user-invocable: false`)

Verified: 2026-04-17

`user-invocable: false` skills appear in the system-reminder skill list, but
**description matching alone does NOT trigger a Skill tool call**. Explicit
guidance is required — either via `.claude/rules/` or the task prompt.

### Rules / prompt guidance

| Condition | Skill tool call |
|-----------|-----------------|
| Description match only (no rules, no prompt mention) | **No** |
| `.claude/rules/` says "check `.claude/skills/silo-*` and load relevant ones" | **Yes** |
| `.claude/rules/` says "always load `/silo-typescript`" | **Yes** |
| Prompt says "refer to silo `silo-xxx`" | **Yes** |
| `--agent` flag combined with any of the above | **Yes** (agent does not suppress project skills) |

Key facts:
- Being listed in system-reminder is necessary but not sufficient for invocation
- The model needs an instruction (rule or prompt) to actually call the Skill tool
- Project-level `.claude/skills/` skills remain visible even with `--agent`
- `globs` on a rule file may delay visibility — if the rule triggers only on
  `src/**/*.py`, the skill guidance is invisible until the model opens a `.py` file

### Description-only auto-fire experiment (Issue #195)

Verified: 2026-04-17

Tested whether improving the skill description alone (no rules, no prompt mention)
can trigger a Skill tool call. Environment: standalone git repo with
`.claude/skills/silo-typescript/SKILL.md` (copied from oekaki project),
no `.claude/rules/`. Executed via
`claude -p --output-format stream-json --verbose --include-partial-messages --max-turns 3 --model haiku`.

#### Description patterns tested

| # | Concept | Description summary | Skill tool |
|---|---------|---------------------|------------|
| A | Baseline | "Consult this skill whenever..." | No |
| B | Coding standards | "coding standards that MUST be followed... Load this skill via the Skill tool" | No (acknowledged in thinking) |
| C | TRIGGER directive | Baseline + "TRIGGER when: ... Invoke this skill via the Skill tool" | No |
| D | Strong obligation | "REQUIRED... You MUST invoke... Non-compliance will produce incorrect code" | **Yes (3/4)** |
| E | Minimal | "TypeScript coding standards. Invoke via Skill tool when touching .ts/.tsx/.js" | No |

#### Pattern D reproducibility

| Prompt | Skill tool |
|--------|------------|
| fizzbuzz実装して | Yes |
| 素数判定関数を書いて | Yes |
| スタックのデータ構造を実装して | Yes |
| 配列のソート関数を実装して | No |

#### Observations

- Patterns B and E did not trigger Skill tool, but the model used the Read tool
  to directly open SKILL.md. The skill content still entered context — just not
  via Skill tool.
- Pattern D achieved ~75% auto-fire rate. Not 100% reliable via description alone.
- The effective keywords appear to be: `REQUIRED`, `MUST invoke`, `Non-compliance`.
- Conclusion: description improvements help but cannot fully replace rules for
  guaranteed invocation. A combination approach (improved description + lightweight
  rule or `silo-create` guidance) is recommended.

## `--output-format json`

Returns structured JSON with fields: `duration_ms`, `num_turns`, `result`, `total_cost_usd`, `usage`.

## `--output-format stream-json`

Returns NDJSON stream. Requires `--verbose` and `--include-partial-messages` as
companions when used with `-p`. Enables observation of tool use (including Skill
tool calls) mid-run via `assistant` events containing `tool_use` content blocks.

## `--max-turns`

- Print mode (`-p`) only
- Exits with error when limit is reached

## `--model`

Verified: 2026-04-08

| Input | Result |
|-------|--------|
| Valid short name (e.g. `opus`, `sonnet`) | Works |
| Non-existent model name | Immediate failure: `is_error: true` in JSON output, but **exit code 0** |

Priority vs agent `model` frontmatter:
- `--model` **overrides** the agent's `model` field
- Verified: agent with `model: sonnet` + `--model opus` → opus was used (confirmed via `modelUsage` in JSON output)

Non-existent model caveat:
- CLI returns exit code 0 with `is_error: true` and an error message in `result`
- Callers that only check exit code will miss this error

## Agent tool subagent context

Verified: 2026-04-12

Subagents spawned via the `Agent` tool inherit the parent session's plugin context:

| Capability | Available |
|------------|-----------|
| Plugin skill list in system-reminder | Yes |
| Skill tool invocation (e.g. `/silo:silo-concepts`) | Yes |
| Auto-reference via description matching | Yes (same system-reminder mechanism) |

Key facts:
- Subagents see the same available-skills list as the parent session
- Subagents can invoke plugin skills via the Skill tool — no path resolution or inline content needed
- This is distinct from `claude -p --agent`, which runs as a main session (plugin context is always available there)

## E2E Smoke Testing

Moved to [issue #100](https://github.com/daikitigogo/dtg-claude-plugins/issues/100).
