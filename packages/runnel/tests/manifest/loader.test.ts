import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RunnelError } from '../../src/infra/logger.js';
import { loadManifest, validateManifest } from '../../src/manifest/loader.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeMinimalManifest() {
  return {
    flow: 'impl',
    tasks: [
      {
        id: 'task-1',
        prompt: './prompts/task-1.md',
        agent: 'runnel:impl',
        maxTurns: 20,
      },
    ],
  };
}

function makeFullManifest() {
  return {
    flow: 'impl',
    tasks: [
      {
        id: 'task-1',
        prompt: './prompts/task-1.md',
        agent: 'runnel:impl',
        maxTurns: 20,
        notify: true,
        verify: 'pnpm typecheck',
      },
    ],
    review: {
      maxTurns: 10,
      reject: {
        on: ['critical', 'high'],
        maxRetries: 3,
        fix: {
          agent: 'runnel:impl',
          maxTurns: 15,
        },
      },
      reviewers: ['runnel:reviewer-security', 'runnel:reviewer-quality'],
    },
    model: 'claude-opus-4',
    notify: 'echo done',
  };
}

// ---------------------------------------------------------------------------
// validateManifest
// ---------------------------------------------------------------------------

describe('validateManifest', () => {
  describe('valid inputs', () => {
    it('returns true for a minimal manifest (flow + tasks only)', () => {
      expect(validateManifest(makeMinimalManifest())).toBe(true);
    });

    it('returns true for a full manifest with review, model, notify', () => {
      expect(validateManifest(makeFullManifest())).toBe(true);
    });

    it('returns true when task has optional notify and verify', () => {
      const m = makeMinimalManifest();
      (m.tasks[0] as Record<string, unknown>).notify = false;
      (m.tasks[0] as Record<string, unknown>).verify = 'pnpm test';
      expect(validateManifest(m)).toBe(true);
    });

    it('returns true when review.reject.on contains all severity values', () => {
      const m = makeFullManifest();
      m.review.reject.on = ['critical', 'high', 'medium', 'low'];
      expect(validateManifest(m)).toBe(true);
    });
  });

  describe('missing required top-level fields', () => {
    it('returns false when flow is missing', () => {
      const m = makeMinimalManifest() as Record<string, unknown>;
      m.flow = undefined;
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when tasks is missing', () => {
      const m = makeMinimalManifest() as Record<string, unknown>;
      m.tasks = undefined;
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when tasks is empty array', () => {
      const m = makeMinimalManifest();
      m.tasks = [];
      expect(validateManifest(m)).toBe(false);
    });
  });

  describe('task field validation', () => {
    it('returns false when task is missing id', () => {
      const m = makeMinimalManifest();
      const task = m.tasks[0] as Record<string, unknown>;
      task.id = undefined;
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when task is missing prompt', () => {
      const m = makeMinimalManifest();
      const task = m.tasks[0] as Record<string, unknown>;
      task.prompt = undefined;
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when task is missing agent', () => {
      const m = makeMinimalManifest();
      const task = m.tasks[0] as Record<string, unknown>;
      task.agent = undefined;
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when task is missing maxTurns', () => {
      const m = makeMinimalManifest();
      const task = m.tasks[0] as Record<string, unknown>;
      task.maxTurns = undefined;
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when task id has uppercase letters', () => {
      const m = makeMinimalManifest();
      m.tasks[0].id = 'Task-1';
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when task id starts with a hyphen', () => {
      const m = makeMinimalManifest();
      m.tasks[0].id = '-task-1';
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when task id is empty string', () => {
      const m = makeMinimalManifest();
      m.tasks[0].id = '';
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when task id contains invalid chars', () => {
      const m = makeMinimalManifest();
      m.tasks[0].id = 'task_1';
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when task has additional properties', () => {
      const m = makeMinimalManifest();
      (m.tasks[0] as Record<string, unknown>).extra = 'nope';
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when task maxTurns is a string', () => {
      const m = makeMinimalManifest();
      (m.tasks[0] as Record<string, unknown>).maxTurns = '20';
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when task notify is not a boolean', () => {
      const m = makeMinimalManifest();
      (m.tasks[0] as Record<string, unknown>).notify = 'yes';
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when task verify is not a string', () => {
      const m = makeMinimalManifest();
      (m.tasks[0] as Record<string, unknown>).verify = 123;
      expect(validateManifest(m)).toBe(false);
    });
  });

  describe('review field validation', () => {
    it('returns false when review is missing maxTurns', () => {
      const m = makeFullManifest() as Record<string, unknown>;
      const review = { ...makeFullManifest().review } as Record<
        string,
        unknown
      >;
      review.maxTurns = undefined;
      m.review = review;
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when review is missing reject', () => {
      const m = makeFullManifest() as Record<string, unknown>;
      const review = { ...makeFullManifest().review } as Record<
        string,
        unknown
      >;
      review.reject = undefined;
      m.review = review;
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when review is missing reviewers', () => {
      const m = makeFullManifest() as Record<string, unknown>;
      const review = { ...makeFullManifest().review } as Record<
        string,
        unknown
      >;
      review.reviewers = undefined;
      m.review = review;
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when reviewers array is empty', () => {
      const m = makeFullManifest();
      m.review.reviewers = [];
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when reviewers contains a non-string element', () => {
      const m = makeFullManifest() as Record<string, unknown>;
      const review = { ...makeFullManifest().review } as Record<
        string,
        unknown
      >;
      review.reviewers = [{ agent: 'runnel:reviewer-security', label: 'sec' }];
      m.review = review;
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when review has additional properties', () => {
      const m = makeFullManifest() as Record<string, unknown>;
      m.review = { ...makeFullManifest().review, extra: 'nope' };
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when reject is missing on', () => {
      const m = makeFullManifest();
      const reject = m.review.reject as Record<string, unknown>;
      reject.on = undefined;
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when reject is missing maxRetries', () => {
      const m = makeFullManifest();
      const reject = m.review.reject as Record<string, unknown>;
      reject.maxRetries = undefined;
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when reject is missing fix', () => {
      const m = makeFullManifest();
      const reject = m.review.reject as Record<string, unknown>;
      reject.fix = undefined;
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when reject.fix is missing agent', () => {
      const m = makeFullManifest();
      const fix = m.review.reject.fix as Record<string, unknown>;
      fix.agent = undefined;
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when reject.fix is missing maxTurns', () => {
      const m = makeFullManifest();
      const fix = m.review.reject.fix as Record<string, unknown>;
      fix.maxTurns = undefined;
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when reject.fix has additional properties', () => {
      const m = makeFullManifest();
      (m.review.reject.fix as Record<string, unknown>).extra = 'nope';
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when reject has additional properties', () => {
      const m = makeFullManifest();
      (m.review.reject as Record<string, unknown>).extra = 'nope';
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when reject.on contains an invalid severity', () => {
      const m = makeFullManifest();
      (m.review.reject.on as unknown[]).push('warning');
      expect(validateManifest(m)).toBe(false);
    });
  });

  describe('top-level type checks', () => {
    it('returns false when model is a number', () => {
      const m = makeMinimalManifest() as Record<string, unknown>;
      m.model = 42;
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when notify is a boolean', () => {
      const m = makeMinimalManifest() as Record<string, unknown>;
      m.notify = true;
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when flow is a number', () => {
      const m = makeMinimalManifest() as Record<string, unknown>;
      m.flow = 42;
      expect(validateManifest(m)).toBe(false);
    });

    it('returns false when input is null', () => {
      expect(validateManifest(null)).toBe(false);
    });

    it('returns false when input is not an object', () => {
      expect(validateManifest('string')).toBe(false);
      expect(validateManifest(42)).toBe(false);
      expect(validateManifest([])).toBe(false);
    });

    it('returns false when top-level has additional properties', () => {
      const m = makeMinimalManifest() as Record<string, unknown>;
      m.extra = 'nope';
      expect(validateManifest(m)).toBe(false);
    });
  });
});

