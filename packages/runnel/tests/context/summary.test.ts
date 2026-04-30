import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  SUMMARY_INSTRUCTION,
  buildPromptWithContext,
  extractSummary,
  loadAccumulatedContext,
  saveSummary,
} from '../../src/context/summary.js';

describe('extractSummary', () => {
  it('extracts summary from text containing CONTEXT_SUMMARY markers', () => {
    const text = `Some output here

<!-- CONTEXT_SUMMARY
## Files Explored
- src/foo.ts — main module
CONTEXT_SUMMARY -->

More text after`;

    const result = extractSummary(text);
    expect(result).toBe('## Files Explored\n- src/foo.ts — main module');
  });

  it('returns null when no CONTEXT_SUMMARY markers present', () => {
    const text = 'Just regular output without any markers';
    expect(extractSummary(text)).toBeNull();
  });

  it('returns null when only opening marker is present', () => {
    const text = '<!-- CONTEXT_SUMMARY\nsome content';
    expect(extractSummary(text)).toBeNull();
  });

  it('handles multiple sections in summary', () => {
    const text = `output
<!-- CONTEXT_SUMMARY
## Files Explored
- src/a.ts — module A

## Architecture Understanding
- Uses MVC pattern

## Files Modified
- src/b.ts — added new function
CONTEXT_SUMMARY -->`;

    const result = extractSummary(text);
    expect(result).toContain('## Files Explored');
    expect(result).toContain('## Architecture Understanding');
    expect(result).toContain('## Files Modified');
  });

  it('trims whitespace from extracted summary', () => {
    const text = `<!-- CONTEXT_SUMMARY
  content with leading space
CONTEXT_SUMMARY -->`;

    const result = extractSummary(text);
    expect(result).toBe('content with leading space');
  });

  it('uses last start marker when multiple CONTEXT_SUMMARY blocks exist', () => {
    const text = `Here is an example:
<!-- CONTEXT_SUMMARY
## Files Explored
- example.ts
CONTEXT_SUMMARY -->

Now here is the real one:
<!-- CONTEXT_SUMMARY
## Files Explored
- real.ts — the actual file
CONTEXT_SUMMARY -->`;

    const result = extractSummary(text);
    expect(result).toContain('real.ts');
    expect(result).not.toContain('example.ts');
  });
});

describe('saveSummary', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = join(
      tmpdir(),
      `runnel-test-summary-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
    mkdirSync(tmpDir, { recursive: true });
  });

  it('writes summary to {taskId}.md in context dir', () => {
    saveSummary(tmpDir, 'task-1', '## Files\n- src/a.ts');

    const content = readFileSync(join(tmpDir, 'task-1.md'), 'utf-8');
    expect(content).toBe('## Files\n- src/a.ts');
  });

  it('overwrites existing summary file', () => {
    saveSummary(tmpDir, 'task-1', 'old summary');
    saveSummary(tmpDir, 'task-1', 'new summary');

    const content = readFileSync(join(tmpDir, 'task-1.md'), 'utf-8');
    expect(content).toBe('new summary');
  });

  it('throws on taskId with path traversal characters', () => {
    expect(() => saveSummary(tmpDir, '../etc/passwd', 'evil')).toThrow(
      'Invalid taskId',
    );
  });

  it('throws on taskId with dots', () => {
    expect(() => saveSummary(tmpDir, 'task..1', 'evil')).toThrow(
      'Invalid taskId',
    );
  });

  it('allows taskId with alphanumeric, hyphens, and underscores', () => {
    expect(() => saveSummary(tmpDir, 'task-1_foo', 'valid')).not.toThrow();
  });
});

describe('loadAccumulatedContext', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = join(
      tmpdir(),
      `runnel-test-summary-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
    mkdirSync(tmpDir, { recursive: true });
  });

  it('returns empty string when no completed tasks', () => {
    const result = loadAccumulatedContext(tmpDir, []);
    expect(result).toBe('');
  });

  it('returns empty string when summary files do not exist', () => {
    const result = loadAccumulatedContext(tmpDir, ['task-1']);
    expect(result).toBe('');
  });

  it('loads and concatenates summaries for completed tasks', () => {
    writeFileSync(join(tmpDir, 'task-1.md'), 'Summary for task 1');
    writeFileSync(join(tmpDir, 'task-2.md'), 'Summary for task 2');

    const result = loadAccumulatedContext(tmpDir, ['task-1', 'task-2']);
    expect(result).toContain('### Task: task-1 (completed)');
    expect(result).toContain('Summary for task 1');
    expect(result).toContain('### Task: task-2 (completed)');
    expect(result).toContain('Summary for task 2');
  });

  it('skips tasks whose summary file does not exist', () => {
    writeFileSync(join(tmpDir, 'task-1.md'), 'Summary 1');

    const result = loadAccumulatedContext(tmpDir, ['task-1', 'task-missing']);
    expect(result).toContain('### Task: task-1 (completed)');
    expect(result).not.toContain('task-missing');
  });

  it('throws on taskId with path traversal characters', () => {
    expect(() => loadAccumulatedContext(tmpDir, ['../etc/passwd'])).toThrow(
      'Invalid taskId',
    );
  });

  it('preserves task order', () => {
    writeFileSync(join(tmpDir, 'task-a.md'), 'A');
    writeFileSync(join(tmpDir, 'task-b.md'), 'B');
    writeFileSync(join(tmpDir, 'task-c.md'), 'C');

    const result = loadAccumulatedContext(tmpDir, [
      'task-a',
      'task-b',
      'task-c',
    ]);
    const indexA = result.indexOf('task-a');
    const indexB = result.indexOf('task-b');
    const indexC = result.indexOf('task-c');
    expect(indexA).toBeLessThan(indexB);
    expect(indexB).toBeLessThan(indexC);
  });
});

describe('buildPromptWithContext', () => {
  it('returns original prompt when accumulated context is empty', () => {
    const result = buildPromptWithContext('original prompt', '');
    expect(result).toBe('original prompt');
  });

  it('prepends context section to prompt', () => {
    const context = '### Task: task-1 (completed)\nSummary 1';
    const result = buildPromptWithContext('original prompt', context);

    expect(result).toContain('## Prior Task Context');
    expect(result).toContain(context);
    expect(result).toContain('original prompt');
    // Context should appear before the original prompt
    expect(result.indexOf('Prior Task Context')).toBeLessThan(
      result.indexOf('original prompt'),
    );
  });
});

describe('SUMMARY_INSTRUCTION', () => {
  it('contains CONTEXT_SUMMARY markers', () => {
    expect(SUMMARY_INSTRUCTION).toContain('CONTEXT_SUMMARY');
  });

  it('is a non-empty string', () => {
    expect(SUMMARY_INSTRUCTION.length).toBeGreaterThan(0);
  });
});
