import { describe, expect, it } from 'vitest';
import { extractVerdict } from '../../src/context/verdict.js';

describe('extractVerdict', () => {
  it('extracts PASS verdict from log content with markers', () => {
    const log = `Some task output here

<!-- VERDICT
PASS
VERDICT -->

More output`;
    expect(extractVerdict(log)).toBe('PASS');
  });

  it('extracts FAIL verdict from log content with markers', () => {
    const log = `Task output

<!-- VERDICT
FAIL
VERDICT -->`;
    expect(extractVerdict(log)).toBe('FAIL');
  });

  it('extracts multi-line verdict content', () => {
    const log = `<!-- VERDICT
FAIL
Some details about failure
VERDICT -->`;
    expect(extractVerdict(log)).toBe('FAIL\nSome details about failure');
  });

  it('returns null when no VERDICT markers present', () => {
    const log = 'Task output without any verdict markers';
    expect(extractVerdict(log)).toBeNull();
  });

  it('returns null when only opening marker is present', () => {
    const log = '<!-- VERDICT\nFAIL';
    expect(extractVerdict(log)).toBeNull();
  });

  it('returns null when content between markers is empty', () => {
    const log = '<!-- VERDICT\nVERDICT -->';
    expect(extractVerdict(log)).toBeNull();
  });

  it('returns null when content between markers is only whitespace', () => {
    const log = '<!-- VERDICT\n   \n\nVERDICT -->';
    expect(extractVerdict(log)).toBeNull();
  });

  it('uses last VERDICT block when multiple blocks exist', () => {
    const log = `<!-- VERDICT
FAIL
VERDICT -->

<!-- VERDICT
PASS
VERDICT -->`;
    expect(extractVerdict(log)).toBe('PASS');
  });

  it('trims whitespace from extracted verdict', () => {
    const log = `<!-- VERDICT
  PASS
VERDICT -->`;
    expect(extractVerdict(log)).toBe('PASS');
  });

  it('returns null for empty string', () => {
    expect(extractVerdict('')).toBeNull();
  });
});