// ---------------------------------------------------------------------------
// loadManifest
// ---------------------------------------------------------------------------

describe('loadManifest', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = join(
      tmpdir(),
      `runnel-test-loader-${Date.now()}-${randomBytes(4).toString('hex')}`,
    );
    mkdirSync(tmpDir, { recursive: true });
  });

  afterEach(() => {
    // temp dirs are cleaned up by the OS eventually
  });

  it('loads and returns a valid manifest', () => {
    const manifest = makeMinimalManifest();
    writeFileSync(join(tmpDir, 'manifest.json'), JSON.stringify(manifest));

    const result = loadManifest(tmpDir);

    expect(result.flow).toBe('impl');
    expect(result.tasks).toHaveLength(1);
    expect(result.tasks[0].id).toBe('task-1');
  });

  it('loads and returns a full manifest preserving all fields', () => {
    const manifest = makeFullManifest();
    writeFileSync(join(tmpDir, 'manifest.json'), JSON.stringify(manifest));

    const result = loadManifest(tmpDir);

    expect(result.model).toBe('claude-opus-4');
    expect(result.notify).toBe('echo done');
    expect(result.review?.reviewers).toHaveLength(2);
    expect(result.review?.reviewers[0]).toBe('runnel:reviewer-security');
  });

  it('throws RunnelError with code INIT_MANIFEST_NOT_FOUND when manifest.json does not exist', () => {
    let caught: RunnelError | undefined;
    try {
      loadManifest(tmpDir);
    } catch (e) {
      caught = e as RunnelError;
    }
    expect(caught).toBeInstanceOf(RunnelError);
    expect(caught?.code).toBe('INIT_MANIFEST_NOT_FOUND');
  });

  it('throws when manifest.json contains invalid JSON', () => {
    writeFileSync(join(tmpDir, 'manifest.json'), '{ not valid json }');
    expect(() => loadManifest(tmpDir)).toThrow();
  });

  it('throws RunnelError with code INIT_MANIFEST_INVALID when manifest fails validation', () => {
    const invalid = { flow: 'impl' }; // missing tasks
    writeFileSync(join(tmpDir, 'manifest.json'), JSON.stringify(invalid));
    let caught: RunnelError | undefined;
    try {
      loadManifest(tmpDir);
    } catch (e) {
      caught = e as RunnelError;
    }
    expect(caught).toBeInstanceOf(RunnelError);
    expect(caught?.code).toBe('INIT_MANIFEST_INVALID');
  });

  it('throws RunnelError with descriptive message when validation fails', () => {
    const invalid = { flow: 'impl' };
    writeFileSync(join(tmpDir, 'manifest.json'), JSON.stringify(invalid));
    expect(() => loadManifest(tmpDir)).toThrowError(/invalid/i);
  });
});
