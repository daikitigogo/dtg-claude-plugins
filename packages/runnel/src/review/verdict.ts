import { die, log } from '../infra/logger.js';
import type {
  ReviewConfig,
  Severity,
  Verdict,
  VerdictAction,
} from '../types.js';

const COUNTS_BLOCK_REGEX = /<!--\s*COUNTS\s+(\{[^}]*\})\s+COUNTS\s*-->/;
const SEVERITY_ORDER: Severity[] = ['critical', 'high', 'medium', 'low'];

export function parseVerdict(mergeLogContent: string): Verdict {
  const firstLine = mergeLogContent.split('\n')[0]?.trim() ?? '';
  const match = mergeLogContent.match(COUNTS_BLOCK_REGEX);
  if (!match) {
    die('REVIEW_MERGE_FAILED', `Unexpected verdict format: ${firstLine}`);
  }

  let counts: Record<string, unknown>;
  try {
    counts = JSON.parse(match[1]) as Record<string, unknown>;
  } catch {
    die('REVIEW_MERGE_FAILED', `Unexpected verdict format: ${match[0]}`);
  }

  const severities: Severity[] = [];
  for (const severity of SEVERITY_ORDER) {
    const value = counts[severity];
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
      die('REVIEW_MERGE_FAILED', `Unexpected verdict format: ${match[0]}`);
    }
    if (value > 0) severities.push(severity);
  }

  return { pass: severities.length === 0, severities };
}

export function shouldReject(
  detectedSeverities: string[],
  rejectOn: Severity[],
): boolean {
  return detectedSeverities.some((s) => rejectOn.includes(s as Severity));
}

/** Extract the `## Action plan` section from merge output. */
export function extractActionPlan(mergeLogContent: string): string {
  const marker = '## Action plan';
  const idx = mergeLogContent.indexOf(marker);
  if (idx === -1) return '';

  const body = mergeLogContent.slice(idx + marker.length);
  // End at the next `## ` heading (if any), otherwise take everything
  const nextHeading = body.search(/\n## /);
  const section = nextHeading === -1 ? body : body.slice(0, nextHeading);
  return section.trim();
}

export function handleVerdict(
  mergeLogContent: string,
  cfg: ReviewConfig,
  retry: number,
): VerdictAction {
  const { pass, severities } = parseVerdict(mergeLogContent);
  log(
    `Review verdict: ${pass ? 'PASS' : `FAIL:${severities.join(',')}`} (retry: ${retry})`,
  );

  if (pass) {
    log('Review PASSED');
    return 'pass';
  }

  if (cfg.rejectOn.length === 0) {
    log('No reject config, recording review result and proceeding');
    return 'accept';
  }

  if (!shouldReject(severities, cfg.rejectOn)) {
    log(
      `Review FAILED but not in reject.on (detected: ${severities.join(',')}, reject.on: ${cfg.rejectOn.join(',')})`,
    );
    return 'accept';
  }

  if (!cfg.fixAgent) {
    die('REVIEW_NO_FIX_CONFIG', 'FAILED, no fix config (manual fix required)');
  }

  if (cfg.maxRetries != null && retry >= cfg.maxRetries) {
    die(
      'REVIEW_MAX_RETRIES',
      `Max retries exceeded (maxRetries: ${cfg.maxRetries})`,
    );
  }

  return 'fix';
}
