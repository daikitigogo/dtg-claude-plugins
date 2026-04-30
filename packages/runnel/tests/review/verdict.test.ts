import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RunnelError } from '../../src/infra/logger.js';
import {
  extractActionPlan,
  handleVerdict,
  parseVerdict,
  shouldReject,
} from '../../src/review/verdict.js';
import type { ReviewConfig } from '../../src/types.js';

const COUNTS_ALL_ZERO =
  '<!-- COUNTS {"critical":0,"high":0,"medium":0,"low":0} COUNTS -->';
const COUNTS_CRITICAL_HIGH =
  '<!-- COUNTS {"critical":1,"high":2,"medium":0,"low":0} COUNTS -->';
const COUNTS_LOW_ONLY =
  '<!-- COUNTS {"critical":0,"high":0,"medium":0,"low":3} COUNTS -->';
const COUNTS_ALL_NONZERO =
  '<!-- COUNTS {"critical":1,"high":2,"medium":3,"low":4} COUNTS -->';

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('parseVerdict', () => {
  it('returns pass=true when all counts are zero', () => {
    const result = parseVerdict(`${COUNTS_ALL_ZERO}\n\nNo findings.`);
    expect(result).toEqual({ pass: true, severities: [] });
  });

  it('returns pass=false with severities whose count > 0', () => {
    const result = parseVerdict(
      `${COUNTS_CRITICAL_HIGH}\n\n## Consolidated findings\n...`,
    );
    expect(result).toEqual({
      pass: false,
      severities: ['critical', 'high'],
    });
  });

  it('preserves severity order critical > high > medium > low', () => {
    const result = parseVerdict(COUNTS_ALL_NONZERO);
    expect(result).toEqual({
      pass: false,
      severities: ['critical', 'high', 'medium', 'low'],
    });
  });

  it('includes only non-zero severities', () => {
    const result = parseVerdict(COUNTS_LOW_ONLY);
    expect(result).toEqual({ pass: false, severities: ['low'] });
  });

  it('finds COUNTS block even when not on first line', () => {
    const result = parseVerdict(
      `# Report\n\n${COUNTS_CRITICAL_HIGH}\n\nDetails`,
    );
    expect(result.severities).toEqual(['critical', 'high']);
  });

  it('throws RunnelError with code REVIEW_MERGE_FAILED when COUNTS block is missing', () => {
    let caught: RunnelError | undefined;
    try {
      parseVerdict('No counts here\nat all');
    } catch (e) {
      caught = e as RunnelError;
    }
    expect(caught).toBeInstanceOf(RunnelError);
    expect(caught?.code).toBe('REVIEW_MERGE_FAILED');
    expect(caught?.message).toContain('Unexpected verdict format');
  });

  it('throws RunnelError when COUNTS block is missing (toThrow variant)', () => {
    expect(() => parseVerdict('No counts here\nat all')).toThrow(RunnelError);
    expect(() => parseVerdict('No counts here\nat all')).toThrow(
      'Unexpected verdict format',
    );
  });

  it('throws RunnelError with code REVIEW_MERGE_FAILED when COUNTS JSON is malformed', () => {
    let caught: RunnelError | undefined;
    try {
      parseVerdict('<!-- COUNTS {not valid json} COUNTS -->');
    } catch (e) {
      caught = e as RunnelError;
    }
    expect(caught?.code).toBe('REVIEW_MERGE_FAILED');
  });

  it('throws RunnelError when a severity key is missing', () => {
    expect(() =>
      parseVerdict('<!-- COUNTS {"critical":0,"high":0,"medium":0} COUNTS -->'),
    ).toThrow(RunnelError);
  });

  it('throws RunnelError when a severity value is not a non-negative integer', () => {
    expect(() =>
      parseVerdict(
        '<!-- COUNTS {"critical":-1,"high":0,"medium":0,"low":0} COUNTS -->',
      ),
    ).toThrow(RunnelError);
    expect(() =>
      parseVerdict(
        '<!-- COUNTS {"critical":"1","high":0,"medium":0,"low":0} COUNTS -->',
      ),
    ).toThrow(RunnelError);
    expect(() =>
      parseVerdict(
        '<!-- COUNTS {"critical":1.5,"high":0,"medium":0,"low":0} COUNTS -->',
      ),
    ).toThrow(RunnelError);
  });

  it('throws RunnelError for empty content', () => {
    expect(() => parseVerdict('')).toThrow(RunnelError);
  });
});

describe('shouldReject', () => {
  it('returns true when detected severity is in rejectOn list', () => {
    expect(shouldReject(['critical', 'high'], ['critical'])).toBe(true);
  });

  it('returns false when no detected severity is in rejectOn list', () => {
    expect(shouldReject(['low', 'medium'], ['critical', 'high'])).toBe(false);
  });

  it('returns false when detectedSeverities is empty', () => {
    expect(shouldReject([], ['critical'])).toBe(false);
  });

  it('returns false when rejectOn is empty', () => {
    expect(shouldReject(['critical'], [])).toBe(false);
  });
});

