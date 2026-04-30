import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('node:child_process', () => ({
  spawnSync: vi.fn(),
}));

import { spawnSync } from 'node:child_process';
import {
  gitAdd,
  gitCommit,
  gitDiff,
  gitHasStagedChanges,
  gitRevParseHead,
} from '../../src/infra/git.js';

const mockSpawnSync = vi.mocked(spawnSync);

beforeEach(() => {
  mockSpawnSync.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('gitAdd', () => {
  it('calls git add -A', () => {
    mockSpawnSync.mockReturnValue({
      status: 0,
      stdout: '',
      stderr: '',
      pid: 1,
      output: [],
      signal: null,
    });
    gitAdd();
    expect(mockSpawnSync).toHaveBeenCalledWith('git', ['add', '-A'], {
      stdio: 'ignore',
    });
  });
});

describe('gitHasStagedChanges', () => {
  it('returns true when there are staged changes', () => {
    mockSpawnSync.mockReturnValue({
      status: 1,
      stdout: '',
      stderr: '',
      pid: 1,
      output: [],
      signal: null,
    });
    expect(gitHasStagedChanges()).toBe(true);
  });

  it('returns false when there are no staged changes', () => {
    mockSpawnSync.mockReturnValue({
      status: 0,
      stdout: '',
      stderr: '',
      pid: 1,
      output: [],
      signal: null,
    });
    expect(gitHasStagedChanges()).toBe(false);
  });
});

describe('gitCommit', () => {
  it('calls git commit with the given message', () => {
    mockSpawnSync.mockReturnValue({
      status: 0,
      stdout: '',
      stderr: '',
      pid: 1,
      output: [],
      signal: null,
    });
    gitCommit('test commit');
    expect(mockSpawnSync).toHaveBeenCalledWith(
      'git',
      ['commit', '-m', 'test commit'],
      { stdio: 'ignore' },
    );
  });
});

describe('gitDiff', () => {
  it('returns the diff output between base and HEAD', () => {
    mockSpawnSync.mockReturnValue({
      status: 0,
      stdout: 'diff --git a/file.ts',
      stderr: '',
      pid: 1,
      output: [],
      signal: null,
    });
    const result = gitDiff('abc123');
    expect(result).toBe('diff --git a/file.ts');
    expect(mockSpawnSync).toHaveBeenCalledWith(
      'git',
      ['diff', 'abc123..HEAD'],
      {
        encoding: 'utf-8',
        stdio: ['pipe', 'pipe', 'pipe'],
        maxBuffer: 50 * 1024 * 1024,
      },
    );
  });

  it('returns empty string when stdout is null', () => {
    mockSpawnSync.mockReturnValue({
      status: 0,
      stdout: null,
      stderr: '',
      pid: 1,
      output: [],
      signal: null,
    } as never);
    expect(gitDiff('abc123')).toBe('');
  });
});

describe('gitRevParseHead', () => {
  it('returns the trimmed HEAD hash', () => {
    mockSpawnSync.mockReturnValue({
      status: 0,
      stdout: 'abc123def\n',
      stderr: '',
      pid: 1,
      output: [],
      signal: null,
    });
    expect(gitRevParseHead()).toBe('abc123def');
  });
});
