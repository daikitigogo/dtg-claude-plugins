import designerMd from '../../agents/designer.md';
import e2eDevMd from '../../agents/e2e-dev.md';
import reviewMergerMd from '../../agents/review-merger.md';
import reviewerClarityMd from '../../agents/reviewer-clarity.md';
import reviewerCompletenessMd from '../../agents/reviewer-completeness.md';
import reviewerConsistencyMd from '../../agents/reviewer-consistency.md';
import reviewerContextMd from '../../agents/reviewer-context.md';
import reviewerConventionsMd from '../../agents/reviewer-conventions.md';
import reviewerCorrectnessMd from '../../agents/reviewer-correctness.md';
import reviewerCoverageMd from '../../agents/reviewer-coverage.md';
import reviewerDiffQualityMd from '../../agents/reviewer-diff-quality.md';
import reviewerFeasibilityMd from '../../agents/reviewer-feasibility.md';
import reviewerMaintainabilityMd from '../../agents/reviewer-maintainability.md';
import reviewerPerformanceMd from '../../agents/reviewer-performance.md';
import reviewerReliabilityMd from '../../agents/reviewer-reliability.md';
import reviewerSecurityMd from '../../agents/reviewer-security.md';
import reviewerTestabilityMd from '../../agents/reviewer-testability.md';
import specWriterMd from '../../agents/spec-writer.md';
import tddMd from '../../agents/tdd.md';

/** Parse the `tools` array from a YAML frontmatter block. */
function parseTools(md: string): string[] {
  const match = /^---\n([\s\S]*?)\n---/.exec(md);
  if (!match) return [];
  const frontmatter = match[1];
  const toolsLine = /^tools:\s*(.+)$/m.exec(frontmatter);
  if (!toolsLine) return [];
  try {
    const parsed = JSON.parse(toolsLine[1]) as unknown;
    if (
      Array.isArray(parsed) &&
      parsed.every((t): t is string => typeof t === 'string')
    ) {
      return parsed;
    }
  } catch {
    // fall through
  }
  return [];
}

/**
 * Compile-time map from full agent name (e.g. "runnel:review-merger") to
 * the tools array declared in the agent's YAML frontmatter.
 */
export const AGENT_TOOLS_REGISTRY: Map<string, string[]> = new Map([
  ['runnel:review-merger', parseTools(reviewMergerMd)],
  ['runnel:reviewer-correctness', parseTools(reviewerCorrectnessMd)],
  ['runnel:reviewer-context', parseTools(reviewerContextMd)],
  ['runnel:reviewer-coverage', parseTools(reviewerCoverageMd)],
  ['runnel:reviewer-maintainability', parseTools(reviewerMaintainabilityMd)],
  ['runnel:reviewer-security', parseTools(reviewerSecurityMd)],
  ['runnel:reviewer-conventions', parseTools(reviewerConventionsMd)],
  ['runnel:reviewer-completeness', parseTools(reviewerCompletenessMd)],
  ['runnel:reviewer-consistency', parseTools(reviewerConsistencyMd)],
  ['runnel:reviewer-performance', parseTools(reviewerPerformanceMd)],
  ['runnel:reviewer-reliability', parseTools(reviewerReliabilityMd)],
  ['runnel:reviewer-testability', parseTools(reviewerTestabilityMd)],
  ['runnel:reviewer-diff-quality', parseTools(reviewerDiffQualityMd)],
  ['runnel:reviewer-clarity', parseTools(reviewerClarityMd)],
  ['runnel:reviewer-feasibility', parseTools(reviewerFeasibilityMd)],
  ['runnel:tdd', parseTools(tddMd)],
  ['runnel:designer', parseTools(designerMd)],
  ['runnel:spec-writer', parseTools(specWriterMd)],
  ['runnel:e2e-dev', parseTools(e2eDevMd)],
]);

/**
 * Look up the allowed tools for an agent by its full name.
 * Returns `undefined` when the agent is not registered — callers should
 * omit `--tools` in that case (safe fallback for future unregistered agents).
 */
export function getAgentTools(agentName: string): string[] | undefined {
  return AGENT_TOOLS_REGISTRY.get(agentName);
}
