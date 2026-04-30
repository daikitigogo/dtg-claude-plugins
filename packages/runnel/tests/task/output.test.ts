import { describe, expect, it } from 'vitest';
import {
  OUTPUT_INSTRUCTION_TEMPLATE,
  buildOutputInstruction,
  extractOutput,
} from '../../src/task/output.js';

describe('extractOutput', () => {
  it('extracts deliverable from text containing OUTPUT markers', () => {
    const text = `Some narrative

<!-- OUTPUT
# Design Doc

Section content
OUTPUT -->

VERDICT: PASS`;

    const result = extractOutput(text);
    expect(result).toBe('# Design Doc\n\nSection content');
  });

  it('returns null when no OUTPUT markers present', () => {
    expect(extractOutput('just narrative without markers')).toBeNull();
  });

  it('returns null when only opening marker is present', () => {
    expect(extractOutput('<!-- OUTPUT\nstarted but never closed')).toBeNull();
  });

  it('returns null when block is empty', () => {
    expect(extractOutput('<!-- OUTPUT\n   \nOUTPUT -->')).toBeNull();
  });

  it('uses last start marker when multiple OUTPUT blocks exist', () => {
    const text = `Example for the agent:
<!-- OUTPUT
example deliverable
OUTPUT -->

Now the real one:
<!-- OUTPUT
real deliverable
OUTPUT -->`;

    const result = extractOutput(text);
    expect(result).toBe('real deliverable');
  });

  it('preserves internal whitespace and trims surrounding whitespace', () => {
    const text = `<!-- OUTPUT

# Heading

- item 1
- item 2

OUTPUT -->`;

    const result = extractOutput(text);
    expect(result).toBe('# Heading\n\n- item 1\n- item 2');
  });
});

describe('buildOutputInstruction', () => {
  it('substitutes the output file path into the template', () => {
    const result = buildOutputInstruction('/run/outputs/t1.md');
    expect(result).toContain('/run/outputs/t1.md');
    expect(result).toContain('<!-- OUTPUT');
    expect(result).toContain('OUTPUT -->');
  });

  it('mentions the OUTPUT contract requirement', () => {
    const result = buildOutputInstruction('/x.md');
    expect(result).toMatch(/Required/i);
  });
});

describe('OUTPUT_INSTRUCTION_TEMPLATE', () => {
  it('contains OUTPUT markers in template form', () => {
    expect(OUTPUT_INSTRUCTION_TEMPLATE).toContain('OUTPUT');
    expect(OUTPUT_INSTRUCTION_TEMPLATE).toContain('{{outputFile}}');
  });
});
