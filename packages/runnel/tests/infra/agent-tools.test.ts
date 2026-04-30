import { describe, expect, it } from 'vitest';
import {
  AGENT_TOOLS_REGISTRY,
  getAgentTools,
} from '../../src/infra/agent-tools.js';

const EXPECTED_AGENTS = [
  'runnel:review-merger',
  'runnel:reviewer-correctness',
  'runnel:reviewer-context',
  'runnel:reviewer-coverage',
  'runnel:reviewer-maintainability',
  'runnel:reviewer-security',
  'runnel:reviewer-conventions',
  'runnel:reviewer-completeness',
  'runnel:reviewer-consistency',
  'runnel:reviewer-performance',
  'runnel:reviewer-reliability',
  'runnel:reviewer-testability',
  'runnel:reviewer-diff-quality',
  'runnel:reviewer-clarity',
  'runnel:reviewer-feasibility',
  'runnel:tdd',
  'runnel:designer',
  'runnel:spec-writer',
  'runnel:e2e-dev',
] as const;

describe('AGENT_TOOLS_REGISTRY', () => {
  it('contains all expected agent names', () => {
    for (const name of EXPECTED_AGENTS) {
      expect(AGENT_TOOLS_REGISTRY.has(name), `missing agent: ${name}`).toBe(
        true,
      );
    }
  });

  it('has exactly the expected number of entries', () => {
    expect(AGENT_TOOLS_REGISTRY.size).toBe(EXPECTED_AGENTS.length);
  });
});

describe('getAgentTools', () => {
  it('returns tools for runnel:review-merger', () => {
    expect(getAgentTools('runnel:review-merger')).toEqual([
      'Read',
      'Grep',
      'Glob',
      'Bash',
    ]);
  });

  it('returns tools for runnel:e2e-dev', () => {
    expect(getAgentTools('runnel:e2e-dev')).toEqual([
      'Read',
      'Write',
      'Edit',
      'Bash',
      'Grep',
      'Glob',
      'Skill',
    ]);
  });

  it('returns tools for runnel:reviewer-conventions (includes Skill)', () => {
    const tools = getAgentTools('runnel:reviewer-conventions');
    expect(tools).toContain('Skill');
    expect(tools).toContain('Bash');
  });

  it('returns tools for runnel:designer (Read, Grep, Glob, Skill)', () => {
    expect(getAgentTools('runnel:designer')).toEqual([
      'Read',
      'Grep',
      'Glob',
      'Skill',
    ]);
  });

  it('returns undefined for unknown agent', () => {
    expect(getAgentTools('unknown:agent')).toBeUndefined();
  });

  it('returns undefined for empty string', () => {
    expect(getAgentTools('')).toBeUndefined();
  });

  it('returns undefined for agent name without plugin prefix', () => {
    expect(getAgentTools('review-merger')).toBeUndefined();
  });

  it('returns a non-empty array for all registered agents', () => {
    for (const [name, tools] of AGENT_TOOLS_REGISTRY) {
      expect(tools.length, `empty tools for ${name}`).toBeGreaterThan(0);
    }
  });

  it('all tool names are non-empty strings', () => {
    for (const [name, tools] of AGENT_TOOLS_REGISTRY) {
      for (const tool of tools) {
        expect(typeof tool, `non-string tool in ${name}`).toBe('string');
        expect(tool.length, `empty tool name in ${name}`).toBeGreaterThan(0);
      }
    }
  });
});
