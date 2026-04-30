import { describe, expect, it } from 'vitest';
import {
  VERIFY_MAX_RETRIES,
  expandTilde,
  runShellCommand,
} from '../../src/infra/process.js';

describe('VERIFY_MAX_RETRIES', () => {
  it('is 3', () => {
    expect(VERIFY_MAX_RETRIES).toBe(3);
  });
});

describe('expandTilde', () => {
  it('expands ~ to home directory', () => {
    const result = expandTilde('~/bin/notifier');
    expect(result).toMatch(/^\/.*\/bin\/notifier$/);
    expect(result).not.toContain('~');
  });

  it('does not modify paths without tilde', () => {
    expect(expandTilde('/usr/bin/cmd')).toBe('/usr/bin/cmd');
  });

  it('does not modify empty string', () => {
    expect(expandTilde('')).toBe('');
  });
});

describe('runShellCommand', () => {
  it('returns success and output for a passing command', () => {
    const result = runShellCommand('echo hello');
    expect(result.success).toBe(true);
    expect(result.output).toContain('hello');
  });

  it('returns failure for a failing command', () => {
    const result = runShellCommand('exit 1');
    expect(result.success).toBe(false);
  });

  it('captures stderr in output', () => {
    const result = runShellCommand('echo err >&2');
    expect(result.output).toContain('err');
  });
});
