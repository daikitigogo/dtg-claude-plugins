import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { die } from '../infra/logger.js';
import type { Manifest } from '../types.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const ALLOWED_SEVERITIES = new Set(['critical', 'high', 'medium', 'low']);
const KEBAB_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const ALLOWED_TOP_LEVEL_KEYS = new Set([
  'flow',
  'tasks',
  'review',
  'model',
  'notify',
]);
const ALLOWED_TASK_KEYS = new Set([
  'id',
  'prompt',
  'agent',
  'maxTurns',
  'notify',
  'verify',
]);
const ALLOWED_REVIEW_KEYS = new Set(['maxTurns', 'reject', 'reviewers']);
const ALLOWED_REJECT_KEYS = new Set(['on', 'maxRetries', 'fix']);
const ALLOWED_FIX_KEYS = new Set(['agent', 'maxTurns']);

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasNoExtraKeys(
  obj: Record<string, unknown>,
  allowed: Set<string>,
): boolean {
  return Object.keys(obj).every((k) => allowed.has(k));
}

function validateFix(value: unknown): boolean {
  if (!isObject(value)) return false;
  if (!hasNoExtraKeys(value, ALLOWED_FIX_KEYS)) return false;
  if (typeof value.agent !== 'string') return false;
  if (typeof value.maxTurns !== 'number') return false;
  return true;
}

function validateReject(value: unknown): boolean {
  if (!isObject(value)) return false;
  if (!hasNoExtraKeys(value, ALLOWED_REJECT_KEYS)) return false;

  // required: on
  const on = value.on;
  if (!Array.isArray(on)) return false;
  if (!on.every((s) => typeof s === 'string' && ALLOWED_SEVERITIES.has(s))) {
    return false;
  }

  // required: maxRetries
  if (typeof value.maxRetries !== 'number') return false;

  // required: fix
  if (!validateFix(value.fix)) return false;

  return true;
}

function validateReview(value: unknown): boolean {
  if (!isObject(value)) return false;
  if (!hasNoExtraKeys(value, ALLOWED_REVIEW_KEYS)) return false;

  // required fields
  if (typeof value.maxTurns !== 'number') return false;
  if (!validateReject(value.reject)) return false;

  // required: reviewers (non-empty string array)
  const reviewers = value.reviewers;
  if (!Array.isArray(reviewers)) return false;
  if (reviewers.length === 0) return false;
  if (!reviewers.every((r) => typeof r === 'string')) return false;

  return true;
}

function validateTask(value: unknown): boolean {
  if (!isObject(value)) return false;
  if (!hasNoExtraKeys(value, ALLOWED_TASK_KEYS)) return false;

  // required fields
  if (typeof value.id !== 'string') return false;
  if (!KEBAB_PATTERN.test(value.id)) return false;
  if (typeof value.prompt !== 'string') return false;
  if (typeof value.agent !== 'string') return false;
  if (typeof value.maxTurns !== 'number') return false;

  // optional fields
  if ('notify' in value && typeof value.notify !== 'boolean') return false;
  if ('verify' in value && typeof value.verify !== 'string') return false;

  return true;
}

// ---------------------------------------------------------------------------
// Exported: validateManifest
// ---------------------------------------------------------------------------

export function validateManifest(value: unknown): value is Manifest {
  if (!isObject(value)) return false;
  if (!hasNoExtraKeys(value, ALLOWED_TOP_LEVEL_KEYS)) return false;

  // required: flow
  if (typeof value.flow !== 'string') return false;

  // required: tasks (non-empty array)
  const tasks = value.tasks;
  if (!Array.isArray(tasks)) return false;
  if (tasks.length === 0) return false;
  if (!tasks.every(validateTask)) return false;

  // optional: review
  if ('review' in value && !validateReview(value.review)) return false;

  // optional: model
  if ('model' in value && typeof value.model !== 'string') return false;

  // optional: notify
  if ('notify' in value && typeof value.notify !== 'string') return false;

  return true;
}

// ---------------------------------------------------------------------------
// Exported: loadManifest
// ---------------------------------------------------------------------------

export function loadManifest(runDir: string): Manifest {
  const manifestFile = join(runDir, 'manifest.json');

  let raw: string;
  try {
    raw = readFileSync(manifestFile, 'utf-8');
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      die(
        'INIT_MANIFEST_NOT_FOUND',
        `manifest.json not found at "${manifestFile}"`,
      );
    }
    throw err;
  }

  const parsed: unknown = JSON.parse(raw);

  if (!validateManifest(parsed)) {
    die(
      'INIT_MANIFEST_INVALID',
      `Invalid manifest.json at "${manifestFile}": schema validation failed`,
    );
  }

  return parsed;
}
