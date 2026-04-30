# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in this project, please report it responsibly.

**Please do NOT open a public issue for security vulnerabilities.**

Instead, use [GitHub Security Advisories](https://github.com/daikitigogo/dtg-claude-plugins/security/advisories/new) to report privately. Include:

- A description of the vulnerability
- Steps to reproduce the issue
- Potential impact assessment

I will try to respond as soon as possible and work with you to address the issue before any public disclosure.

## Security Considerations

### Plugin-Specific Risks

This project provides Claude Code plugins that orchestrate AI agents. Users should be aware of the following:

- **Agent Execution**: runnel executes tasks via `claude -p` with `--dangerously-skip-permissions`, meaning agents can run arbitrary shell commands, edit files, and access the network without interactive approval.
- **Trusted Sources Only**: Only use workflow definitions (manifests, task MDs) and agent configurations from trusted sources. Malicious definitions could lead to arbitrary code execution.
- **Session Logs**: Run artifacts in `.runnel/runs/` may contain sensitive information from your project.

## Supported Versions

Only the latest release on the `main` branch is supported with security updates.
