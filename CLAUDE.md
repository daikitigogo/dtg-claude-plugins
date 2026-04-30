# CLAUDE.md - dtg-claude-plugins

## Language Policy

- All project assets MUST be written in **English**:
  - CLAUDE.md
  - Skills (SKILL.md)
  - Agents (.md)
  - Knowledge (.md)
  - Source code comments and log messages
  - Schemas (descriptions, titles)
  - Plugin manifests (plugin.json)
- User-facing conversation language follows the global CLAUDE.md settings.

## Architecture

Monorepo — see each `packages/*/CLAUDE.md` for package-specific details.

## Branch Strategy

- **`main`**: Production branch. Plugin users consume this branch directly.
- **`dev`**: Development branch. All feature work starts here.
- Feature branches are created from `dev` and merged back into `dev` via PR.
- `dev` is merged into `main` via PR when ready to release.
- Never push directly to `main` or `dev`.

## Release Flow

Releases are automated via [release-please](https://github.com/googleapis/release-please). Use the `release-flow` skill to drive the full dev→main flow; the Release PR is always **manually merged** after review.

- Commit messages MUST follow Conventional Commits. Scope must match a package component (`runnel`, `silo`, …): `feat(<scope>):` → minor, `fix(<scope>):` → patch, `!` or `BREAKING CHANGE:` → major (minor while `0.x`).
- **Local `npx tsup` is not required** — `dist/` is rebuilt by CI at release time.

## Merge Checks
<!-- Do not rename this heading — the /merge-pr skill uses it as a search key. -->

Merge-time checks referenced by `/merge-pr` (Design Doc Deviation Check, Pre-merge Checks) are defined in [docs/merge-checks.md](docs/merge-checks.md).

## Pre-commit Verification

After modifying source code (`src/` or `tests/`), always run the following before committing:

1. `pnpm lint:fix` — auto-fix lint issues across all packages
2. `pnpm check` — runs typecheck, lint, oxlint, and tests for all packages

Do not commit until both commands pass cleanly.

## Issue Labeling

When creating issues with `gh issue create`, always attach the appropriate labels:

- **Plugin label** (required): `plugin:runnel`. Omit only for repo-wide issues.
- **Type label**: `bug` for defects, `enhancement` for new features or improvements.

## GitHub Templates

When creating PRs or issues, check `.github/` for templates and follow their format if present.

## Reference

- [Claude CLI verified behavior](docs/claude-cli-specs.md) — empirically verified `claude -p` flags, skill discovery, invocation triggers, etc.