describe('extractActionPlan', () => {
  it('extracts action plan section from merge output', () => {
    const content = [
      COUNTS_CRITICAL_HIGH,
      '## Consolidated findings',
      'Some findings here',
      '## Action plan',
      '- file1.ts: fix the bug',
      '- file2.ts: update the test',
    ].join('\n');

    expect(extractActionPlan(content)).toBe(
      '- file1.ts: fix the bug\n- file2.ts: update the test',
    );
  });

  it('stops at next ## heading', () => {
    const content = [
      COUNTS_CRITICAL_HIGH,
      '## Action plan',
      '- fix stuff',
      '## Notes',
      'Some notes',
    ].join('\n');

    expect(extractActionPlan(content)).toBe('- fix stuff');
  });

  it('returns empty string when no action plan section exists', () => {
    const content = `${COUNTS_CRITICAL_HIGH}\nSome findings without plan`;
    expect(extractActionPlan(content)).toBe('');
  });

  it('returns empty string for PASS verdict with no plan', () => {
    expect(extractActionPlan(`${COUNTS_ALL_ZERO}\nAll good`)).toBe('');
  });

  it('handles action plan at end of content', () => {
    const content = '## Action plan\n- single item\n';
    expect(extractActionPlan(content)).toBe('- single item');
  });
});

describe('handleVerdict', () => {
  const baseCfg: ReviewConfig = {
    rejectOn: ['critical', 'high'],
    maxRetries: 3,
    fixAgent: 'fix-agent',
    fixMaxTurns: 5,
  };

  it('returns "pass" when all counts are zero', () => {
    const result = handleVerdict(`${COUNTS_ALL_ZERO}\ndetails`, baseCfg, 0);
    expect(result).toBe('pass');
  });

  it('returns "accept" when rejectOn is empty', () => {
    const cfg: ReviewConfig = { ...baseCfg, rejectOn: [] };
    const result = handleVerdict(`${COUNTS_CRITICAL_HIGH}\ndetails`, cfg, 0);
    expect(result).toBe('accept');
  });

  it('returns "accept" when severities do not match rejectOn', () => {
    const result = handleVerdict(`${COUNTS_LOW_ONLY}\ndetails`, baseCfg, 0);
    expect(result).toBe('accept');
  });

  it('returns "fix" when severities match rejectOn and fix agent exists', () => {
    const result = handleVerdict(
      `${COUNTS_CRITICAL_HIGH}\ndetails`,
      baseCfg,
      0,
    );
    expect(result).toBe('fix');
  });

  it('throws RunnelError with code REVIEW_NO_FIX_CONFIG when no fix agent', () => {
    const cfg: ReviewConfig = { ...baseCfg, fixAgent: undefined };
    let caught: RunnelError | undefined;
    try {
      handleVerdict(`${COUNTS_CRITICAL_HIGH}\ndetails`, cfg, 0);
    } catch (e) {
      caught = e as RunnelError;
    }
    expect(caught).toBeInstanceOf(RunnelError);
    expect(caught?.code).toBe('REVIEW_NO_FIX_CONFIG');
    expect(caught?.message).toContain('no fix config');
  });

  it('throws RunnelError when severities match rejectOn but no fix agent (toThrow)', () => {
    const cfg: ReviewConfig = { ...baseCfg, fixAgent: undefined };
    expect(() =>
      handleVerdict(`${COUNTS_CRITICAL_HIGH}\ndetails`, cfg, 0),
    ).toThrow(RunnelError);
    expect(() =>
      handleVerdict(`${COUNTS_CRITICAL_HIGH}\ndetails`, cfg, 0),
    ).toThrow('no fix config');
  });

  it('throws RunnelError with code REVIEW_MAX_RETRIES when max retries exceeded', () => {
    let caught: RunnelError | undefined;
    try {
      handleVerdict(`${COUNTS_CRITICAL_HIGH}\ndetails`, baseCfg, 3);
    } catch (e) {
      caught = e as RunnelError;
    }
    expect(caught).toBeInstanceOf(RunnelError);
    expect(caught?.code).toBe('REVIEW_MAX_RETRIES');
    expect(caught?.message).toContain('Max retries exceeded');
  });

  it('throws RunnelError when max retries exceeded (toThrow)', () => {
    expect(() =>
      handleVerdict(`${COUNTS_CRITICAL_HIGH}\ndetails`, baseCfg, 3),
    ).toThrow(RunnelError);
    expect(() =>
      handleVerdict(`${COUNTS_CRITICAL_HIGH}\ndetails`, baseCfg, 3),
    ).toThrow('Max retries exceeded');
  });

  it('returns "fix" when retry is below maxRetries', () => {
    const result = handleVerdict(
      `${COUNTS_CRITICAL_HIGH}\ndetails`,
      baseCfg,
      2,
    );
    expect(result).toBe('fix');
  });

  it('returns "fix" when maxRetries is undefined (no limit)', () => {
    const cfg: ReviewConfig = { ...baseCfg, maxRetries: undefined };
    const result = handleVerdict(`${COUNTS_CRITICAL_HIGH}\ndetails`, cfg, 100);
    expect(result).toBe('fix');
  });
});
