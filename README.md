# dtg-claude-plugins

A plugin marketplace for [Claude Code](https://docs.anthropic.com/en/docs/claude-code) — providing task orchestration and knowledge management for AI-assisted development.

## Plugins

### [runnel](packages/runnel/)

A task orchestrator that automates agent execution with built-in quality assurance loops. Each development phase (spec, design, impl, e2e) gets its own "execute → verify → review → fix" cycle, powered by fresh `claude -p` agents and a Node.js control process.

### [silo](packages/silo/)

Create atomic, project-scoped knowledge skills that Claude auto-consults during relevant tasks. Capture the judgment calls and best practices that sit between "an LLM already knows this" and "a linter catches this."

## Installation

Add this marketplace to Claude Code, then install individual plugins:

```
/plugin marketplace add daikitigogo/dtg-claude-plugins
/plugin install runnel
/plugin install silo
```

## Development

This is a pnpm monorepo.

```sh
pnpm install
pnpm check    # typecheck + lint + oxlint + test
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for branch strategy, commit conventions, and PR guidelines.

## License

[MIT](LICENSE)
