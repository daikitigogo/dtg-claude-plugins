# Contributing

Thank you for your interest in contributing to dtg-claude-plugins!

## Getting Started

1. Fork this repository
2. Clone your fork
3. Install dependencies: `pnpm install`
4. Create a feature branch from `dev`: `git checkout -b feat/your-feature dev`

## Development Workflow

### Branch Strategy

- Feature branches are created from `dev`
- Feature branches are merged into `dev` via PR
- `dev` is merged into `main` when ready to release

### Commit Messages

We use [Conventional Commits](https://www.conventionalcommits.org/). Scope must match a package name.

```
feat(runnel): add new flow type
fix(silo): handle edge case in skill creation
docs(runnel): update README
```

### Before Submitting a PR

Run the full check suite:

```sh
pnpm lint:fix   # auto-fix lint issues
pnpm check      # typecheck + lint + oxlint + test
```

Both must pass cleanly before committing.

## Reporting Issues

- Use the [bug report template](.github/ISSUE_TEMPLATE/bug_report.md) for defects
- Use the [feature request template](.github/ISSUE_TEMPLATE/feature_request.md) for enhancements

## Code of Conduct

This project follows the [Contributor Covenant Code of Conduct](CODE_OF_CONDUCT.md).

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).
