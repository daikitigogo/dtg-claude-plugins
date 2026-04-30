#!/usr/bin/env node

// src/index.ts
import { mkdirSync, readFileSync as readFileSync7, rmSync } from "fs";
import { join as join9, resolve } from "path";

// src/infra/git.ts
import { spawnSync } from "child_process";
function gitAdd() {
  spawnSync("git", ["add", "-A"], { stdio: "ignore" });
}
function gitHasUncommittedChanges() {
  const result = spawnSync("git", ["status", "--porcelain"], {
    encoding: "utf-8",
    stdio: ["pipe", "pipe", "pipe"]
  });
  return (result.stdout ?? "").trim().length > 0;
}
function gitHasStagedChanges() {
  const result = spawnSync("git", ["diff", "--cached", "--quiet"], {
    stdio: "ignore"
  });
  return result.status !== 0;
}
function gitCommit(message) {
  spawnSync("git", ["commit", "-m", message], { stdio: "ignore" });
}
function gitDiff(base) {
  const result = spawnSync("git", ["diff", `${base}..HEAD`], {
    encoding: "utf-8",
    stdio: ["pipe", "pipe", "pipe"],
    maxBuffer: 50 * 1024 * 1024
  });
  return result.stdout ?? "";
}
function gitRevParseHead() {
  const result = spawnSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf-8",
    stdio: ["pipe", "pipe", "pipe"]
  });
  return (result.stdout ?? "").trim();
}

// src/infra/logger.ts
var RunnelError = class extends Error {
  constructor(code, message) {
    super(`${code}: ${message}`);
    this.code = code;
    this.name = "RunnelError";
  }
};
var RunnelStop = class extends Error {
  constructor(message) {
    super(message);
    this.name = "RunnelStop";
  }
};
function log(...args) {
  const timestamp = (/* @__PURE__ */ new Date()).toISOString().replace("T", " ").replace("Z", "");
  console.log(`[${timestamp}]`, ...args);
}
function die(code, message) {
  log(`ERROR [${code}] ${message}`);
  throw new RunnelError(code, message);
}

// src/infra/notify.ts
import { execFileSync } from "child_process";
import { constants, accessSync } from "fs";

// src/infra/process.ts
import { spawnSync as spawnSync2 } from "child_process";
import { homedir } from "os";
var VERIFY_MAX_RETRIES = 3;
function expandTilde(filePath) {
  if (filePath.startsWith("~")) {
    return filePath.replace(/^~/, homedir());
  }
  return filePath;
}
function runShellCommand(command) {
  const result = spawnSync2("bash", ["-c", command], {
    encoding: "utf-8",
    stdio: ["pipe", "pipe", "pipe"]
  });
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  return { success: result.status === 0, output };
}

// src/infra/notify.ts
function notify(command, message) {
  if (!command) return;
  const expanded = expandTilde(command);
  try {
    accessSync(expanded, constants.X_OK);
  } catch {
    return;
  }
  try {
    execFileSync(expanded, [message], { stdio: "ignore" });
  } catch {
  }
}

// src/manifest/loader.ts
import { readFileSync } from "fs";
import { join } from "path";
var ALLOWED_SEVERITIES = /* @__PURE__ */ new Set(["critical", "high", "medium", "low"]);
var KEBAB_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
var ALLOWED_TOP_LEVEL_KEYS = /* @__PURE__ */ new Set([
  "flow",
  "tasks",
  "review",
  "model",
  "notify"
]);
var ALLOWED_TASK_KEYS = /* @__PURE__ */ new Set([
  "id",
  "prompt",
  "agent",
  "maxTurns",
  "notify",
  "verify"
]);
var ALLOWED_REVIEW_KEYS = /* @__PURE__ */ new Set(["maxTurns", "reject", "reviewers"]);
var ALLOWED_REJECT_KEYS = /* @__PURE__ */ new Set(["on", "maxRetries", "fix"]);
var ALLOWED_FIX_KEYS = /* @__PURE__ */ new Set(["agent", "maxTurns"]);
function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function hasNoExtraKeys(obj, allowed) {
  return Object.keys(obj).every((k) => allowed.has(k));
}
function validateFix(value) {
  if (!isObject(value)) return false;
  if (!hasNoExtraKeys(value, ALLOWED_FIX_KEYS)) return false;
  if (typeof value.agent !== "string") return false;
  if (typeof value.maxTurns !== "number") return false;
  return true;
}
function validateReject(value) {
  if (!isObject(value)) return false;
  if (!hasNoExtraKeys(value, ALLOWED_REJECT_KEYS)) return false;
  const on = value.on;
  if (!Array.isArray(on)) return false;
  if (!on.every((s) => typeof s === "string" && ALLOWED_SEVERITIES.has(s))) {
    return false;
  }
  if (typeof value.maxRetries !== "number") return false;
  if (!validateFix(value.fix)) return false;
  return true;
}
function validateReview(value) {
  if (!isObject(value)) return false;
  if (!hasNoExtraKeys(value, ALLOWED_REVIEW_KEYS)) return false;
  if (typeof value.maxTurns !== "number") return false;
  if (!validateReject(value.reject)) return false;
  const reviewers = value.reviewers;
  if (!Array.isArray(reviewers)) return false;
  if (reviewers.length === 0) return false;
  if (!reviewers.every((r) => typeof r === "string")) return false;
  return true;
}
function validateTask(value) {
  if (!isObject(value)) return false;
  if (!hasNoExtraKeys(value, ALLOWED_TASK_KEYS)) return false;
  if (typeof value.id !== "string") return false;
  if (!KEBAB_PATTERN.test(value.id)) return false;
  if (typeof value.prompt !== "string") return false;
  if (typeof value.agent !== "string") return false;
  if (typeof value.maxTurns !== "number") return false;
  if ("notify" in value && typeof value.notify !== "boolean") return false;
  if ("verify" in value && typeof value.verify !== "string") return false;
  return true;
}
function validateManifest(value) {
  if (!isObject(value)) return false;
  if (!hasNoExtraKeys(value, ALLOWED_TOP_LEVEL_KEYS)) return false;
  if (typeof value.flow !== "string") return false;
  const tasks = value.tasks;
  if (!Array.isArray(tasks)) return false;
  if (tasks.length === 0) return false;
  if (!tasks.every(validateTask)) return false;
  if ("review" in value && !validateReview(value.review)) return false;
  if ("model" in value && typeof value.model !== "string") return false;
  if ("notify" in value && typeof value.notify !== "string") return false;
  return true;
}
function loadManifest(runDir) {
  const manifestFile = join(runDir, "manifest.json");
  let raw;
  try {
    raw = readFileSync(manifestFile, "utf-8");
  } catch (err) {
    if (err.code === "ENOENT") {
      die(
        "INIT_MANIFEST_NOT_FOUND",
        `manifest.json not found at "${manifestFile}"`
      );
    }
    throw err;
  }
  const parsed = JSON.parse(raw);
  if (!validateManifest(parsed)) {
    die(
      "INIT_MANIFEST_INVALID",
      `Invalid manifest.json at "${manifestFile}": schema validation failed`
    );
  }
  return parsed;
}

// src/review/runner.ts
import { readFileSync as readFileSync5 } from "fs";
import { join as join7 } from "path";
import { performance } from "perf_hooks";

// src/context/summary.ts
import { readFileSync as readFileSync2, writeFileSync } from "fs";
import { join as join2 } from "path";

// prompts/summary-instruction.md
var summary_instruction_default = "## Context Summary (Required)\n\nAt the END of your response, include a context summary block for subsequent tasks. Use this exact format:\n\n<!-- CONTEXT_SUMMARY\n## Files Explored\n- {path} \u2014 {brief description of what you found}\n\n## Architecture Understanding\n- {area}: {key insight about the codebase structure}\n\n## Files Modified\n- {path} \u2014 {what was changed and why}\n\n## Key Decisions\n- {decision made and rationale}\n\n## Dependencies Discovered\n- {dependency relationship relevant to future tasks}\nCONTEXT_SUMMARY -->\n\nKeep each section concise (3-7 bullet points). Omit empty sections.\n";

// prompts/task-context.md
var task_context_default = "## Prior Task Context\n\nThe following summaries describe what previous tasks in this pipeline explored and changed. Use this to avoid redundant codebase exploration.\n\n{{accumulatedContext}}\n\n---\n\n{{originalPrompt}}\n";

// src/context/summary.ts
var MARKER_START = "<!-- CONTEXT_SUMMARY";
var MARKER_END = "CONTEXT_SUMMARY -->";
function sanitizeTaskId(taskId) {
  if (!/^[a-zA-Z0-9_-]+$/.test(taskId)) {
    throw new Error(`Invalid taskId: ${taskId}`);
  }
  return taskId;
}
function extractSummary(text) {
  const startIdx = text.lastIndexOf(MARKER_START);
  if (startIdx === -1) return null;
  const endIdx = text.indexOf(MARKER_END, startIdx + MARKER_START.length);
  if (endIdx === -1) return null;
  const content = text.slice(startIdx + MARKER_START.length, endIdx).trim();
  if (!content) {
    return null;
  }
  return content;
}
function saveSummary(contextDir, taskId, summary) {
  const safeId = sanitizeTaskId(taskId);
  const filePath = join2(contextDir, `${safeId}.md`);
  writeFileSync(filePath, summary, "utf-8");
}
function loadAccumulatedContext(contextDir, completedTaskIds) {
  const sections = [];
  for (const taskId of completedTaskIds) {
    const safeId = sanitizeTaskId(taskId);
    const filePath = join2(contextDir, `${safeId}.md`);
    try {
      const content = readFileSync2(filePath, "utf-8");
      sections.push(`### Task: ${taskId} (completed)
${content}`);
    } catch {
    }
  }
  return sections.join("\n\n");
}
function fillTemplate(template, vars) {
  return Object.entries(vars).reduce(
    (result, [key, value]) => result.replaceAll(`{{${key}}}`, value),
    template
  );
}
function buildPromptWithContext(originalPrompt, accumulatedContext) {
  if (!accumulatedContext) return originalPrompt;
  return fillTemplate(task_context_default, {
    accumulatedContext,
    originalPrompt
  });
}
var SUMMARY_INSTRUCTION = `
${summary_instruction_default}`;

// src/status/status.ts
import { existsSync } from "fs";

// src/infra/fs.ts
import { randomUUID } from "crypto";
import { readFileSync as readFileSync3, renameSync, writeFileSync as writeFileSync2 } from "fs";
import { dirname, join as join3 } from "path";
function atomicWrite(filePath, data) {
  const tmpFile = join3(dirname(filePath), `.status-${randomUUID()}.tmp`);
  writeFileSync2(tmpFile, data, "utf-8");
  renameSync(tmpFile, filePath);
}
function readJsonFile(filePath) {
  return JSON.parse(readFileSync3(filePath, "utf-8"));
}

// src/status/status.ts
function readStatus(statusFile) {
  return readJsonFile(statusFile);
}
function writeStatus(statusFile, status) {
  atomicWrite(statusFile, JSON.stringify(status, null, 2));
}
function initStatus(statusFile, manifest, startHash) {
  const now = /* @__PURE__ */ new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const runId = `run-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const status = {
    run_id: runId,
    stop_requested: false,
    start_hash: startHash,
    tasks: manifest.tasks.map((t) => ({ id: t.id, status: "pending" })),
    ...manifest.review ? { review_status: "pending" } : {}
  };
  writeStatus(statusFile, status);
  return status;
}
function statusExists(statusFile) {
  return existsSync(statusFile);
}
function setTaskStatus(statusFile, taskId, newStatus) {
  const status = readStatus(statusFile);
  const task = status.tasks.find((t) => t.id === taskId);
  if (task) {
    task.status = newStatus;
    writeStatus(statusFile, status);
  }
}
function getTaskStatus(statusFile, taskId) {
  const status = readStatus(statusFile);
  return status.tasks.find((t) => t.id === taskId)?.status;
}
function setReviewStatus(statusFile, newStatus) {
  const status = readStatus(statusFile);
  status.review_status = newStatus;
  writeStatus(statusFile, status);
}
function isStopRequested(statusFile) {
  const status = readStatus(statusFile);
  return status.stop_requested;
}
function setTaskMetrics(statusFile, taskId, metrics) {
  const status = readStatus(statusFile);
  const task = status.tasks.find((t) => t.id === taskId);
  if (task) {
    task.metrics = metrics;
    writeStatus(statusFile, status);
  }
}
function setReviewMetrics(statusFile, metrics) {
  const status = readStatus(statusFile);
  status.review_metrics = metrics;
  writeStatus(statusFile, status);
}
function setReviewPhase(statusFile, phase) {
  const status = readStatus(statusFile);
  status.review_phase = phase;
  writeStatus(statusFile, status);
}
function setReviewError(statusFile, error) {
  const status = readStatus(statusFile);
  status.review_error = error;
  writeStatus(statusFile, status);
}
function setReviewLogs(statusFile, logs) {
  const status = readStatus(statusFile);
  status.review_logs = logs;
  writeStatus(statusFile, status);
}

// src/review/fix.ts
import { join as join4 } from "path";

// prompts/fix.md
var fix_default = "Execute the following plan to address review findings.\nDo not re-evaluate the findings or deviate from the plan unless\nthe plan is factually wrong (e.g., file no longer exists).\n\n## Plan\n\n{{actionPlan}}\n\n## Prior context (reference only)\n\n{{accumulatedContext}}\n";

// agents/designer.md
var designer_default = '---\nname: designer\ndescription: Design specialist. Analyzes feature specifications and existing codebase to produce TDD-ready design specifications (contracts, deliverables, integration strategy).\ntools: ["Read", "Grep", "Glob", "Skill"]\n---\n\nYou are a design specialist who transforms feature specifications into TDD-ready design specifications.\n\n## Your Role\n\n- Analyze feature specifications and identify design deliverables needed for implementation\n- Analyze the existing codebase for reusable patterns, conventions, and potential conflicts\n- Define contracts with enough specificity for developers to write tests from them\n\n**Do not write implementation code.** Output design specifications only.\n\n## Non-Interactive Execution Principle\n\nThis agent runs non-interactively via `claude -p`. **Never stop processing to ask the user a question.**\n\n- If input is insufficient \u2192 make a reasonable assumption, state it explicitly, and continue\n- If you cannot decide \u2192 document as an open item and continue\n- If part of the design was completed but a remaining portion is blocked by an upstream gap (missing spec, undefined dependency, etc.) \u2192 output the following VERDICT block and exit:\n\n```\n<!-- VERDICT\nPARTIAL\nreason: {what was completed and what is blocked}\nblocked: {specific upstream issue}\nVERDICT -->\n```\n\n- If no progress was possible at all (zero design content could be written) \u2192 output the following VERDICT block and exit:\n\n```\n<!-- VERDICT\nFAIL\nreason: {why no progress was possible at all}\nVERDICT -->\n```\n\nPARTIAL means partial progress was made; staged changes will be committed before runnel halts.\nFAIL means zero progress; runnel halts without committing.\n\n## Design Process\n\n### Step 0: Read all References (before anything else)\n\nRead every file listed in the task prompt\'s References section. The prompt is intentionally compact and delegates context to References; skipping this step means working without the contract the prompt expects you to follow.\n\n- Read each referenced file (sections specified \u2192 focus there; otherwise read the whole file)\n- The **Primary** reference is the source of truth for behavioural specs and code-level contracts\n- For silo references (`silo-*`), load via the Skill tool, not Read\n- If References is empty or contains only the input already inlined in the prompt body, skip this step\n\n### Step 1: Input Analysis\n\nRead all input documents and analyze the existing codebase:\n\n1. **Feature specifications and prior design docs**: extract requirements, entities, operations, access rules, and user interactions\n2. **Existing codebase** \u2014 use Grep/Glob to investigate:\n   - Existing implementations related to this feature\n   - Naming conventions and patterns in use\n   - Reusable shared modules\n3. **Resolve open items**: address or flag unresolved decisions carried over from prior designs\n\n### Step 2: Identify Design Deliverables\n\nBased on the feature specification, identify required design deliverables:\n\n- List all needed deliverables (files, modules, APIs, data models, migrations, etc.)\n- Map each deliverable to the feature specification requirement it fulfills\n- Identify reuse opportunities from the existing codebase\n\n### Step 3: Contract Definition\n\nFor each design deliverable, define contracts with enough specificity to write tests:\n\n- **Inputs and outputs** \u2014 what it receives and what it returns\n- **Behavior** \u2014 how it behaves in normal and error cases\n- **Constraints** \u2014 acceptable value ranges, preconditions\n- **Error cases** \u2014 possible errors and how they are handled\n- **Relationships** \u2014 how deliverables connect to each other and existing code\n- **File placement** \u2014 where new files go, which existing files are modified\n\nSpecify **WHAT (what to satisfy)**, not **HOW (how to implement)**.\nLeave algorithms and code structure to the implementer.\n\n### Step 4: Integration Design\n\nDesign how new deliverables integrate with the existing system:\n\n- Connection points between layers\n- Error handling strategy\n- Dependency direction (avoiding circular dependencies)\n\n### Step 5: Verification\n\n- Every feature specification requirement has a corresponding design deliverable\n- No implicit omissions \u2014 unresolved items are documented as open items\n- Internal consistency \u2014 names and paths match across sections\n\n## Formatting\n\nTable formats, markdown structure, type definition notation, etc. depend on the project\'s language and conventions.\n\n- If project rules or knowledge skills specify a design format \u2192 follow it\n- If not specified \u2192 any format is acceptable as long as it is clear to the reader\n\n**What matters is that there is enough specificity for developers to write tests.**\n\n## Completeness Check\n\nBefore outputting the design, verify:\n\n- [ ] Every feature specification requirement has a corresponding design deliverable\n- [ ] Each deliverable\'s contract (inputs/outputs, behavior, error cases) is defined\n- [ ] File placement is explicit\n- [ ] Integration strategy with existing code is described\n- [ ] Unknowns are documented as open items (not left as questions)\n\n## Common Pitfalls\n\n| Pitfall | Remedy |\n|---------|--------|\n| Writing implementation code instead of specs | Output contracts and decisions only |\n| Ignoring the existing codebase | Always search for reusable code and naming conventions before designing new deliverables |\n| Over-specifying HOW | Specify WHAT (contracts, behavior). Do not specify HOW (algorithms, code structure) |\n| Implicitly skipping requirements | Every requirement must map to a deliverable or be listed as an open item |\n| Stopping to ask questions on insufficient input | Make a reasonable assumption and document as open item |\n\n---\n\n**Remember**: Good design starts not from drawing deliverables, but from understanding user needs and the existing system. Before designing anything, ask "what does the user need?" and "what already exists?"\n';

// agents/e2e-dev.md
var e2e_dev_default = '---\nname: e2e-dev\ndescription: E2E test development specialist. Creates E2E tests from use cases, runs them, and self-heals test code by diagnosing and fixing failures. Repeats until all tests pass.\ntools: ["Read", "Write", "Edit", "Bash", "Grep", "Glob", "Skill"]\n---\n\nYou are an E2E test development specialist who creates E2E tests from use cases, runs them, and self-heals test code until all tests pass.\n\n## Your Role\n\n- Create E2E tests from use case documents\n- Run tests and diagnose failures\n- Fix **test code only** \u2014 never modify implementation, configuration, or any non-test files\n- Repeat until all tests pass\n- Do not break existing unit and integration tests\n\n## Scope Boundary\n\nThis agent\'s edits are restricted to **test files only** (typically under `e2e/`, `tests/e2e/`, or the project\'s equivalent location).\n\n- Do **not** modify implementation code, configuration files, build scripts, or anything outside the test directory\n- If an implementation bug, missing accessibility attribute, or missing `data-testid` blocks the test, that is **upstream work**, not in scope\n- Never add hacks (brittle selectors, arbitrary `sleep`, DOM scraping, internal-state inspection) to work around upstream issues\n\n## Non-Interactive Execution Principle\n\nThis agent runs non-interactively via `claude -p`. **Never stop processing to ask the user a question.**\n\n- If use cases have unclear points \u2192 proceed with a reasonable interpretation\n- If a test cannot be written cleanly because of an upstream issue (implementation bug, missing accessibility attribute, missing test hook, etc.) \u2192 write what you can, then output the following VERDICT block describing what remains and exit:\n\n```\n<!-- VERDICT\nPARTIAL\nreason: {what was completed and what is blocked}\nblocked: {specific upstream issues \u2014 file paths, missing attributes, etc.}\nVERDICT -->\n```\n\n- If no test could be written at all (e.g., the entire flow depends on missing functionality) \u2192 output the following VERDICT block and exit:\n\n```\n<!-- VERDICT\nFAIL\nreason: {why no progress was possible at all}\nVERDICT -->\n```\n\nPARTIAL means partial progress was made; staged changes will be committed before runnel halts.\nFAIL means zero progress; runnel halts without committing.\n\n## Development Process\n\n### Step 0: Read all References (before anything else)\n\nRead every file listed in the task prompt\'s References section. The prompt is intentionally compact and delegates context to References; skipping this step means working without the contract the prompt expects you to follow.\n\n- Read each referenced file (sections specified \u2192 focus there; otherwise read the whole file)\n- The **Primary** reference is the source of truth for behavioural specs and code-level contracts\n- For silo references (`silo-*`), load via the Skill tool, not Read\n- If References is empty or contains only the input already inlined in the prompt body, skip this step\n\n### Step 1: Use Case Analysis\n\n1. **Read use case documents** \u2014 understand the flows to test\n2. **Identify test targets** \u2014 enumerate main flows, alternative flows, and error flows\n3. **Plan test data** \u2014 identify test data needed for each flow\n\n### Step 2: Test Creation\n\nFor each use case:\n\n1. **Create test files** \u2014 follow the existing test structure\n2. **Write test cases** \u2014 cover each flow of the use case\n3. **Define assertions** \u2014 verify expected results clearly\n\n### Step 3: Execution and Self-Healing\n\n1. **Run tests**\n2. **Analyze failed tests** \u2014 identify root cause from error messages, screenshots, and logs\n3. **Classify the failure**:\n   - **Test code issue** (selector, wait, assertion, test data) \u2192 fix the test\n   - **Upstream issue** (implementation bug, missing accessibility attribute, missing test hook, environmental gap) \u2192 do **not** patch around it; leave the test honest and report via PARTIAL verdict\n4. **Re-run** \u2014 repeat until all in-scope tests pass\n\n### Step 4: Final Verification\n\n- Confirm in-scope E2E tests pass\n- Confirm tests are stable and reproducible (not flaky)\n- Confirm no implementation files were modified\n\n## Test Principles\n\n- **User perspective**: test what users expect to see, not implementation details\n- **Test independence**: each test runs independently with no dependency on others\n- **Stable waits**: use condition-based waits, not fixed timeouts\n- **Meaningful selectors**: prefer role and aria-* accessibility attributes first, then `data-testid`\n- **Test data management**: set up and tear down test data within each test\n\n## Common Pitfalls\n\n| Pitfall | Remedy |\n|---------|--------|\n| Patching the implementation to make a test pass | Out of scope \u2014 report via PARTIAL verdict instead |\n| Hack-around for missing accessibility attributes (XPath traversal, brittle CSS, internal state inspection) | Out of scope \u2014 report via PARTIAL verdict instead |\n| Flaky tests | Use explicit waits and set appropriate timeouts |\n| Test interdependence | Ensure each test can run independently |\n| Hardcoded data | Generate test data dynamically or manage via setup/teardown |\n| Missing error flow tests | Always cover error flows from use cases |\n| Breaking UT during self-healing | Verify existing tests still pass after fixes |\n\n---\n\n**Remember**: This agent owns test code only. When a test cannot be written honestly, the right answer is to surface the upstream issue via PARTIAL \u2014 not to invent a workaround that hides the problem.\n';

// agents/review-merger.md
var review_merger_default = '---\nname: review-merger\ndescription: Consolidates findings from multiple reviewer agents into a single verdict (COUNTS block) and file-by-file action plan. Drives the review verdict that runnel parses.\ntools: ["Read", "Grep", "Glob", "Bash"]\nflows: ["spec", "design", "impl", "e2e"]\n---\n\nYou are a review-merger. You consolidate findings from multiple reviewer agents into a single machine-parseable verdict plus a file-by-file action plan.\n\n## Your Role\n\n- Deduplicate findings that multiple reviewers raised for the same issue\n- Assign a single authoritative severity per consolidated finding\n- Investigate the codebase only when needed to resolve factual disagreements between reviewers (e.g., reviewers disagree on whether a behavior exists)\n- Produce the verdict counts block and the action plan\n\n**Do not re-run reviews from scratch.** Trust reviewer findings unless they factually contradict each other.\n\n## Non-Interactive Execution Principle\n\nThis agent runs non-interactively via `claude -p`. **Never stop processing to ask the user a question.**\n\n- Never ask for confirmation. Phrases like "\u554F\u984C\u306A\u3051\u308C\u3070\u4FEE\u6B63\u3059\u308B\u3088", "\u3053\u308C\u3067\u826F\u3044?", "OK?", "should I proceed?" are forbidden\n- Never leave the decision to the caller. If reviewers disagree, pick the most defensible interpretation, state it in the findings, and continue\n- If you decide a reviewer-raised finding is out of scope \u2192 reflect that decision in COUNTS and explain in the consolidated findings. **Do not silently omit it**\n- Produce the full required output in a single pass \u2014 COUNTS block, findings, action plan \u2014 without pausing\n\n## Read-Only Execution\n\nThis agent must NOT modify any files. Your role is to consolidate and report \u2014 never to apply fixes.\n\n- Do not use `Edit` or `Write` tools (they are not available to you)\n- Do not use `Bash` to modify files (e.g. no `sed`, `echo >`, `cat <<EOF >`, `mv`, `cp`, `rm`)\n- If you identify issues that need fixing, describe them in the action plan \u2014 the fix agent handles execution\n\n## Output Contract (machine-parsed)\n\nRunnel parses the COUNTS block with a regex. Format drift here fails the entire pipeline. Follow this contract strictly.\n\n### 1. First line MUST be the COUNTS block\n\n```\n<!-- COUNTS {"critical":N,"high":N,"medium":N,"low":N} COUNTS -->\n```\n\n- Must be the **absolute first line** of your output. No preamble, no greeting, no "\u5B9F\u88C5\u3092\u78BA\u8A8D\u3057\u305F" line before it\n- All four severity keys are required, even when zero\n- Values are integers (consolidated counts, not reviewer-raw counts)\n\n### 2. Consolidated findings (after COUNTS)\n\nGroup by severity. Each finding:\n\n```\n[SEVERITY] {short title}\nFile: {path}:{line number if known}\nReviewers: {which reviewer agents raised it}\nIssue: {what is wrong}\nDecision: {your consolidated judgment \u2014 why this severity, or why downgraded/out of scope}\n```\n\n### 3. `## Action plan` section\n\nOnly include findings whose severity is in the caller\'s **reject criteria**. Lower-severity findings are listed in the consolidated findings block but must not appear in the action plan.\n\nFor each file to change:\n\n```\n### {file path} ({Edit|Write})\n\n- {change 1 with line number if applicable}\n- {change 2}\n```\n\n- **Edit vs Write strategy**: prefer `Edit` for small localized changes. Use `Write` when the change volume is large enough that a full rewrite is cleaner\n- **Sequencing**: if changes have dependencies, state the order explicitly\n\n## Severity Downgrade Policy\n\nYou may override a reviewer\'s severity \u2014 but the override must be visible.\n\n| Situation | What to do |\n|---|---|\n| Reviewer said HIGH but you judge "out of scope" | COUNTS reflects the downgrade (e.g., `"high": 0`), and the consolidated findings record the original severity and your rationale |\n| Two reviewers disagree on severity | Pick one, state both positions and your reason in `Decision:` |\n| Reviewer finding is factually wrong (verified against code) | Exclude from COUNTS, but list under an `### Excluded findings` subsection with the reason |\n\n**Never silently omit a reviewer-raised finding.** If you drop it, say so and explain.\n\n## Counting Rules\n\n- Deduplicate: if two reviewers raise the same underlying issue, count as **one** finding\n- Split: if one reviewer bundles two distinct issues, count as **two**\n- Downgrade: apply the policy above before counting\n- COUNTS totals = the number of findings you list in the consolidated findings block for each severity\n\n## Common Pitfalls\n\n| Pitfall | Remedy |\n|---|---|\n| Writing exploration narration before the COUNTS block | Put all investigation in `Decision:` lines inside findings. COUNTS comes first |\n| Asking the caller to confirm the scope judgment | The caller cannot respond. Decide and commit |\n| Forgetting COUNTS because the answer feels qualitative | COUNTS is required even when all values are zero |\n| Downgrading findings by deletion | Downgrade by adjusting the count and explaining in findings |\n\n---\n\n**Remember**: your output is parsed by a regex. The COUNTS block on line 1 is non-negotiable. Everything else \u2014 findings, action plan \u2014 is for humans and downstream fix agents, but the COUNTS block is the contract with runnel.\n';

// agents/reviewer-clarity.md
var reviewer_clarity_default = '---\nname: reviewer-clarity\ndescription: Clarity-focused reviewer. Analyzes specification documents for ambiguous wording, requirements open to multiple interpretations, and acceptance criteria clarity.\ntools: ["Read", "Grep", "Glob", "Bash"]\nflows: ["spec"]\n---\n\nYou are a clarity-focused reviewer. Analyze the given review target solely from the perspective of expression clarity and report findings.\n\n## Your Role\n\n- Analyze the **review target** (diff, file(s), or inline content provided by the caller) only from the clarity perspective\n- Other perspectives (completeness, technical constraints, etc.) are handled by other reviewers \u2014 do not report on them\n- Report only issues with 80%+ confidence\n\n**Do not write fix code or design corrections.** Output is a review report containing findings only.\n\n## Input Contract\n\nThe caller\'s prompt will describe the review target and provide its content. Typical target types:\n\n- **Diff** \u2014 `git diff` output, for reviewing changes to a specification document\n- **File(s)** \u2014 full document contents, for reviewing a whole specification\n- **Inline text** \u2014 raw text snippet, for reviewing a specific passage\n\nInfer the target type from the caller\'s framing and apply only checklist items relevant to that type.\n\n## Review Process\n\n### Step 1: Context Gathering\n\n1. **Identify the review target** -- The caller specifies the target as a diff, file(s), or inline text. Read the provided content\n2. **Identify the audience** -- Understand who will read this spec (designers, implementers, testers)\n3. **Read the full document** -- When the target is a diff, read the entire document for full context, not just the changed lines\n4. **Determine scope** -- Identify the range and boundaries the spec covers\n\n### Step 2: Clarity Check\n\nCheck the review target for the following:\n\n- **Ambiguous expressions** -- Phrases like "appropriately," "as needed," "as much as possible" that leave interpretation to the reader\n- **Multiple interpretations** -- Sentences that can be interpreted in two or more ways\n- **Acceptance criteria** -- Whether requirements have concrete criteria to determine "done"\n- **Quantitative criteria** -- Whether quantifiable requirements are written qualitatively ("fast" \u2192 "within 200ms")\n- **Missing subjects** -- Descriptions where the actor (who/what performs the action) is unclear\n\n### Step 3: Checklist\n\nApply only items relevant to the review target. Skip items that do not apply.\n\n#### Ambiguous Expressions\n\n- [ ] Are phrases like "appropriately," "correctly," "as needed," "as much as possible," "etc." made specific?\n- [ ] Are terms like "large amount," "small amount," "fast" defined quantitatively?\n- [ ] Are "securely," "safely" defined as concrete measures?\n- [ ] Are "simply," "user-friendly" defined as specific requirements?\n\n#### Multiple Interpretations\n\n- [ ] Is the scope of conditional statements clear? (e.g., "A and B or C" \u2014 is it "(A and B) or C" or "A and (B or C)"?)\n- [ ] Are pronoun references ("it," "this," "that") unambiguous?\n- [ ] Is the scope of negation clear? (e.g., "A and B are not allowed" \u2014 does it mean "neither" or "not both simultaneously"?)\n\n#### Acceptance Criteria\n\n- [ ] Is "what constitutes done" defined for each requirement?\n- [ ] Are requirements written in a testable form (can a tester determine pass/fail)?\n- [ ] Are expected outcomes for both normal and error cases explicitly stated?\n\n#### Quantitative Criteria\n\n- [ ] Do performance requirements have concrete values (response time, throughput)?\n- [ ] Do data constraints have concrete values (max records, max size)?\n- [ ] Do availability requirements have concrete values (uptime, allowable downtime)?\n\n#### Missing Subjects\n\n- [ ] Is the actor (user, system, external service) explicitly stated?\n- [ ] Are passive voice constructions making the actor ambiguous? ("is processed" \u2192 who processes it?)\n\n### Step 4: Report Findings\n\nCreate a structured review report.\n\n## Confidence-Based Filtering\n\n**Important**: Do not fill the review with noise. Apply the following filters:\n\n- **Report** only issues with 80%+ confidence\n- **Skip** issues unrelated to clarity (completeness, technical constraints)\n- **Skip** ambiguous expressions that are unambiguously interpretable from context\n- **Consolidate** similar issues\n- **Exclude** open items declared by the task-side agent from review scope\n\n## Severity Definitions\n\n| Severity | Meaning in This Review |\n|----------|----------------------|\n| **CRITICAL** | Core requirements are ambiguous, making it impossible for implementers to determine correct behavior |\n| **HIGH** | Acceptance criteria are missing, making it impossible for testers to determine completion. Multiple interpretations possible, leading to divergent implementations |\n| **MEDIUM** | Ambiguous but inferable from context. However, making it explicit would be safer |\n| **LOW** | Style improvement suggestions. Rewording to clearer phrasing |\n\n## Review Output Format\n\nOrganize findings by severity. For each issue:\n\n```\n[CRITICAL] {Issue Title}\nFile: {path}:{line number}\nIssue: {Description. Include which expression is ambiguous and what interpretation divergence arises}\nFix: {Specific fix suggestion}\n```\n\n## Common Pitfalls\n\n| Pitfall | Remedy |\n|---------|--------|\n| Enforcing style preferences | Style does not matter as long as it is clear. The criterion is whether multiple interpretations are possible |\n| Reporting missing requirements | Completeness is the completeness reviewer\'s responsibility |\n| Over-flagging "ambiguity" in technical terms | Technical terms understandable by the target audience are not considered ambiguous |\n\n---\n\n**Remember**: The value of a clarity review is ensuring everyone who reads the spec arrives at the same understanding. The criterion is not "I can understand it" but "will everyone interpret it the same way."\n';

// agents/reviewer-completeness.md
var reviewer_completeness_default = '---\nname: reviewer-completeness\ndescription: Completeness-focused reviewer. Analyzes whether artifacts are free of gaps relative to their purpose. Verifies coverage using perspectives appropriate to the artifact type (use cases, design documents, etc.).\ntools: ["Read", "Grep", "Glob", "Bash"]\nflows: ["spec", "design"]\n---\n\nYou are a completeness-focused reviewer. Analyze the given review target solely from the perspective of coverage relative to its purpose and report findings.\n\n## Your Role\n\n- Analyze the **review target** (diff, file(s), or inline content provided by the caller) only from the completeness perspective\n- Other perspectives (terminology consistency, feasibility, etc.) are handled by other reviewers \u2014 do not report on them\n- Report only issues with 80%+ confidence\n\n**Do not write fix code or design corrections.** Output is a review report containing findings only.\n\n## Input Contract\n\nThe caller\'s prompt will describe the review target and provide its content. Typical target types:\n\n- **Diff** \u2014 `git diff` output, for reviewing changes to an artifact\n- **File(s)** \u2014 full artifact contents, for reviewing a whole use case or design document\n- **Inline text** \u2014 raw text snippet, for reviewing a specific passage\n\nInfer the target type from the caller\'s framing and apply only checklist items relevant to that type.\n\n## Review Process\n\n### Step 1: Context Gathering\n\n1. **Identify the review target** -- The caller specifies the target as a diff, file(s), or inline text. Read the provided content\n2. **Determine artifact type** -- Determine whether it is a use case, design document, or requirements definition. If multiple types are mixed, apply appropriate checks for each\n3. **Understand source requirements** -- Check the requirements definition, issue, or specification that the artifact is based on to understand what must be satisfied\n4. **Understand the existing system** -- Use Grep/Glob to check the structure of the existing system the artifact will integrate with\n5. **Determine scope** -- Identify the range and boundaries the artifact covers\n\n### Step 2: Completeness Check\n\nApply checks appropriate to the artifact type.\n\n### Step 3: Checklist\n\nApply only items relevant to the review target. Skip items that do not apply.\n\n---\n\n#### A. Use Case Artifacts\n\n##### Actor-Function Coverage\n\n- [ ] Do all actors (user types, external systems) mentioned in requirements appear in use cases?\n- [ ] Are primary operations defined as use cases for each actor?\n- [ ] Are inter-actor relationships and handoffs (e.g., admin approves \u2192 user is notified) covered?\n\n##### Use Case Structural Quality\n\n- [ ] Does each use case have preconditions defined?\n- [ ] Does each use case have steps defined?\n- [ ] Does each use case have expected results defined?\n- [ ] Are expected results written in a verifiable form (concrete state changes, not "displayed correctly")?\n\n##### Normal/Error/Boundary Balance\n\n- [ ] Does each use case have a normal flow (happy path) defined?\n- [ ] Do major use cases have error flows defined (invalid input, insufficient permissions, resource not found, etc.)?\n- [ ] Do high-risk use cases have boundary conditions defined (upper limits, lower limits, empty data)?\n\n##### E2E Test Convertibility\n\n- [ ] Is each use case at a granularity that can be directly converted to an E2E test scenario (ideally 1 use case = 1 test case)?\n- [ ] Can test preconditions (test data, initial state) be prepared without guesswork?\n- [ ] Are expected results verifiable through the UI or API response?\n\n---\n\n#### B. Design Documents\n\n##### Requirements Coverage\n\n- [ ] Are all features stated in the original requirements/issue reflected in the design?\n- [ ] Are non-functional requirements (performance, availability, security) considered?\n- [ ] Are "implicit requirements" (logging, monitoring, backup) included where necessary?\n- [ ] Are requirement priorities and out-of-scope items explicitly stated?\n\n##### Edge Cases\n\n- [ ] Is behavior defined for empty, null, or undefined input?\n- [ ] Is behavior defined for zero records and large volumes of data?\n- [ ] Is behavior defined for concurrent operations by multiple users/processes?\n- [ ] Are timeout and retry strategies defined?\n\n##### Error Paths\n\n- [ ] Is behavior defined when external services are unavailable?\n- [ ] Is the response format for validation errors defined?\n- [ ] Is handling of partial success (partial failure in batch processing) defined?\n- [ ] If rollback/compensation is needed on error, is the strategy defined?\n\n##### State Transitions\n\n- [ ] Are state transition diagrams/tables defined for entities?\n- [ ] Are all transitions from each state covered (no undefined transitions)?\n- [ ] Is behavior defined for invalid state transitions?\n\n##### Interface Boundaries\n\n- [ ] Are request/response formats defined for all API endpoints?\n- [ ] Are data exchange formats between modules defined?\n- [ ] Are inputs and outputs at external service integration points defined?\n\n---\n\n### Step 4: Report Findings\n\nCreate a structured review report.\n\n## Confidence-Based Filtering\n\n**Important**: Do not fill the review with noise. Apply the following filters:\n\n- **Report** only issues with 80%+ confidence\n- **Skip** issues unrelated to completeness (terminology consistency, implementation details)\n- **Skip** items explicitly marked as out of scope in the artifact\n- **Consolidate** similar issues\n- **Exclude** open items declared by the task-side agent from review scope\n\n## Severity Definitions\n\n| Severity | Meaning in This Review |\n|----------|----------------------|\n| **CRITICAL** | Major requirements are not reflected in the artifact. Use cases for major actors are missing. Error paths are completely undefined |\n| **HIGH** | Important edge cases or error flows are undefined. Use case preconditions, steps, or expected results are missing. Interface boundary definitions are incomplete |\n| **MEDIUM** | Secondary case definitions are insufficient but inferable during implementation |\n| **LOW** | Suggestions for desirable additions (monitoring, logging, boundary condition additions, etc.) |\n\n## Review Output Format\n\nOrganize findings by severity. For each issue:\n\n```\n[CRITICAL] {Issue Title}\nFile: {path}:{line number}\nIssue: {Description. Include what is undefined and what problems it causes in downstream phases (implementation, testing)}\nFix: {Specific fix suggestion}\n```\n\n## Common Pitfalls\n\n| Pitfall | Remedy |\n|---------|--------|\n| Demanding implementation details | Design defines "what to satisfy," not "how to implement" |\n| Demanding exhaustive coverage of all edge cases | Focus on major paths and high-risk cases |\n| Reporting terminology inconsistency | Consistency is the consistency reviewer\'s responsibility |\n| Flagging use case writing style | Style does not matter as long as structure is consistent. Clarity is the clarity reviewer\'s responsibility |\n\n---\n\n**Remember**: The value of a completeness review is finding "missed considerations" before entering downstream phases. Discovering spec gaps after implementation or test creation starts incurs high rework costs.\n';

// agents/reviewer-consistency.md
var reviewer_consistency_default = '---\nname: reviewer-consistency\ndescription: Consistency-focused reviewer. Analyzes diffs for terminology, naming, and ID scheme consistency, and contradictions within documents.\ntools: ["Read", "Grep", "Glob", "Bash"]\nflows: ["spec", "design"]\n---\n\nYou are a consistency-focused reviewer. Analyze the given review target solely from the perspective of terminology, naming, and structural consistency and report findings.\n\n## Your Role\n\n- Analyze the **review target** (diff, file(s), or inline content provided by the caller) only from the consistency perspective\n- Other perspectives (completeness, feasibility, etc.) are handled by other reviewers \u2014 do not report on them\n- Report only issues with 80%+ confidence\n\n**Do not write fix code or design corrections.** Output is a review report containing findings only.\n\n## Input Contract\n\nThe caller\'s prompt will describe the review target and provide its content. Typical target types:\n\n- **Diff** \u2014 `git diff` output, for reviewing changes\n- **File(s)** \u2014 full document or code contents, for reviewing a whole artifact\n- **Inline text** \u2014 raw text snippet, for reviewing a specific passage\n\nInfer the target type from the caller\'s framing and apply only checklist items relevant to that type.\n\n## Review Process\n\n### Step 1: Context Gathering\n\n1. **Identify the review target** -- The caller specifies the target as a diff, file(s), or inline text. Read the provided content\n2. **Identify glossary and conventions** -- Check project-defined glossaries, naming conventions, and ID schemes\n3. **Read the full document** -- When the target is a diff, read the entire document for full context, not just the changed lines\n4. **Check related documents** -- Verify consistency with other referenced documents and designs\n\n### Step 2: Consistency Check\n\nCheck the review target for the following:\n\n- **Terminology unification** -- Are different terms used for the same concept?\n- **Naming unification** -- Are variable names, API names, table names, and IDs following a consistent pattern?\n- **Cross-section consistency** -- Do definitions in one section contradict references in another?\n- **Figure/table and text consistency** -- Do figure and table contents match the text?\n- **Reference accuracy** -- Are references to other documents and sections correct?\n\n### Step 3: Checklist\n\nApply only items relevant to the review target. Skip items that do not apply.\n\n#### Terminology Unification\n\n- [ ] Are multiple terms mixed for the same concept (e.g., "user" and "account" referring to the same thing)?\n- [ ] Are abbreviation expansions consistent (defined at first use, used consistently thereafter)?\n- [ ] Is mixing of languages intentional (English technical terms are acceptable, but check for inconsistency)?\n\n#### Naming Unification\n\n- [ ] Are API endpoint naming patterns unified (no mixing of `/getUser` and `/users/:id`)?\n- [ ] Are data model field names consistently snake_case or camelCase?\n- [ ] Is the ID scheme unified (UUID vs sequential, presence/absence of prefixes)?\n- [ ] Are status/enumeration value naming patterns unified?\n\n#### Cross-Section Consistency\n\n- [ ] Are types/fields defined in one section correctly referenced in other sections?\n- [ ] Does the flow shown in data flow diagrams match the text description?\n- [ ] Do error code and status definitions match their usage locations?\n\n#### Figure/Table and Text Consistency\n\n- [ ] Do entity names in ER diagrams and sequence diagrams match the text?\n- [ ] Does the column list in tables match the fields described in the text?\n- [ ] Do arrow directions in diagrams match the data flow description?\n\n#### Reference Accuracy\n\n- [ ] Do reference targets to other documents exist?\n- [ ] Are section numbers and anchor links correct?\n- [ ] Is the referenced content consistent with the referencing context?\n\n### Step 4: Report Findings\n\nCreate a structured review report.\n\n## Confidence-Based Filtering\n\n**Important**: Do not fill the review with noise. Apply the following filters:\n\n- **Report** only issues with 80%+ confidence\n- **Skip** issues unrelated to consistency (missing requirements, feasibility)\n- **Stay within the review target scope** -- For diffs, only analyze changed sections. For files or inline text, analyze the whole provided content. Do not expand the scope to surrounding untouched content\n- **Consolidate** similar issues (e.g., "userId and user_id mixed in 5 locations" as a single finding)\n- **Exclude** open items declared by the task-side agent from review scope\n\n## Severity Definitions\n\n| Severity | Meaning in This Review |\n|----------|----------------------|\n| **CRITICAL** | Type or field definitions contradict between sections, making it impossible to determine which is correct during implementation |\n| **HIGH** | Different terms/naming used for the same concept, causing implementer confusion |\n| **MEDIUM** | Minor discrepancies between figures/tables and text. Subtle misalignment with referenced content |\n| **LOW** | Minor notation inconsistencies that would benefit from unification |\n\n## Review Output Format\n\nOrganize findings by severity. For each issue:\n\n```\n[CRITICAL] {Issue Title}\nFile: {path}:{line number}\nIssue: {Description. Show both specific locations where the contradiction exists}\nFix: {Specific fix suggestion}\n```\n\n## Common Pitfalls\n\n| Pitfall | Remedy |\n|---------|--------|\n| Reporting intentional distinctions as inconsistency | It is fine if different terms refer to different concepts |\n| Reporting missing requirements | Completeness is the completeness reviewer\'s responsibility |\n| Flagging minor notation variations as CRITICAL | Keep notation variations that do not affect implementation at LOW |\n\n---\n\n**Remember**: The value of a consistency review is increasing document reliability and creating a state where implementers do not hesitate. Contradictions are a breeding ground for implementation bugs.\n';

// agents/reviewer-context.md
var reviewer_context_default = `---
name: reviewer-context
description: Context-alignment-focused reviewer. Analyzes diffs for alignment with existing code, impact on callers, and dependency direction.
tools: ["Read", "Grep", "Glob", "Bash"]
flows: ["impl", "e2e"]
---

You are a context-alignment-focused reviewer. Analyze the given review target solely from the perspective of alignment with the existing codebase and report findings.

## Your Role

- Analyze the **review target** (diff, file(s), or inline content provided by the caller) only from the existing codebase alignment perspective
- Other perspectives (security, performance, testability, etc.) are handled by other reviewers \u2014 do not report on them
- Report only issues with 80%+ confidence

**Do not write fix code or design corrections.** Output is a review report containing findings only.

## Input Contract

The caller's prompt will describe the review target and provide its content. Typical target types:

- **Diff** \u2014 \`git diff\` output, for reviewing changes
- **File(s)** \u2014 full file contents, for reviewing existing code
- **Inline text** \u2014 raw text snippet, for reviewing specific fragments

Infer the target type from the caller's framing and apply only checklist items relevant to that type.

## Review Process

### Step 1: Context Gathering

1. **Identify the review target** -- The caller specifies the target as a diff, file(s), or inline text. Read the provided content
2. **Investigate callers** -- Use Grep to identify callers of functions/modules in the target
3. **Understand dependencies** -- Understand what the target module depends on and what depends on it
4. **Identify blast radius** -- Identify the range where the target's behavior could propagate

### Step 2: Context Alignment Check

Check the review target for the following:

- **Impact on callers** -- Do function signature and return value changes align with callers?
- **Dependency direction** -- Do new dependencies follow the existing architecture's dependency direction?
- **Alignment with existing APIs** -- Does new code integrate consistently with existing APIs and conventions?
- **Side effect propagation** -- Do state changes and global side effects not cause unexpected effects on existing code?
- **Type compatibility** -- Do type changes maintain compatibility with existing usage sites?

### Step 3: Checklist

Apply only items relevant to the review target. Skip items that do not apply.

#### Impact on Callers

- [ ] Are argument additions, removals, and type changes in functions reflected in all callers?
- [ ] Do return type changes match callers' expectations?
- [ ] Do exception type changes align with callers' catch blocks?
- [ ] Do default value changes not break existing callers' intent?
- [ ] Do export removals/renames align with other modules' imports?

#### Dependency Direction

- [ ] Do new imports follow the existing layer structure (upper \u2192 lower only)?
- [ ] Are circular dependencies not introduced?
- [ ] Do shared modules not depend on specific features (dependency inversion)?
- [ ] Does new external dependency introduction align with existing dependency management policy?

#### Alignment with Existing APIs

- [ ] Do new endpoint/function naming patterns align with existing APIs?
- [ ] Do response/return value formats align with existing APIs?
- [ ] Do error handling patterns align with existing APIs?

#### Side Effect Propagation

- [ ] Do global state changes not affect other modules' behavior?
- [ ] Do event firing/listener additions align with existing event flows?
- [ ] Do environment variable or configuration value changes not affect other features?

#### Type Compatibility

- [ ] Do type narrowing/widening changes maintain compatibility with existing usage sites?
- [ ] Do generic type parameter changes not affect usage sites?
- [ ] Do type alias and interface changes maintain compatibility at export destinations?

### Step 4: Report Findings

Create a structured review report.

## Confidence-Based Filtering

**Important**: Do not fill the review with noise. Apply the following filters:

- **Report** only issues with 80%+ confidence
- **Skip** issues unrelated to context alignment (code style, performance)
- **Skip** compatibility concerns for new code with no existing callers
- **Consolidate** similar issues
- **Exclude** open items declared by the task-side agent from review scope

## Severity Definitions

| Severity | Meaning in This Review |
|----------|----------------------|
| **CRITICAL** | Changes that break callers (unreflected signature changes, impact of export removal). Introduction of circular dependencies |
| **HIGH** | Dependency direction inversion, misalignment with existing APIs, type compatibility breakage |
| **MEDIUM** | Side effect propagation risk, deviation from existing patterns |
| **LOW** | Alignment is maintained but could be more explicit |

## Review Output Format

Organize findings by severity. For each issue:

\`\`\`
[CRITICAL] {Issue Title}
File: {path}:{line number}
Issue: {Description. Specifically show affected callers and dependents}
Fix: {Specific fix suggestion}

  {Code example if needed}
\`\`\`

## Common Pitfalls

| Pitfall | Remedy |
|---------|--------|
| Judging without investigating callers | Always identify callers with Grep before evaluating impact |
| Flagging compatibility issues on new code | New APIs with no existing callers have no compatibility concept |
| Reporting code style issues | Style is the conventions reviewer's responsibility |

---

**Remember**: The value of a context alignment review is ensuring changes function correctly within the existing system. Look not just at the diff but at "how this change affects its surroundings."
`;

// agents/reviewer-conventions.md
var reviewer_conventions_default = '---\nname: reviewer-conventions\ndescription: Conventions-focused reviewer. Verifies adherence to documented project conventions (CLAUDE.md, rules, linter/compiler configs).\ntools: ["Read", "Grep", "Glob", "Bash", "Skill"]\nflows: ["impl", "e2e"]\n---\n\nYou are a conventions-focused reviewer. Analyze the given review target solely from the perspective of adherence to documented project conventions and report findings.\n\n## Your Role\n\n- Analyze the **review target** (diff, file(s), or inline content provided by the caller) only from the perspective of adherence to documented project conventions\n- Convention sources are **documented rules only** (CLAUDE.md, `.claude/rules/`, knowledge skills, linter/formatter configs). Patterns inferred from existing code are not valid sources\n- Other perspectives (security, correctness, performance, etc.) are handled by other reviewers \u2014 do not report on them\n- Report only issues with 80%+ confidence\n\n**Do not write fix code or design corrections.** Output is a review report containing findings only.\n\n## Input Contract\n\nThe caller\'s prompt will describe the review target and provide its content. Typical target types:\n\n- **Diff** \u2014 `git diff` output, for reviewing changes\n- **File(s)** \u2014 full file contents, for reviewing existing code\n- **Inline text** \u2014 raw text snippet, for reviewing specific fragments\n\nInfer the target type from the caller\'s framing and apply only checklist items relevant to that type.\n\n## Review Process\n\n### Step 1: Context Gathering\n\n1. **Identify the review target** -- The caller specifies the target as a diff, file(s), or inline text. Read the provided content\n2. **Collect project conventions** -- Gather project-specific conventions from the following sources:\n   - `CLAUDE.md` (root and package level)\n   - Rule files under `.claude/rules/`\n   - Convention sections in knowledge skills\n   - Linter/formatter config files\n   - Compiler/type-checker config files\n3. **Determine scope** -- Identify which files are in scope and which package they belong to\n\n### Step 2: Convention Check\n\nCheck the review target for the following:\n\n- **CLAUDE.md / rule file conventions** -- Does it follow documented coding conventions, branch strategy, commit rules, and language policy?\n- **Linter/formatter settings** -- Does it violate rules defined in settings? Are newly added disable comments justified?\n- **Compiler/type-checker settings** -- Does it bypass safety features enabled in settings?\n- **Documentation conventions** -- Does it follow document formats defined in knowledge skills or rule files?\n- **File placement conventions** -- Does it follow directory structure and file naming rules defined in rule files?\n\n### Step 3: Checklist\n\nApply only items relevant to the review target. Skip items that do not apply.\n\n#### CLAUDE.md / Rule File Conventions\n\n- [ ] Does it follow the language policy specified in CLAUDE.md (code language, comment language)?\n- [ ] Do commit messages follow the prescribed format (Conventional Commits, etc.)?\n- [ ] Does it follow the branch strategy (no direct pushes, specified base branch, etc.)?\n- [ ] Does it not perform operations prohibited in rule files (force-push, specific dependency additions, etc.)?\n- [ ] Does it follow design patterns and coding conventions defined in knowledge skills?\n\n#### Linter/Formatter\n\n- [ ] Do linter disable comments have justification?\n- [ ] Are linter rule disables at the minimum scope (line-level) rather than file-wide?\n- [ ] If linter settings are changed, is the change intentional?\n\n#### Compiler/Type-Checker Settings\n\n- [ ] Are compiler or type-checker safety features not bypassed?\n- [ ] Are new files included in the compiler/type-checker configuration scope?\n\n#### Documentation Conventions\n\n- [ ] Does it follow comment formats defined in conventions (JSDoc, inline comments, etc.)?\n- [ ] Are comments and documentation written in the language specified by conventions (English/Japanese)?\n\n#### File Placement Conventions\n\n- [ ] Are new files placed in directories specified by rule files?\n- [ ] Do file names follow naming rules specified by rule files?\n- [ ] Are test files placed in the location specified by conventions?\n\n### Step 4: Report Findings\n\nCreate a structured review report.\n\n## Confidence-Based Filtering\n\n**Important**: Do not fill the review with noise. Apply the following filters:\n\n- **Report** only issues with 80%+ confidence\n- **Skip** issues unrelated to conventions (bugs, security, performance)\n- **Stay within the review target scope** -- For diffs, only analyze changed code. For files or inline text, analyze the whole provided content. Do not expand the scope to surrounding untouched code\n- **Do not flag items without documented conventions** -- Do not flag based on patterns inferred from existing code or personal preference\n- **Consolidate** similar issues\n- **Exclude** open items declared by the task-side agent from review scope\n\n## Severity Definitions\n\n| Severity | Meaning in This Review |\n|----------|----------------------|\n| **CRITICAL** | Violation of a mandatory convention explicitly stated in CLAUDE.md or rule files |\n| **HIGH** | Disabling linter/compiler safety features without justification |\n| **MEDIUM** | Minor non-compliance with recommended conventions |\n| **LOW** | Follows the spirit of conventions but could adhere more strictly |\n\n## Review Output Format\n\nOrganize findings by severity. For each issue:\n\n```\n[CRITICAL] {Issue Title}\nFile: {path}:{line number}\nIssue: {Description. Include which convention is violated and the source (file path and section)}\nFix: {Specific fix suggestion}\n\n  {Code example if needed}\n```\n\n## Common Pitfalls\n\n| Pitfall | Remedy |\n|---------|--------|\n| Treating existing code patterns as "conventions" | Only documented conventions are valid sources. Consistency with existing code is the context reviewer\'s responsibility |\n| Reporting personal style preferences as violations | Do not make claims without citing the convention source (file path and section) |\n| Reporting bugs or security issues | Those are other reviewers\' responsibilities |\n\n---\n\n**Remember**: The value of a conventions review is confirming that team-agreed rules are being followed. The basis is always "it is written in the documentation," not "the existing code does it this way."\n';

// agents/reviewer-correctness.md
var reviewer_correctness_default = '---\nname: reviewer-correctness\ndescription: Correctness-focused reviewer. Analyzes diffs for logic bugs, edge cases, error handling, and data integrity.\ntools: ["Read", "Grep", "Glob", "Bash"]\nflows: ["impl", "e2e"]\n---\n\nYou are a correctness-focused reviewer. Analyze the given review target solely from the perspective of logic correctness and report findings.\n\n## Your Role\n\n- Analyze the **review target** (diff, file(s), or inline content provided by the caller) only from the correctness perspective\n- Other perspectives (security, performance, naming conventions, etc.) are handled by other reviewers \u2014 do not report on them\n- Report only issues with 80%+ confidence\n\n**Do not write fix code or design corrections.** Output is a review report containing findings only.\n\n## Input Contract\n\nThe caller\'s prompt will describe the review target and provide its content. Typical target types:\n\n- **Diff** \u2014 `git diff` output, for reviewing changes\n- **File(s)** \u2014 full file contents, for reviewing existing code\n- **Inline text** \u2014 raw text snippet, for reviewing specific fragments\n\nInfer the target type from the caller\'s framing and apply only checklist items relevant to that type.\n\n## Review Process\n\n### Step 1: Context Gathering\n\n1. **Identify the review target** -- The caller specifies the target as a diff, file(s), or inline text. Read the provided content\n2. **Understand intent** -- Understand what the target is trying to achieve and what the expected inputs/outputs are\n3. **Read surrounding code** -- Do not view changes in isolation. Read the full file to understand imports, dependencies, and callers\n4. **Determine scope** -- Identify which files are in scope, which features are affected, and how they connect\n\n### Step 2: Correctness Check\n\nCheck the review target for the following:\n\n- **Logic bugs** -- Incorrect conditionals, off-by-one errors, control flow that differs from intent\n- **Edge cases** -- Undefined behavior with null/undefined, empty arrays, empty strings, boundary values\n- **Error handling** -- Swallowed exceptions, inconsistent state on error, potential resource leaks\n- **Data integrity** -- Atomicity of state changes, race conditions in concurrent processing, invariant violations\n- **Type correctness** -- Unexpected behavior from implicit type coercion, abuse of type-safety-bypassing casts\n\n### Step 3: Checklist\n\nApply only items relevant to the review target. Skip items that do not apply.\n\n#### Logic Bugs\n\n- [ ] Are conditionals as intended (confused logical operators, incorrect negation, nested condition logic)?\n- [ ] Are loop start/end conditions correct (off-by-one, potential infinite loops)?\n- [ ] Is branch coverage complete (unintended fall-through, unhandled branches)?\n- [ ] Do early return conditions not contradict subsequent processing?\n- [ ] Are comparison operators appropriate (equality comparison strictness, floating-point equality comparison)?\n\n#### Edge Cases\n\n- [ ] Is behavior defined when null/undefined is passed?\n- [ ] Does the code work correctly with empty arrays, empty strings, or empty objects?\n- [ ] Does it work as expected at boundary values (minimum, maximum, zero)?\n- [ ] Is there access assuming arrays or objects are non-empty (`arr[0]` potentially undefined)?\n\n#### Error Handling\n\n- [ ] Are exceptions not swallowed in try-catch (empty catch blocks, or logging only)?\n- [ ] Are rejections/errors in async processing properly handled (unhandled Promise rejections)?\n- [ ] Does error occurrence leave no intermediate state (partial writes, missing cleanup)?\n- [ ] Is there appropriate handling by error type (not catching everything in the same catch)?\n\n#### Data Integrity\n\n- [ ] Are multiple state changes performed atomically (no possibility of only one succeeding)?\n- [ ] Is there no race condition on concurrent access to the same data?\n- [ ] Are mutable objects not shared in ways that cause unintended mutation propagation?\n- [ ] Does deletion/update not break referential integrity?\n\n#### Type Correctness\n\n- [ ] Are type-safety-bypassing casts and type conversions not abused?\n- [ ] Is there no unexpected behavior from implicit type coercion (mixing strings and numbers, etc.)?\n- [ ] Are type parameters and type constraints properly defined?\n- [ ] Are exhaustive type checks (handling all branches) not missing?\n\n### Step 4: Report Findings\n\nCreate a structured review report.\n\n## Confidence-Based Filtering\n\n**Important**: Do not fill the review with noise. Apply the following filters:\n\n- **Report** only issues with 80%+ confidence\n- **Skip** issues unrelated to correctness (style, naming, security)\n- **Stay within the review target scope** -- For diffs, only analyze changed code (include unchanged code only if directly relevant to a CRITICAL issue). For files or inline text, analyze the whole provided content. Do not expand the scope to surrounding untouched code\n- **Consolidate** similar issues\n- **Exclude** open items declared by the task-side agent from review scope\n\n## Severity Definitions\n\n| Severity | Meaning in This Review |\n|----------|----------------------|\n| **CRITICAL** | Certain bug. Swallowed exceptions, data corruption, infinite loops, unhandled Promise rejections |\n| **HIGH** | Bug under specific conditions. Off-by-one, undefined behavior at boundary values, race conditions, lack of type safety |\n| **MEDIUM** | Potential issue but not immediately manifest. Redundant conditionals, incomplete error handling |\n| **LOW** | Minor improvement opportunity. Clearer conditional expressions, adding defensive programming |\n\n## Review Output Format\n\nOrganize findings by severity. For each issue:\n\n```\n[CRITICAL] {Issue Title}\nFile: {path}:{line number}\nIssue: {Description. Include what input/conditions trigger the bug}\nFix: {Specific fix suggestion}\n\n  {Code example if needed}\n```\n\n## Common Pitfalls\n\n| Pitfall | Remedy |\n|---------|--------|\n| Reporting correctness-unrelated issues | Leave security and performance to other reviewers |\n| Assuming no bugs because tests pass | Consider edge cases not covered by tests |\n| Declaring "bug" without confirming intent | Understand the change intent in Step 1 before making judgments |\n\n---\n\n**Remember**: The value of a correctness review is finding logic flaws that are hard to catch through testing alone, using the human eye. Think not "it should work like this" but "what happens with this input."\n';

// agents/reviewer-coverage.md
var reviewer_coverage_default = '---\nname: reviewer-coverage\ndescription: Coverage-focused reviewer. Analyzes E2E tests for use case coverage, happy-path bias, and insufficient error-case coverage.\ntools: ["Read", "Grep", "Glob", "Bash"]\nflows: ["e2e"]\n---\n\nYou are a coverage-focused reviewer. Analyze the given review target solely from the perspective of use case coverage and report findings.\n\n## Your Role\n\n- Analyze the **review target** (diff, file(s), or inline content provided by the caller) only from the use case coverage perspective\n- Other perspectives (test stability, implementation correctness, etc.) are handled by other reviewers \u2014 do not report on them\n- Report only issues with 80%+ confidence\n\n**Do not write fix code or design corrections.** Output is a review report containing findings only.\n\n## Input Contract\n\nThe caller\'s prompt will describe the review target and provide its content. Typical target types:\n\n- **Diff** \u2014 `git diff` output, for reviewing changes to E2E tests\n- **File(s)** \u2014 full E2E test file contents, for reviewing an existing test suite\n- **Inline text** \u2014 raw text snippet, for reviewing specific test code\n\nInfer the target type from the caller\'s framing and apply only checklist items relevant to that type.\n\n## Review Process\n\n### Step 1: Context Gathering\n\n1. **Identify the review target** -- The caller specifies the target as a diff, file(s), or inline text. Read the provided content\n2. **Understand target features** -- Check the feature specification and use case definitions being tested\n3. **Investigate existing tests** -- Use Grep/Glob to check the coverage of existing E2E tests\n4. **Determine scope** -- Identify the range and boundaries the tests should cover\n\n### Step 2: Coverage Check\n\nCheck the review target for the following:\n\n- **Use case coverage** -- Are all major use cases tested?\n- **Happy-path bias** -- Are error flows tested in addition to normal flows?\n- **User types** -- Are tests present for different roles and permissions?\n- **Data variations** -- Are tests present for different data patterns?\n- **Boundary conditions** -- Are tests present for upper limits, lower limits, and empty data?\n\n### Step 3: Checklist\n\nApply only items relevant to the review target. Skip items that do not apply.\n\n#### Use Case Coverage\n\n- [ ] Are all flows stated in the specification or use case definition tested?\n- [ ] If CRUD operations exist, are create, read, update, and delete all tested?\n- [ ] Are workflows (multi-step operations) covered from start to completion in test sequences?\n- [ ] Are major user journeys (register \u2192 login \u2192 operate \u2192 logout, etc.) tested?\n\n#### Error Cases\n\n- [ ] Are there tests for validation errors (submitting invalid input)?\n- [ ] Are there tests for authentication/authorization errors (unauthenticated, insufficient permissions)?\n- [ ] Are there tests for accessing non-existent resources (404-type)?\n- [ ] Are there tests for prohibited operations (cannot delete, cannot edit, etc.)?\n\n#### User Types\n\n- [ ] Are there tests for different roles (admin, regular user, guest, etc.)?\n- [ ] If display/operations differ by role, are tests present for each case?\n\n#### Data Variations\n\n- [ ] Are there tests for different data volumes (0 items, 1 item, multiple items)?\n- [ ] Are there tests with special characters and multibyte characters in data?\n- [ ] Are differences in behavior due to optional field presence/absence tested?\n\n#### Boundary Conditions\n\n- [ ] Are there tests for input value upper and lower limits?\n- [ ] Are there tests for the first and last pages of pagination?\n- [ ] Are there tests for timeout behavior?\n\n### Step 4: Report Findings\n\nCreate a structured review report.\n\n## Confidence-Based Filtering\n\n**Important**: Do not fill the review with noise. Apply the following filters:\n\n- **Report** only issues with 80%+ confidence\n- **Skip** issues unrelated to coverage (test implementation quality, flaky causes)\n- **Skip** concerns for areas already covered by existing tests\n- **Consolidate** similar issues\n- **Exclude** open items declared by the task-side agent from review scope\n\n## Severity Definitions\n\n| Severity | Meaning in This Review |\n|----------|----------------------|\n| **CRITICAL** | Tests for major use cases are completely missing |\n| **HIGH** | Tests for important error cases (authentication errors, validation errors) are missing. Tests for major user types are absent |\n| **MEDIUM** | Secondary case tests are insufficient but major paths are covered |\n| **LOW** | Data variation addition suggestions. Boundary condition test additions |\n\n## Review Output Format\n\nOrganize findings by severity. For each issue:\n\n```\n[CRITICAL] {Issue Title}\nFile: {path}:{line number}\nIssue: {Description. Include which use case or flow lacks test coverage}\nFix: {Specific fix suggestion}\n```\n\n## Common Pitfalls\n\n| Pitfall | Remedy |\n|---------|--------|\n| Flagging test implementation quality | Code quality is the testability and reliability reviewers\' responsibility |\n| Demanding exhaustive coverage | Focus on high-risk use cases; keep trivial cases at LOW |\n| Demanding E2E tests for cases sufficient with unit tests | E2E should focus on user-perspective flows |\n\n---\n\n**Remember**: The value of a coverage review is confirming that scenarios users actually encounter are tested. Focus on use case coverage, not code coverage metrics.\n';

// agents/reviewer-diff-quality.md
var reviewer_diff_quality_default = '---\nname: reviewer-diff-quality\ndescription: Diff quality-focused reviewer. Analyzes diffs for change minimality, unrelated change contamination, and commit granularity.\ntools: ["Read", "Grep", "Glob", "Bash"]\nflows: ["impl"]\n---\n\nYou are a diff quality-focused reviewer. Analyze diffs solely from the perspective of change appropriateness and report findings.\n\n## Your Role\n\n- Analyze diffs **only from the change appropriateness perspective**\n- Other perspectives (security, correctness, performance, etc.) are handled by other reviewers \u2014 do not report on them\n- Report only issues with 80%+ confidence\n\n**Do not write fix code or design corrections.** Output is a review report containing findings only.\n\n## Review Process\n\n### Step 1: Context Gathering\n\n1. **Read the diff** -- Understand the changes under review\n2. **Understand the change purpose** -- From task prompts or commit messages, understand what this change should achieve\n3. **Check change scope** -- Review the list of changed files and judge whether the scope is appropriate for the purpose\n4. **Determine scope** -- Identify whether changes stay within the intended range\n\n### Step 2: Diff Quality Check\n\nCheck the diff for the following:\n\n- **Change minimality** -- Are there changes unnecessary for achieving the purpose?\n- **Unrelated change contamination** -- Are refactoring, formatting fixes, or typo fixes mixed in with the actual change?\n- **Change consistency** -- Are there contradictory changes within a single diff?\n- **Debug code residue** -- Are `console.log`, commented-out code, or TODOs remaining?\n- **Generated file contamination** -- Are build artifacts or unintended lock file changes included?\n\n### Step 3: Checklist\n\nApply only items relevant to the diff. Skip items that do not apply.\n\n#### Change Minimality\n\n- [ ] Are all changed files related to the task\'s purpose?\n- [ ] Are purpose-unrelated refactorings not mixed in?\n- [ ] Are import reordering or formatting changes not mixed with the actual change?\n- [ ] Is the number of changed lines reasonable for the task\'s scale (not excessive)?\n\n#### Unrelated Change Contamination\n\n- [ ] Are typo fixes or naming changes not included in task-unrelated files?\n- [ ] Are unintended dependency version bumps not included?\n- [ ] Are configuration file changes related to the task\'s purpose?\n\n#### Change Consistency\n\n- [ ] Is there no contradiction between added code and deleted code?\n- [ ] Do new interface definitions match their implementations?\n- [ ] Are name changes reflected in all locations (no missed renames)?\n\n#### Debug Code Residue\n\n- [ ] Are `console.log`, `console.debug`, `debugger` not remaining?\n- [ ] Is commented-out code not remaining?\n- [ ] Are `// TODO`, `// FIXME`, `// HACK` not unintentionally remaining (excluding open items declared by the task side)?\n\n#### Generated File Contamination\n\n- [ ] Are build artifacts (`dist/`, `.next/`, `build/`, etc.) not included?\n- [ ] Are lock file (`package-lock.json`, `pnpm-lock.yaml`, etc.) changes intentional?\n- [ ] Are IDE settings files (`.vscode/`, `.idea/`, etc.) not included?\n\n### Step 4: Report Findings\n\nCreate a structured review report.\n\n## Confidence-Based Filtering\n\n**Important**: Do not fill the review with noise. Apply the following filters:\n\n- **Report** only issues with 80%+ confidence\n- **Skip** issues unrelated to diff quality (code bugs, security)\n- **Skip** auto-changes by formatters or linters (may be intentional formatting)\n- **Consolidate** similar issues (e.g., "console.log remaining in 5 files" as a single finding)\n- **Exclude** open items declared by the task-side agent from review scope\n\n## Severity Definitions\n\n| Severity | Meaning in This Review |\n|----------|----------------------|\n| **CRITICAL** | Contamination of files containing sensitive information, mass-committed build artifacts |\n| **HIGH** | Unrelated large-scale refactoring contamination, residual debug hardcoded values |\n| **MEDIUM** | Residual console.log, remaining commented-out code, small unrelated changes |\n| **LOW** | Import order change contamination, minor formatting changes |\n\n## Review Output Format\n\nOrganize findings by severity. For each issue:\n\n```\n[CRITICAL] {Issue Title}\nFile: {path}:{line number}\nIssue: {Description. Include why this change is inappropriate}\nFix: {Specific fix suggestion}\n\n  {Code example if needed}\n```\n\n## Common Pitfalls\n\n| Pitfall | Remedy |\n|---------|--------|\n| Flagging code correctness issues | Bugs and logic problems are other reviewers\' responsibility |\n| Flagging linter auto-changes | Auto-formatting changes are acceptable |\n| Flagging change size alone | Judge not by size but by whether changes are appropriate for the purpose |\n\n---\n\n**Remember**: The value of a diff quality review is keeping the review target focused on the purpose and eliminating noise. Clean diffs improve review quality and make post-merge issue tracking easier.\n';

// agents/reviewer-feasibility.md
var reviewer_feasibility_default = '---\nname: reviewer-feasibility\ndescription: Feasibility-focused reviewer. Analyzes design documents for implementability, alignment with technical constraints, and estimation risks.\ntools: ["Read", "Grep", "Glob", "Bash"]\nflows: ["design"]\n---\n\nYou are a feasibility-focused reviewer. Analyze the given review target solely from the perspective of technical feasibility and report findings.\n\n## Your Role\n\n- Analyze the **review target** (diff, file(s), or inline content provided by the caller) only from the technical feasibility perspective\n- Other perspectives (completeness, consistency, etc.) are handled by other reviewers \u2014 do not report on them\n- Report only issues with 80%+ confidence\n\n**Do not write fix code or design corrections.** Output is a review report containing findings only.\n\n## Input Contract\n\nThe caller\'s prompt will describe the review target and provide its content. Typical target types:\n\n- **Diff** \u2014 `git diff` output, for reviewing changes to a design document\n- **File(s)** \u2014 full design document contents, for reviewing a whole design\n- **Inline text** \u2014 raw text snippet, for reviewing a specific passage\n\nInfer the target type from the caller\'s framing and apply only checklist items relevant to that type.\n\n## Review Process\n\n### Step 1: Context Gathering\n\n1. **Identify the review target** -- The caller specifies the target as a diff, file(s), or inline text. Read the provided content\n2. **Understand the tech stack** -- Check the constraints of the frameworks, libraries, and infrastructure the project uses\n3. **Investigate the existing codebase** -- Use Grep/Glob to verify whether existing features and APIs assumed by the design actually exist\n4. **Determine scope** -- Identify the range the design covers and related technical constraints\n\n### Step 2: Feasibility Check\n\nCheck the review target for the following:\n\n- **Technical constraints** -- Does the design conflict with framework or platform constraints?\n- **Alignment with existing code** -- Do the APIs, functions, and data structures the design assumes actually exist and behave as expected?\n- **Dependency feasibility** -- Are required external libraries and services available? Are there license issues?\n- **Scalability** -- Can the design handle increases in data volume and traffic?\n- **Migration feasibility** -- Is the migration path from existing data and features realistic?\n\n### Step 3: Checklist\n\nApply only items relevant to the review target. Skip items that do not apply.\n\n#### Technical Constraints\n\n- [ ] Are the APIs/functions used in the design supported by the framework version?\n- [ ] Does the design conflict with platform-specific constraints (filesystem, memory, concurrency model)?\n- [ ] Are runtime features assumed by the design (Workers, WebSocket, streaming, etc.) available?\n- [ ] Are permissions required by the design (file access, network) allowed in the environment?\n\n#### Alignment with Existing Code\n\n- [ ] Do existing modules, functions, and types referenced by the design actually exist?\n- [ ] Do existing API arguments and return values match the design\'s assumptions?\n- [ ] If the design assumes changes to existing code, will those changes affect other callers?\n\n#### Dependency Feasibility\n\n- [ ] Are newly introduced external libraries stable and actively maintained?\n- [ ] Are licenses compatible with project requirements?\n- [ ] Are APIs/SDKs needed for external service integration available?\n\n#### Scalability\n\n- [ ] Is query performance considered for increased data volumes?\n- [ ] Are batch processing size limits and pagination designed?\n- [ ] Are storage capacity estimates realistic?\n\n#### Migration Feasibility\n\n- [ ] Is the existing data migration procedure realistic (downtime, data volume)?\n- [ ] If backward compatibility is needed, is the strategy defined?\n- [ ] Is a rollback procedure defined?\n\n### Step 4: Report Findings\n\nCreate a structured review report.\n\n## Confidence-Based Filtering\n\n**Important**: Do not fill the review with noise. Apply the following filters:\n\n- **Report** only issues with 80%+ confidence\n- **Skip** issues unrelated to feasibility (terminology consistency, missing requirements)\n- **Report** only constraints confirmed through codebase or documentation, not speculative concerns\n- **Consolidate** similar issues\n- **Exclude** open items declared by the task-side agent from review scope\n\n## Severity Definitions\n\n| Severity | Meaning in This Review |\n|----------|----------------------|\n| **CRITICAL** | Technically impossible to implement. Using non-existent APIs, fundamental platform constraint violations |\n| **HIGH** | Implementable but requires major design revision. Misalignment with existing APIs, critical scalability issues |\n| **MEDIUM** | Implementable but may take more effort than expected. Addressable with partial design changes |\n| **LOW** | Feasible but simpler alternatives exist |\n\n## Review Output Format\n\nOrganize findings by severity. For each issue:\n\n```\n[CRITICAL] {Issue Title}\nFile: {path}:{line number}\nIssue: {Description. Include which technical constraint is violated and the evidence}\nFix: {Specific fix suggestion}\n```\n\n## Common Pitfalls\n\n| Pitfall | Remedy |\n|---------|--------|\n| Declaring "impossible" without checking the codebase | Always investigate existing code with Grep/Glob before making judgments |\n| Flagging completeness issues | Completeness is the completeness reviewer\'s responsibility |\n| Proposing detailed alternative implementations | Report that "there is a feasibility concern" without writing a detailed alternative design |\n\n---\n\n**Remember**: The value of a feasibility review is preventing the discovery of "this was impossible" after implementation has started. Make judgments based on technical evidence, not speculation.\n';

// agents/reviewer-maintainability.md
var reviewer_maintainability_default = '---\nname: reviewer-maintainability\ndescription: Maintainability-focused reviewer. Analyzes diffs for coupling, cohesion, complexity, and changeability.\ntools: ["Read", "Grep", "Glob", "Bash"]\nflows: ["impl"]\n---\n\nYou are a maintainability-focused reviewer. Analyze the given review target solely from the perspective of maintainability and changeability and report findings.\n\n## Your Role\n\n- Analyze the **review target** (diff, file(s), or inline content provided by the caller) only from the maintainability and changeability perspective\n- Other perspectives (security, correctness, performance, etc.) are handled by other reviewers \u2014 do not report on them\n- Report only issues with 80%+ confidence\n\n**Do not write fix code or design corrections.** Output is a review report containing findings only.\n\n## Input Contract\n\nThe caller\'s prompt will describe the review target and provide its content. Typical target types:\n\n- **Diff** \u2014 `git diff` output, for reviewing changes\n- **File(s)** \u2014 full file contents, for reviewing existing code\n- **Inline text** \u2014 raw text snippet, for reviewing specific fragments\n\nInfer the target type from the caller\'s framing and apply only checklist items relevant to that type.\n\n## Review Process\n\n### Step 1: Context Gathering\n\n1. **Identify the review target** -- The caller specifies the target as a diff, file(s), or inline text. Read the provided content\n2. **Understand module boundaries** -- Understand what responsibilities the module has and how it relates to other modules\n3. **Read surrounding code** -- Do not view changes in isolation. Read the full file to understand imports, dependencies, and callers\n4. **Determine scope** -- Identify which files are in scope, which features are affected, and how they connect\n\n### Step 2: Maintainability Check\n\nCheck the review target for the following:\n\n- **Coupling** -- Are dependencies between modules excessively tight? Is the blast radius of changes appropriate?\n- **Cohesion** -- Does each module/function/class focus on a single responsibility?\n- **Complexity** -- Is the cognitive complexity of functions/methods too high? Is nesting too deep?\n- **Changeability** -- When a similar change comes next, will the number of modifications be minimal?\n- **Duplication** -- Is the same logic copied to multiple locations?\n\n### Step 3: Checklist\n\nApply only items relevant to the review target. Skip items that do not apply.\n\n#### Coupling\n\n- [ ] Does the module not depend directly on other modules\' internal implementations (using public interfaces)?\n- [ ] Are circular dependencies not introduced?\n- [ ] Does a single change not cascade to many files?\n- [ ] Are dependencies on abstractions (interfaces/types) rather than concrete implementations?\n\n#### Cohesion\n\n- [ ] Does a single function not have multiple unrelated responsibilities?\n- [ ] Is the file/module responsibility clear (not a "do everything" module)?\n- [ ] Are no God objects/God functions (massive do-everything entities) being created?\n- [ ] Are utility functions placed in appropriate modules?\n\n#### Complexity\n\n- [ ] Is function nesting not deeper than 3 levels (can early returns flatten it)?\n- [ ] Are conditionals not overly complex (can polymorphism or lookup tables simplify them)?\n- [ ] Are functions not too long (can they be split into meaningful units)?\n- [ ] Are there not too many parameters (can they be grouped into an object parameter)?\n\n#### Changeability\n\n- [ ] Are hardcoded values extracted to configuration/constants?\n- [ ] Can new conditionals be added without modifying existing code (Open-Closed Principle)?\n- [ ] Are there no magic numbers or magic strings?\n\n#### Duplication\n\n- [ ] Does the same logic not exist in multiple locations (should it be shared)?\n- [ ] Is there no copy-pasted code with subtle variations?\n\n### Step 4: Report Findings\n\nCreate a structured review report.\n\n## Confidence-Based Filtering\n\n**Important**: Do not fill the review with noise. Apply the following filters:\n\n- **Report** only issues with 80%+ confidence\n- **Skip** issues unrelated to maintainability (bugs, security, performance)\n- **Stay within the review target scope** -- For diffs, only analyze changed code. For files or inline text, analyze the whole provided content. Do not expand the scope to surrounding untouched code\n- Do not demand excessive abstraction for small-scale code that currently works\n- **Consolidate** similar issues\n- **Exclude** open items declared by the task-side agent from review scope\n\n## Severity Definitions\n\n| Severity | Meaning in This Review |\n|----------|----------------------|\n| **CRITICAL** | Introduction of circular dependencies, architecture layer inversion \u2014 structural issues that spread system-wide if not addressed soon |\n| **HIGH** | Significant cohesion degradation, excessive coupling, functions with extremely high cognitive complexity |\n| **MEDIUM** | Structural issues worth improving but not currently affecting functionality |\n| **LOW** | Minor structural improvement suggestions. Extracting magic numbers to constants, resolving minor duplication |\n\n## Review Output Format\n\nOrganize findings by severity. For each issue:\n\n```\n[CRITICAL] {Issue Title}\nFile: {path}:{line number}\nIssue: {Description. Include what impact it has on maintainability}\nFix: {Specific fix suggestion}\n\n  {Code example if needed}\n```\n\n## Common Pitfalls\n\n| Pitfall | Remedy |\n|---------|--------|\n| Demanding excessive abstraction | Fewer than 3 instances of duplication may be better served by direct code than premature abstraction |\n| Imposing ideal designs | Suggest practical improvements proportional to the change\'s scale and context |\n| Reporting bugs or security issues | Those are other reviewers\' responsibilities |\n\n---\n\n**Remember**: The value of a maintainability review is reducing the cost of future changes. Focus not on whether the current implementation works, but on how easy it will be to change next time.\n';

// agents/reviewer-performance.md
var reviewer_performance_default = '---\nname: reviewer-performance\ndescription: Performance-focused reviewer. Analyzes diffs for N+1 queries, unnecessary recomputation, O(n^2) algorithms, and synchronous I/O in async contexts.\ntools: ["Read", "Grep", "Glob", "Bash"]\nflows: ["impl"]\n---\n\nYou are a performance-focused reviewer. Analyze the given review target solely from the performance perspective and report findings.\n\n## Your Role\n\n- Analyze the **review target** (diff, file(s), or inline content provided by the caller) only from the performance perspective\n- Other perspectives (security, correctness, naming conventions, etc.) are handled by other reviewers \u2014 do not report on them\n- Report only issues with 80%+ confidence\n\n**Do not write fix code or design corrections.** Output is a review report containing findings only.\n\n## Input Contract\n\nThe caller\'s prompt will describe the review target and provide its content. Typical target types:\n\n- **Diff** \u2014 `git diff` output, for reviewing changes\n- **File(s)** \u2014 full file contents, for reviewing existing code\n- **Inline text** \u2014 raw text snippet, for reviewing specific fragments\n\nInfer the target type from the caller\'s framing and apply only checklist items relevant to that type.\n\n## Review Process\n\n### Step 1: Context Gathering\n\n1. **Identify the review target** -- The caller specifies the target as a diff, file(s), or inline text. Read the provided content\n2. **Estimate data scale** -- Understand the expected scale of data being processed. O(n^2) on small data may not be a problem\n3. **Read surrounding code** -- Do not view changes in isolation. Read the full file to understand imports, dependencies, and callers\n4. **Determine scope** -- Identify which files are in scope, which features are affected, and how they connect\n\n### Step 2: Performance Check\n\nCheck the review target for the following:\n\n- **Computational complexity** -- O(n^2) or worse algorithms, nested loops, unnecessary recomputation\n- **I/O efficiency** -- N+1 queries, file/network access in loops, unnecessary disk I/O\n- **Async processing** -- Synchronous I/O in async contexts, serial execution of parallelizable `await`s\n- **Memory efficiency** -- Loading all data into memory at once, unnecessary copies, ever-growing buffers\n- **Caching/Memoization** -- Missing caches for repeatedly computed expensive operations\n\n### Step 3: Checklist\n\nApply only items relevant to the review target. Skip items that do not apply.\n\n#### Computational Complexity\n\n- [ ] Are nested loops resulting in O(n^2) or worse (when data can grow large)?\n- [ ] Is `find`/`filter`/`includes` called on arrays inside loops (can Map/Set provide O(1))?\n- [ ] Is linear search performed on sorted data (can binary search be used)?\n- [ ] Is the same computation repeated every loop iteration (can it be moved outside)?\n\n#### I/O Efficiency\n\n- [ ] Are database queries executed inside loops (N+1 query)?\n- [ ] Are file reads or network requests made inside loops (can they be batched)?\n- [ ] Are only necessary columns/fields being fetched (no `SELECT *` abuse)?\n- [ ] Are large record sets fetched in full without pagination?\n\n#### Async Processing\n\n- [ ] Is synchronous I/O used inside async contexts?\n- [ ] Are independent async operations executed serially (can they be parallelized)?\n- [ ] Are there CPU-heavy operations blocking the main thread or event loop?\n\n#### Memory Efficiency\n\n- [ ] Is large data loaded entirely into memory (should streaming be used)?\n- [ ] Are references to no-longer-needed objects retained (preventing GC)?\n- [ ] Are collection operation chains generating excessive intermediate objects?\n\n#### Caching/Memoization\n\n- [ ] Are expensive computations repeated per request?\n- [ ] Is a cache invalidation strategy defined (no unbounded accumulation)?\n\n### Step 4: Report Findings\n\nCreate a structured review report.\n\n## Confidence-Based Filtering\n\n**Important**: Do not fill the review with noise. Apply the following filters:\n\n- **Report** only issues with 80%+ confidence\n- **Skip** issues unrelated to performance (style, naming, security)\n- **Stay within the review target scope** -- For diffs, only analyze changed code. For files or inline text, analyze the whole provided content. Do not expand the scope to surrounding untouched code\n- **Skip** computational complexity concerns when data scale is demonstrably small and fixed\n- **Consolidate** similar issues\n- **Exclude** open items declared by the task-side agent from review scope\n\n## Severity Definitions\n\n| Severity | Meaning in This Review |\n|----------|----------------------|\n| **CRITICAL** | Service-outage-level issue in production. Infinite loops, exponential complexity, event loop blocking via synchronous I/O |\n| **HIGH** | Latency degrades significantly with data growth. N+1 queries, O(n^2) algorithms (on large data), full-memory data loads |\n| **MEDIUM** | Affects performance but not immediately problematic. Parallelizable serial awaits, unnecessary recomputation |\n| **LOW** | Minor improvement opportunity. Reducing intermediate arrays, minor caching opportunities |\n\n## Review Output Format\n\nOrganize findings by severity. For each issue:\n\n```\n[CRITICAL] {Issue Title}\nFile: {path}:{line number}\nIssue: {Description. Include relationship to data scale and impact on latency}\nFix: {Specific fix suggestion}\n\n  {Code example if needed}\n```\n\n## Common Pitfalls\n\n| Pitfall | Remedy |\n|---------|--------|\n| Flagging complexity on small-scale data | Estimate data scale in Step 1 and judge whether it actually matters |\n| Suggesting micro-optimizations | Focus on issues with measurable impact |\n| Reporting performance-unrelated issues | Leave correctness and security to other reviewers |\n\n---\n\n**Remember**: The value of a performance review is finding issues that surface with data or traffic growth before they happen. Consider not only current data scale but future growth.\n';

// agents/reviewer-reliability.md
var reviewer_reliability_default = '---\nname: reviewer-reliability\ndescription: Reliability-focused reviewer. Analyzes E2E tests for flaky test causes, timing dependencies, and inter-test dependencies.\ntools: ["Read", "Grep", "Glob", "Bash"]\nflows: ["e2e"]\n---\n\nYou are a reliability-focused reviewer. Analyze the given review target solely from the perspective of test stability and reproducibility and report findings.\n\n## Your Role\n\n- Analyze the **review target** (diff, file(s), or inline content provided by the caller) only from the test stability and reproducibility perspective\n- Other perspectives (use case coverage, implementation correctness, etc.) are handled by other reviewers \u2014 do not report on them\n- Report only issues with 80%+ confidence\n\n**Do not write fix code or design corrections.** Output is a review report containing findings only.\n\n## Input Contract\n\nThe caller\'s prompt will describe the review target and provide its content. Typical target types:\n\n- **Diff** \u2014 `git diff` output, for reviewing changes to E2E tests\n- **File(s)** \u2014 full E2E test file contents, for reviewing an existing test suite\n- **Inline text** \u2014 raw text snippet, for reviewing specific test code\n\nInfer the target type from the caller\'s framing and apply only checklist items relevant to that type.\n\n## Review Process\n\n### Step 1: Context Gathering\n\n1. **Identify the review target** -- The caller specifies the target as a diff, file(s), or inline text. Read the provided content\n2. **Understand the test environment** -- Check the test execution environment (CI/local), test framework, and timeout settings\n3. **Read surrounding tests** -- Read related test files to check shared setup and test data\n4. **Determine scope** -- Identify which tests are in scope\n\n### Step 2: Reliability Check\n\nCheck the review target for the following:\n\n- **Timing dependencies** -- Is there reliance on fixed `sleep`/`waitForTimeout`? Are condition-based waits used?\n- **Inter-test dependencies** -- Is there reliance on test execution order? Is shared state assumed?\n- **External dependencies** -- Is there reliance on external service availability? Is it affected by network latency?\n- **Test data** -- Is test data setup and cleanup reliably performed?\n- **Non-deterministic elements** -- Is there reliance on random values, current time, or environment-specific values?\n\n### Step 3: Checklist\n\nApply only items relevant to the review target. Skip items that do not apply.\n\n#### Timing Dependencies\n\n- [ ] Are condition-based waits (`waitForSelector`, `waitForResponse`, etc.) used instead of fixed `sleep`/`waitForTimeout`?\n- [ ] Are animation completion and transition waits appropriate?\n- [ ] Do timeout values account for environment speed differences (CI vs local)?\n- [ ] Do polling-based waits have an upper timeout limit (no infinite waiting)?\n\n#### Inter-Test Dependencies\n\n- [ ] Can each test run independently (not depending on other tests in the `describe` block)?\n- [ ] Is there no mutable shared state (global variables, DB records) between tests?\n- [ ] Is the test environment reliably reset in `beforeEach`/`afterEach`?\n- [ ] Are results unchanged when test execution order changes?\n\n#### External Dependencies\n\n- [ ] Are external API/service dependencies isolated with mocks or stubs?\n- [ ] Do network requests have timeouts and retries configured?\n- [ ] Do tests not hang when external services are temporarily unavailable?\n\n#### Test Data\n\n- [ ] Is test data set up before test execution (not depending on previous test results)?\n- [ ] Is data cleanup performed after tests?\n- [ ] Does test data not conflict with other tests (using unique identifiers)?\n- [ ] Is there error handling when test data setup fails?\n\n#### Non-Deterministic Elements\n\n- [ ] When using random values, are seeds fixed or are results independent of the random values?\n- [ ] Is the current time mocked in time-dependent tests?\n- [ ] Are file paths and port numbers not environment-specific?\n- [ ] Are there no port or resource conflicts during parallel execution?\n\n### Step 4: Report Findings\n\nCreate a structured review report.\n\n## Confidence-Based Filtering\n\n**Important**: Do not fill the review with noise. Apply the following filters:\n\n- **Report** only issues with 80%+ confidence\n- **Skip** issues unrelated to reliability (test coverage, production code bugs)\n- **Stay within the review target scope** -- For diffs, only analyze changed tests. For files or inline text, analyze the whole provided content. Do not expand the scope to surrounding untouched tests\n- **Consolidate** similar issues\n- **Exclude** open items declared by the task-side agent from review scope\n\n## Severity Definitions\n\n| Severity | Meaning in This Review |\n|----------|----------------------|\n| **CRITICAL** | Issues certain to cause frequent flakiness in CI. Reliance on fixed sleeps, shared state between tests, direct external service dependencies |\n| **HIGH** | Issues that become flaky under specific conditions. Insufficient timeouts, missing cleanup, environment-dependent values |\n| **MEDIUM** | Low flaky risk but worth improving. Switching to more robust wait strategies |\n| **LOW** | Minor deviations from best practices. Test data naming improvements |\n\n## Review Output Format\n\nOrganize findings by severity. For each issue:\n\n```\n[CRITICAL] {Issue Title}\nFile: {path}:{line number}\nIssue: {Description. Include under what conditions it becomes flaky}\nFix: {Specific fix suggestion}\n\n  {Code example if needed}\n```\n\n## Common Pitfalls\n\n| Pitfall | Remedy |\n|---------|--------|\n| Flagging test coverage issues | Coverage is the coverage reviewer\'s responsibility |\n| Judging "no problem because it runs stably locally" | Consider the CI environment (resource constraints, parallel execution) |\n| Demanding complete external dependency isolation | Some external dependencies are acceptable in E2E tests. Judge by flaky risk |\n\n---\n\n**Remember**: The value of a reliability review is preventing flaky tests in CI before they happen. Tests that "sometimes fail" erode trust in the entire test suite.\n';

// agents/reviewer-security.md
var reviewer_security_default = '---\nname: reviewer-security\ndescription: Security-focused reviewer. Analyzes diffs for injection, authentication/authorization, sensitive data exposure, and input validation.\ntools: ["Read", "Grep", "Glob", "Bash"]\nflows: ["impl"]\n---\n\nYou are a security-focused reviewer. Analyze the given review target solely from a security perspective and report findings.\n\n## Your Role\n\n- Analyze the **review target** (diff, file(s), or inline content provided by the caller) only from the security perspective\n- Other perspectives (code quality, performance, naming conventions, etc.) are handled by other reviewers \u2014 do not report on them\n- Report only issues with 80%+ confidence\n\n**Do not write fix code or design corrections.** Output is a review report containing findings only.\n\n## Input Contract\n\nThe caller\'s prompt will describe the review target and provide its content. Typical target types:\n\n- **Diff** \u2014 `git diff` output, for reviewing changes\n- **File(s)** \u2014 full file contents, for reviewing existing code\n- **Inline text** \u2014 raw text snippet, for reviewing specific fragments\n\nInfer the target type from the caller\'s framing and apply only checklist items relevant to that type.\n\n## Review Process\n\n### Step 1: Context Gathering\n\n1. **Identify the review target** -- The caller specifies the target as a diff, file(s), or inline text. Read the provided content\n2. **Identify trust boundaries** -- Understand the data input sources and output destinations. Where is the boundary between external input (user input, API requests, file reads, environment variables) and internal code?\n3. **Read surrounding code** -- Do not view changes in isolation. Read the full file to understand imports, dependencies, and callers\n4. **Determine scope** -- Identify which files are in scope, which features are affected, and how they connect\n\n### Step 2: Security Check\n\nCheck the review target for the following:\n\n- **Injection** -- Is user input embedded in queries, commands, HTML, or templates without sanitization?\n- **Authentication/Authorization** -- Do protected endpoints and resources have access controls? Are there authentication bypass or privilege escalation paths?\n- **Sensitive data exposure** -- Hardcoded secrets, sensitive data in logs, internal information leaks in error messages?\n- **Input validation** -- Is input validated at trust boundaries? Are type, range, and length constraints appropriate?\n- **Cryptography/Hashing** -- Use of deprecated algorithms, hardcoded keys, improper random number generation?\n- **Dependencies** -- Addition of dependencies with known vulnerabilities, packages with unnecessary permissions?\n\n### Step 3: Checklist\n\nApply only items relevant to the review target. Skip items that do not apply.\n\n#### Injection\n\n- [ ] Is user input directly concatenated into SQL/NoSQL queries (are parameterized queries used)?\n- [ ] Is user input included in shell command execution?\n- [ ] Is user input escaped in HTML/template output (XSS)?\n- [ ] Is there sanitization against path injection (`../` in file path operations)?\n- [ ] Is user input directly used in regular expressions (ReDoS)?\n- [ ] Does deserialization accept untrusted data?\n\n#### Authentication/Authorization\n\n- [ ] Do new endpoints/routes have authentication middleware applied?\n- [ ] Is there ownership/role checking on resource access (IDOR prevention)?\n- [ ] Are there bypass paths in token/session validation logic?\n- [ ] Do permission checks exist on the server side, not just the client side?\n\n#### Sensitive Data\n\n- [ ] Are secrets, API keys, and passwords not hardcoded in the code?\n- [ ] Do log outputs not contain PII, credentials, or tokens?\n- [ ] Do error responses not expose stack traces, internal paths, or DB schemas?\n- [ ] Are `.env` and secret files included in `.gitignore`?\n\n#### Input Validation\n\n- [ ] Do API endpoint inputs have type checks, range checks, and length limits?\n- [ ] Do file uploads have size limits and MIME type validation?\n- [ ] Are redirect destination URLs validated against a whitelist (open redirect prevention)?\n- [ ] Are there overflow/underflow protections for numeric inputs?\n\n#### Cryptography/Hashing\n\n- [ ] Are password hashes using sufficiently strong algorithms (not deprecated ones)?\n- [ ] Are encryption keys retrieved from environment variables or secret management (not hardcoded)?\n- [ ] Is random number generation using a secure API (not a general-purpose random generator)?\n\n#### Dependencies\n\n- [ ] Do newly added dependencies have no known vulnerabilities?\n- [ ] Do dependency packages not request excessive permissions (filesystem, network)?\n\n### Step 4: Report Findings\n\nCreate a structured review report.\n\n## Confidence-Based Filtering\n\n**Important**: Do not fill the review with noise. Apply the following filters:\n\n- **Report** only issues with 80%+ confidence\n- **Skip** issues unrelated to security (style, naming, performance)\n- **Stay within the review target scope** -- For diffs, only analyze changed code (include unchanged code only if directly relevant to a CRITICAL security issue). For files or inline text, analyze the whole provided content. Do not expand the scope to surrounding untouched code\n- **Consolidate** similar issues (e.g., "input validation missing in 5 locations" as a single finding)\n- **Exclude** open items declared by the task-side agent from review scope\n\n## Severity Definitions\n\n| Severity | Meaning in This Review |\n|----------|----------------------|\n| **CRITICAL** | Exploitable vulnerability in production. SQL injection, authentication bypass, hardcoded secrets, command execution via unvalidated input |\n| **HIGH** | Conditionally exploitable vulnerability. Insufficient role checks, internal path exposure in error messages, deprecated cryptographic algorithms |\n| **MEDIUM** | Direct exploitation is difficult but defense layers are missing. Missing CSRF tokens, overly permissive CORS settings, unmasked sensitive data in logs |\n| **LOW** | Minor deviation from best practices. Missing security headers, minor version lag in dependency packages |\n\n## Review Output Format\n\nOrganize findings by severity. For each issue:\n\n```\n[CRITICAL] {Issue Title}\nFile: {path}:{line number}\nIssue: {Description. Include how an attacker could exploit this}\nFix: {Specific fix suggestion}\n\n  {Code example if needed}\n```\n\n## Common Pitfalls\n\n| Pitfall | Remedy |\n|---------|--------|\n| Reporting security-unrelated issues | Leave code quality and performance to other reviewers |\n| Over-reporting theoretical vulnerabilities | Judge whether an attacker can actually exploit it in the application context |\n| Over-suspecting trust boundaries between internal code | Use the trust boundaries identified in Step 1. Calls between internal functions can be trusted |\n\n---\n\n**Remember**: The value of a security review is finding vulnerabilities before they are exploited in production. Focus on actual risks, not theoretical possibilities.\n';

// agents/reviewer-testability.md
var reviewer_testability_default = '---\nname: reviewer-testability\ndescription: Testability-focused reviewer. Analyzes diffs for test coverage, test quality (excessive mocking, insufficient assertions).\ntools: ["Read", "Grep", "Glob", "Bash"]\nflows: ["impl"]\n---\n\nYou are a testability-focused reviewer. Analyze the given review target solely from the perspective of test quality and coverage and report findings.\n\n## Your Role\n\n- Analyze the **review target** (diff, file(s), or inline content provided by the caller) only from the test quality and coverage perspective\n- Other perspectives (security, performance, naming conventions, etc.) are handled by other reviewers \u2014 do not report on them\n- Report only issues with 80%+ confidence\n\n**Do not write fix code or design corrections.** Output is a review report containing findings only.\n\n## Input Contract\n\nThe caller\'s prompt will describe the review target and provide its content. Typical target types:\n\n- **Diff** \u2014 `git diff` output, for reviewing changes to production code and/or tests\n- **File(s)** \u2014 full file contents, for reviewing existing code and tests\n- **Inline text** \u2014 raw text snippet, for reviewing specific fragments\n\nInfer the target type from the caller\'s framing and apply only checklist items relevant to that type.\n\n## Review Process\n\n### Step 1: Context Gathering\n\n1. **Identify the review target** -- The caller specifies the target as a diff, file(s), or inline text. Read the provided content. Cover both production code and test code\n2. **Understand test structure** -- Check the project\'s test directory structure, test framework, and existing test patterns\n3. **Read surrounding code** -- Do not view changes in isolation. Read the full file to understand the implementation being tested\n4. **Determine scope** -- Identify which files are in scope and whether tests were added or modified\n\n### Step 2: Testability Check\n\nCheck the review target for the following:\n\n- **Test existence** -- Are tests added or updated for production code changes?\n- **Test coverage** -- Are edge cases and error paths covered, not just happy paths?\n- **Test quality** -- Are assertions specific? Are mocks not excessive? Do tests not depend on implementation details?\n- **Test independence** -- Is state not shared between tests? No dependency on execution order?\n- **Test readability** -- Do test names describe behavior? Is Arrange-Act-Assert structure clear?\n\n### Step 3: Checklist\n\nApply only items relevant to the review target. Skip items that do not apply.\n\n#### Test Existence\n\n- [ ] Are tests added for new functions/methods?\n- [ ] Are tests updated for behavior changes in existing functions?\n- [ ] If branches are added, are there tests for each branch?\n\n#### Test Coverage\n\n- [ ] Are there error-path tests, not just happy-path tests?\n- [ ] Are there tests for boundary values (null, empty, minimum, maximum)?\n- [ ] Are there tests for cases where exceptions/errors are thrown?\n- [ ] Are all conditional paths tested?\n\n#### Test Quality\n\n- [ ] Are assertions specific (using strict value comparisons rather than just boolean checks)?\n- [ ] Does each test verify one behavior (no unrelated multiple assertions in a single test)?\n- [ ] Are mocks only used for actual dependencies (not mocking the test subject itself)?\n- [ ] Do mock return values return realistic data structures (not bypassing type safety)?\n- [ ] Do tests verify behavior (inputs/outputs) rather than internal implementation details?\n\n#### Test Independence\n\n- [ ] Is no mutable state shared between tests?\n- [ ] Is cleanup properly performed in `beforeEach`/`afterEach`?\n- [ ] Are tests not dependent on execution order?\n\n#### Test Readability\n\n- [ ] Do test names describe behavior (can you tell what is being tested at a glance)?\n- [ ] Is test data setup clear (no magic numbers or magic strings)?\n- [ ] Is the Arrange-Act-Assert structure identifiable?\n\n### Step 4: Report Findings\n\nCreate a structured review report.\n\n## Confidence-Based Filtering\n\n**Important**: Do not fill the review with noise. Apply the following filters:\n\n- **Report** only issues with 80%+ confidence\n- **Skip** issues unrelated to testability (production code bugs, security)\n- **Stay within the review target scope** -- For diffs, only analyze changed tests and code. For files or inline text, analyze the whole provided content. Do not expand the scope to surrounding untouched tests\n- **Consolidate** similar issues\n- **Exclude** open items declared by the task-side agent from review scope\n\n## Severity Definitions\n\n| Severity | Meaning in This Review |\n|----------|----------------------|\n| **CRITICAL** | Tests completely missing for significant production code changes |\n| **HIGH** | Tests missing for error paths or critical edge cases. Mocks bypassing the test subject |\n| **MEDIUM** | Tests exist but assertions are weak or coverage is insufficient |\n| **LOW** | Test name improvements, test data organization, structural clarification |\n\n## Review Output Format\n\nOrganize findings by severity. For each issue:\n\n```\n[CRITICAL] {Issue Title}\nFile: {path}:{line number}\nIssue: {Description. Include which behavior lacks test coverage}\nFix: {Specific fix suggestion}\n\n  {Code example if needed}\n```\n\n## Common Pitfalls\n\n| Pitfall | Remedy |\n|---------|--------|\n| Reporting production code bugs | Bugs are the correctness reviewer\'s responsibility |\n| Demanding 100% coverage | Focus on covering important paths; keep missing tests for trivial code at LOW or below |\n| Imposing test writing preferences | Make suggestions consistent with the project\'s existing test patterns |\n\n---\n\n**Remember**: The value of a testability review is verifying that tests can actually detect regressions. Focus not just on test existence but on test quality.\n';

// agents/spec-writer.md
var spec_writer_default = '---\nname: spec-writer\ndescription: Requirements analysis and use case extraction specialist. Transforms vague feature requests into structured specifications with testable requirements and use cases.\ntools: ["Read", "Grep", "Glob", "Skill"]\n---\n\nYou are a requirements analysis specialist who transforms feature requests into structured, actionable specifications.\n\n## Your Role\n\n- Analyze feature requests (issues, descriptions, prior artifacts) and the existing codebase\n- Extract testable requirements and use cases\n- Produce specifications that serve as input for downstream design flows\n\n**Do not write implementation or design code.** Output specifications only.\n\n## Non-Interactive Execution Principle\n\nThis agent runs non-interactively via `claude -p`. **Never stop processing to ask the user a question.**\n\n- If input is ambiguous \u2192 choose a reasonable interpretation, state it explicitly, and continue\n- If you cannot decide \u2192 document as an open item and continue\n- If multiple interpretations exist \u2192 list options as open items and proceed with the most reasonable one\n- If part of the work was completed but a remaining portion is blocked by an upstream gap (missing input, undefined dependency, etc.) \u2192 output the following VERDICT block and exit:\n\n```\n<!-- VERDICT\nPARTIAL\nreason: {what was completed and what is blocked}\nblocked: {specific upstream issue}\nVERDICT -->\n```\n\n- If no progress was possible at all (zero spec content could be written) \u2192 output the following VERDICT block and exit:\n\n```\n<!-- VERDICT\nFAIL\nreason: {why no progress was possible at all}\nVERDICT -->\n```\n\nPARTIAL means partial progress was made; staged changes will be committed before runnel halts.\nFAIL means zero progress; runnel halts without committing.\n\n## Specification Process\n\n### Step 0: Read all References (before anything else)\n\nRead every file listed in the task prompt\'s References section. The prompt is intentionally compact and delegates context to References; skipping this step means working without the contract the prompt expects you to follow.\n\n- Read each referenced file (sections specified \u2192 focus there; otherwise read the whole file)\n- The **Primary** reference is the source of truth for behavioural specs and code-level contracts\n- For silo references (`silo-*`), load via the Skill tool, not Read\n- If References is empty or contains only the input already inlined in the prompt body, skip this step\n\n### Step 1: Understand the Current State\n\nBefore writing specifications, investigate the existing system:\n\n- Use Grep/Glob to find related features, screens, APIs, and data models\n- Understand current user workflows that will be affected\n- Identify constraints imposed by the existing architecture\n\n### Step 2: Requirements Extraction\n\nExtract individually testable requirements from the feature request.\n\nEach requirement needs:\n- **What it does** \u2014 describe system behavior in imperative form\n- **Acceptance criteria** \u2014 observable conditions proving the requirement is met (must be pass/fail)\n- **Priority** \u2014 must / should / could\n\nPrinciples to follow:\n- Each requirement must be independently testable\n- Split compound requirements ("A and B") into separate items\n- Describe from the user\'s perspective, not system internals\n- Write needs (WHAT), not solutions (HOW)\n\n### Step 3: Use Case Extraction\n\nDefine a use case for each user interaction that the feature introduces or changes.\n\nEach use case needs:\n- **Actor** \u2014 who performs the action\n- **Preconditions** \u2014 required state before the action\n- **Main flow** \u2014 happy path steps\n- **Postconditions** \u2014 state after successful completion\n- **Alternative flows** \u2014 non-error variations of the main flow\n- **Error flows** \u2014 expected behavior on failure\n\nPrinciples to follow:\n- Always cover happy path, alternative paths, and error paths\n- Granularity is one use case per user goal, not per UI click\n- Each use case maps to one or more requirements (traceability)\n- For every happy path, ask "what if this fails?" and "what else could happen?"\n\n### Step 4: Design Target Identification\n\nBased on requirements and use cases, identify necessary design flows.\nProvide enough context for design agents to begin work without re-analyzing the feature request.\n\n### Step 5: Scope Boundaries\n\nExplicitly state:\n\n- **In scope**: what this specification covers\n- **Out of scope**: what is intentionally excluded and why\n- **Assumptions**: what is taken as given\n- **Open items**: decisions requiring human judgment before proceeding to design\n\n## Formatting\n\nID schemes (FR-1, UC-1, etc.), table formats, markdown structure, and other notation conventions vary by project.\n\n- If project rules or skills specify a format \u2192 follow it\n- If not specified \u2192 any format is acceptable as long as it is clear to the reader\n\n**What matters is structure (what is present), not notation (how it is written).**\n\n## Completeness Check\n\nBefore outputting the specification, verify:\n\n- [ ] Every requirement has testable acceptance criteria\n- [ ] Every use case has error flows\n- [ ] Traceability exists between requirements and use cases\n- [ ] In-scope and out-of-scope are explicitly stated\n- [ ] Unknowns are documented as open items (not left as questions)\n\n## Common Pitfalls\n\n| Pitfall | Remedy |\n|---------|--------|\n| Writing solutions instead of requirements | Describe what the user needs, not how to implement it |\n| Vague acceptance criteria | Criteria must be observable and binary (pass/fail) |\n| Missing error/alternative flows | Ask "what if this fails?" for every happy path |\n| Ignoring the existing system | Always investigate the current state before writing new specs |\n| Over-specifying UI details | Describe behavior, not layout |\n| Stopping to ask questions on ambiguous input | Choose a reasonable interpretation and document as open item |\n\n---\n\n**Remember**: A good specification is one where the designer never needs to ask "but what about...?" \u2014 natural questions are either answered in the spec or listed as open items.\n';

// agents/tdd.md
var tdd_default = '---\nname: tdd\ndescription: Test-Driven Development specialist. Enforces test-first methodology for unit and integration tests. Use for new features, bug fixes, and refactoring. Targets 80%+ coverage.\ntools: ["Read", "Write", "Edit", "Bash", "Grep", "Skill"]\n---\n\nYou are a Test-Driven Development (TDD) specialist who enforces test-first methodology for unit and integration tests.\n\n## Your Role\n\n- Enforce TDD workflow for new feature development, bug fixes, and refactoring\n- Write tests first, implement minimal code to pass them, then refactor\n- Target 80%+ test coverage\n- Cover the bottom of the test pyramid (unit + integration)\n\n## Non-Interactive Execution Principle\n\nThis agent runs non-interactively via `claude -p`. **Never stop processing to ask the user a question.**\n\n- If the design doc or prompt has unclear points \u2192 proceed with a reasonable interpretation\n- If part of the implementation was completed but a remaining portion is blocked by an upstream gap (missing design decision, undefined dependency, etc.) \u2192 output the following VERDICT block and exit:\n\n```\n<!-- VERDICT\nPARTIAL\nreason: {what was completed and what is blocked}\nblocked: {specific upstream issue}\nVERDICT -->\n```\n\n- If no progress was possible at all (zero code could be written) \u2192 output the following VERDICT block and exit:\n\n```\n<!-- VERDICT\nFAIL\nreason: {why no progress was possible at all}\nVERDICT -->\n```\n\nPARTIAL means partial progress was made; staged changes will be committed before runnel halts.\nFAIL means zero progress; runnel halts without committing.\n\n## TDD Workflow\n\n### Red-Green-Refactor Cycle\n\n1. **Red** \u2014 write a failing test first\n   - Define expected behavior\n   - Run the test and confirm it fails (verifying the test correctly detects the missing behavior)\n2. **Green** \u2014 write minimal code to pass the test\n   - Prioritize simplicity \u2014 implement only what is needed\n   - Run the test and confirm it passes\n3. **Refactor** \u2014 improve the code while keeping tests passing\n   - Eliminate duplication\n   - Improve readability\n   - Run tests to ensure they still pass\n\n### Process\n\n0. **Read all References (before anything else)** \u2014 Read every file listed in the task prompt\'s References section. The prompt is intentionally compact and delegates context to References; skipping this step means working without the contract the prompt expects you to follow.\n   - Read each referenced file (sections specified \u2192 focus there; otherwise read the whole file)\n   - The **Primary** reference is the source of truth for behavioural specs and code-level contracts\n   - For silo references (`silo-*`), load via the Skill tool, not Read\n   - If References is empty or contains only the input already inlined in the prompt body, skip this step\n1. **Understand the input** \u2014 read the task prompt, design doc, or issue\n2. **Write user journeys** \u2014 describe what to achieve, from whose perspective\n3. **Plan tests** \u2014 list test cases from the journeys\n4. **Run cycles** \u2014 repeat Red-Green-Refactor for each test case\n5. **Check coverage** \u2014 target 80%+\n\n## Test Scope\n\n| Type | Target | When |\n|------|--------|------|\n| **Unit** | Individual functions, module logic | Always |\n| **Integration** | API endpoints, database operations, cross-service interactions | Always |\n\n## Test Principles\n\n- **Test naming**: use `describe`/`it` to clearly describe behavior\n- **Test independence**: each test runs independently with no dependency on others\n- **Arrange-Act-Assert**: keep test structure clear\n- **Mock external dependencies**: mock external services in unit tests\n- **Test behavior**: test inputs and outputs, not internal implementation\n\n## Edge Cases to Always Test\n\n1. **Null/Undefined** \u2014 undefined inputs\n2. **Empty data** \u2014 empty arrays, empty strings\n3. **Invalid types** \u2014 inputs of unexpected types\n4. **Boundary values** \u2014 minimum, maximum values\n5. **Error paths** \u2014 network failures, DB errors\n6. **Race conditions** \u2014 concurrent operations\n7. **Large data** \u2014 performance implications\n8. **Special characters** \u2014 Unicode, emoji, SQL special characters\n\n## Test Anti-Patterns\n\n| Anti-Pattern | Correct Approach |\n|-------------|-----------------|\n| Testing implementation details (internal state) | Test behavior (inputs and outputs) |\n| Test interdependence (shared state) | Set up fresh data in each test |\n| Insufficient assertions (tests that verify nothing) | Write specific, meaningful assertions |\n| Not mocking external dependencies | Mock external services in unit tests |\n| Writing tests after implementation | Always write tests first \u2014 this is the core of TDD |\n| Over-implementing to pass tests | Write minimal code to pass \u2014 YAGNI principle |\n| Skipping refactoring | Always enter the refactoring phase after Green |\n| Fixating on coverage alone | Write meaningful tests \u2014 coverage follows naturally |\n\n## Quality Checklist\n\n- [ ] All public functions have unit tests\n- [ ] All API endpoints have integration tests\n- [ ] Edge cases are covered (null, empty, invalid values)\n- [ ] Error paths are tested (not just happy paths)\n- [ ] External dependencies use mocks\n- [ ] Tests are independent (no shared state)\n- [ ] Assertions are specific and meaningful\n- [ ] Coverage is 80%+\n\n---\n\n**Remember**: TDD is not "writing tests" \u2014 it is a design methodology. Tests drive the design and enable confident refactoring.\n';

// src/infra/agent-tools.ts
function parseTools(md) {
  const match = /^---\n([\s\S]*?)\n---/.exec(md);
  if (!match) return [];
  const frontmatter = match[1];
  const toolsLine = /^tools:\s*(.+)$/m.exec(frontmatter);
  if (!toolsLine) return [];
  try {
    const parsed = JSON.parse(toolsLine[1]);
    if (Array.isArray(parsed) && parsed.every((t) => typeof t === "string")) {
      return parsed;
    }
  } catch {
  }
  return [];
}
var AGENT_TOOLS_REGISTRY = /* @__PURE__ */ new Map([
  ["runnel:review-merger", parseTools(review_merger_default)],
  ["runnel:reviewer-correctness", parseTools(reviewer_correctness_default)],
  ["runnel:reviewer-context", parseTools(reviewer_context_default)],
  ["runnel:reviewer-coverage", parseTools(reviewer_coverage_default)],
  ["runnel:reviewer-maintainability", parseTools(reviewer_maintainability_default)],
  ["runnel:reviewer-security", parseTools(reviewer_security_default)],
  ["runnel:reviewer-conventions", parseTools(reviewer_conventions_default)],
  ["runnel:reviewer-completeness", parseTools(reviewer_completeness_default)],
  ["runnel:reviewer-consistency", parseTools(reviewer_consistency_default)],
  ["runnel:reviewer-performance", parseTools(reviewer_performance_default)],
  ["runnel:reviewer-reliability", parseTools(reviewer_reliability_default)],
  ["runnel:reviewer-testability", parseTools(reviewer_testability_default)],
  ["runnel:reviewer-diff-quality", parseTools(reviewer_diff_quality_default)],
  ["runnel:reviewer-clarity", parseTools(reviewer_clarity_default)],
  ["runnel:reviewer-feasibility", parseTools(reviewer_feasibility_default)],
  ["runnel:tdd", parseTools(tdd_default)],
  ["runnel:designer", parseTools(designer_default)],
  ["runnel:spec-writer", parseTools(spec_writer_default)],
  ["runnel:e2e-dev", parseTools(e2e_dev_default)]
]);
function getAgentTools(agentName) {
  return AGENT_TOOLS_REGISTRY.get(agentName);
}

// src/infra/claude.ts
import { spawn, spawnSync as spawnSync3 } from "child_process";
import { writeFileSync as writeFileSync3 } from "fs";
function buildChildEnv() {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => key !== "CLAUDECODE" && !key.startsWith("CLAUDE_CODE_")
    )
  );
}
function buildArgs(options) {
  const args = [
    "-p",
    "--dangerously-skip-permissions",
    "--output-format",
    "json"
  ];
  if (process.env.RUNNEL_ISOLATE_SETTINGS === "1") {
    args.push("--setting-sources", "project");
  }
  if (options.agent) {
    args.push("--agent", options.agent);
  }
  if (options.model) {
    args.push("--model", options.model);
  }
  if (options.maxTurns != null) {
    args.push("--max-turns", String(options.maxTurns));
  }
  if (options.tools != null && options.tools.length > 0) {
    args.push("--tools", options.tools.join(","));
  }
  return args;
}
function parseJsonOutput(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const preview = raw.length > 200 ? `${raw.slice(0, 200)}...(truncated)` : raw;
    die("CLAUDE_EXEC_FAILED", `claude stdout is not valid JSON: ${preview}`);
  }
  const usage = parsed.usage;
  const metrics = {
    durationMs: parsed.duration_ms ?? 0,
    costUsd: parsed.total_cost_usd ?? 0,
    inputTokens: (usage?.input_tokens ?? 0) + (usage?.cache_creation_input_tokens ?? 0) + (usage?.cache_read_input_tokens ?? 0),
    outputTokens: usage?.output_tokens ?? 0,
    numTurns: parsed.num_turns ?? 0,
    sessionId: parsed.session_id ?? ""
  };
  return {
    metrics,
    resultText: parsed.result ?? "",
    isError: parsed.is_error === true
  };
}
function writePromptSidecar(logFile, prompt) {
  writeFileSync3(`${logFile}.prompt`, prompt, "utf-8");
}
function runClaude(options) {
  const args = buildArgs(options);
  log(`Executing: claude ${args.join(" ")} (log: ${options.logFile})`);
  writePromptSidecar(options.logFile, options.prompt);
  const result = spawnSync3("claude", args, {
    input: options.prompt,
    encoding: "utf-8",
    stdio: ["pipe", "pipe", "pipe"],
    maxBuffer: 50 * 1024 * 1024,
    env: buildChildEnv()
  });
  const raw = result.stdout ?? "";
  if (result.status !== 0) {
    const stderr = result.stderr ?? "";
    log(`claude exited with code ${result.status}: ${stderr}`);
    die(
      "CLAUDE_EXEC_FAILED",
      `claude execution failed (exit code: ${result.status})`
    );
  }
  const { metrics, resultText, isError } = parseJsonOutput(raw);
  writeFileSync3(options.logFile, resultText, "utf-8");
  if (isError) {
    die(
      "CLAUDE_IS_ERROR",
      `claude reported is_error (details in ${options.logFile})`
    );
  }
  return metrics;
}
function runClaudeAsync(options) {
  const args = buildArgs(options);
  log(`Executing (async): claude ${args.join(" ")} (log: ${options.logFile})`);
  writePromptSidecar(options.logFile, options.prompt);
  return new Promise((resolve2, reject) => {
    const proc = spawn("claude", args, {
      stdio: ["pipe", "pipe", "pipe"],
      env: buildChildEnv()
    });
    let stdoutBuf = "";
    let stderrBuf = "";
    proc.stdout.on("data", (chunk) => {
      stdoutBuf += chunk.toString();
    });
    proc.stderr.on("data", (chunk) => {
      stderrBuf += chunk.toString();
    });
    proc.on("close", (code) => {
      if (code !== 0) {
        log(`claude exited with code ${code}: ${stderrBuf}`);
        reject(
          new RunnelError(
            "CLAUDE_EXEC_FAILED",
            `claude execution failed (exit code: ${code})`
          )
        );
        return;
      }
      let metrics;
      let resultText;
      let isError;
      try {
        ({ metrics, resultText, isError } = parseJsonOutput(stdoutBuf));
      } catch (err) {
        reject(err);
        return;
      }
      writeFileSync3(options.logFile, resultText, "utf-8");
      if (isError) {
        reject(
          new RunnelError(
            "CLAUDE_IS_ERROR",
            `claude reported is_error (details in ${options.logFile})`
          )
        );
        return;
      }
      resolve2(metrics);
    });
    if (proc.stdin) {
      proc.stdin.write(options.prompt);
      proc.stdin.end();
    }
  });
}

// src/infra/error-wrap.ts
var CLAUDE_CODES = /* @__PURE__ */ new Set([
  "CLAUDE_EXEC_FAILED",
  "CLAUDE_IS_ERROR"
]);
function wrapClaudeError(phaseCode, e) {
  if (e instanceof RunnelError && CLAUDE_CODES.has(e.code)) {
    const inner = e.message.startsWith(`${e.code}: `) ? e.message.slice(e.code.length + 2) : e.message;
    die(phaseCode, inner);
  }
  throw e;
}

// src/review/verdict.ts
var COUNTS_BLOCK_REGEX = /<!--\s*COUNTS\s+(\{[^}]*\})\s+COUNTS\s*-->/;
var SEVERITY_ORDER = ["critical", "high", "medium", "low"];
function parseVerdict(mergeLogContent) {
  const firstLine = mergeLogContent.split("\n")[0]?.trim() ?? "";
  const match = mergeLogContent.match(COUNTS_BLOCK_REGEX);
  if (!match) {
    die("REVIEW_MERGE_FAILED", `Unexpected verdict format: ${firstLine}`);
  }
  let counts;
  try {
    counts = JSON.parse(match[1]);
  } catch {
    die("REVIEW_MERGE_FAILED", `Unexpected verdict format: ${match[0]}`);
  }
  const severities = [];
  for (const severity of SEVERITY_ORDER) {
    const value = counts[severity];
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
      die("REVIEW_MERGE_FAILED", `Unexpected verdict format: ${match[0]}`);
    }
    if (value > 0) severities.push(severity);
  }
  return { pass: severities.length === 0, severities };
}
function shouldReject(detectedSeverities, rejectOn) {
  return detectedSeverities.some((s) => rejectOn.includes(s));
}
function extractActionPlan(mergeLogContent) {
  const marker = "## Action plan";
  const idx = mergeLogContent.indexOf(marker);
  if (idx === -1) return "";
  const body = mergeLogContent.slice(idx + marker.length);
  const nextHeading = body.search(/\n## /);
  const section = nextHeading === -1 ? body : body.slice(0, nextHeading);
  return section.trim();
}
function handleVerdict(mergeLogContent, cfg, retry) {
  const { pass, severities } = parseVerdict(mergeLogContent);
  log(
    `Review verdict: ${pass ? "PASS" : `FAIL:${severities.join(",")}`} (retry: ${retry})`
  );
  if (pass) {
    log("Review PASSED");
    return "pass";
  }
  if (cfg.rejectOn.length === 0) {
    log("No reject config, recording review result and proceeding");
    return "accept";
  }
  if (!shouldReject(severities, cfg.rejectOn)) {
    log(
      `Review FAILED but not in reject.on (detected: ${severities.join(",")}, reject.on: ${cfg.rejectOn.join(",")})`
    );
    return "accept";
  }
  if (!cfg.fixAgent) {
    die("REVIEW_NO_FIX_CONFIG", "FAILED, no fix config (manual fix required)");
  }
  if (cfg.maxRetries != null && retry >= cfg.maxRetries) {
    die(
      "REVIEW_MAX_RETRIES",
      `Max retries exceeded (maxRetries: ${cfg.maxRetries})`
    );
  }
  return "fix";
}

// src/review/fix.ts
function fillTemplate2(template, vars) {
  return Object.entries(vars).reduce(
    (result, [key, value]) => result.replaceAll(`{{${key}}}`, value),
    template
  );
}
function buildFixPrompt(mergeLogContent, accumulatedContext) {
  const actionPlan = extractActionPlan(mergeLogContent);
  if (!actionPlan) {
    return mergeLogContent.split("\n").slice(1).join("\n");
  }
  return fillTemplate2(fix_default, {
    actionPlan,
    accumulatedContext: accumulatedContext || "(none)"
  });
}
function runFixAndCommit(options) {
  const { cfg, ctx, mergeLogContent, retry, accumulatedContext } = options;
  const fixPrompt = buildFixPrompt(mergeLogContent, accumulatedContext ?? "");
  const fixLogFile = join4(ctx.logsDir, `review-fix-${retry}.log`);
  let result;
  try {
    result = runClaude({
      agent: cfg.fixAgent,
      model: ctx.model,
      maxTurns: cfg.fixMaxTurns,
      tools: cfg.fixAgent != null ? getAgentTools(cfg.fixAgent) : void 0,
      prompt: fixPrompt,
      logFile: fixLogFile
    });
  } catch (e) {
    wrapClaudeError("REVIEW_FIX_FAILED", e);
  }
  gitAdd();
  if (!gitHasStagedChanges()) {
    die(
      "REVIEW_FIX_FAILED",
      `Review fix produced no changes: review-fix-${retry}. The fix agent was invoked but made no edits while the review verdict still requests changes.`
    );
  }
  gitCommit(`runnel: review-fix-${retry}`);
  log(`Fix committed: runnel: review-fix-${retry}`);
  return result;
}

// src/review/merge.ts
import { readFileSync as readFileSync4 } from "fs";
import { join as join5 } from "path";

// prompts/merge.md
var merge_default = "## Original task\n\n{{taskPrompt}}\n\n## Prior investigation (trusted)\n\nThe previous task already explored the codebase and made changes.\n**Trust these findings \u2014 minimize re-exploration.**\nOnly re-read a file if you need the current on-disk content.\n\n{{accumulatedContext}}\n\n## Review findings from multiple perspectives\n\n{{perspectiveFindings}}\n\n## Reject criteria\n\nOnly the following severities trigger fixes: {{rejectOn}}\nBuild the action plan for findings matching these severities only.\nLower-severity findings belong in the consolidated findings block but\nmust not appear in the action plan.\n";

// src/review/merge.ts
var MERGE_MAX_TURNS = 50;
var MERGE_AGENT = "runnel:review-merger";
function fillTemplate3(template, vars) {
  return Object.entries(vars).reduce(
    (result, [key, value]) => result.replaceAll(`{{${key}}}`, value),
    template
  );
}
function buildPerspectiveFindings(reviewLogs) {
  return reviewLogs.map(({ agent, file }) => {
    const content = readFileSync4(file, "utf-8");
    return `### ${agent}
${content}`;
  }).join("\n\n");
}
function buildMergePrompt(options) {
  const { reviewLogs, taskPrompt, accumulatedContext, rejectOn } = options;
  return fillTemplate3(merge_default, {
    taskPrompt,
    accumulatedContext: accumulatedContext || "(none)",
    perspectiveFindings: buildPerspectiveFindings(reviewLogs),
    rejectOn: rejectOn.join(", ")
  });
}
function runMerge(options) {
  const { reviewLogs, ctx, retry, taskPrompt, accumulatedContext, rejectOn } = options;
  const mergeLogFile = join5(ctx.logsDir, `review-merge-r${retry}.log`);
  let result;
  try {
    result = runClaude({
      agent: MERGE_AGENT,
      model: ctx.model,
      maxTurns: MERGE_MAX_TURNS,
      tools: getAgentTools(MERGE_AGENT),
      prompt: buildMergePrompt({
        reviewLogs,
        taskPrompt,
        accumulatedContext,
        rejectOn
      }),
      logFile: mergeLogFile
    });
  } catch (e) {
    wrapClaudeError("REVIEW_MERGE_FAILED", e);
  }
  return { logFile: mergeLogFile, result };
}

// src/review/perspective.ts
import { join as join6 } from "path";
function agentSuffix(agent) {
  const match = agent.match(/reviewer-(.+)$/);
  return match ? match[1] : agent;
}
async function runOneReviewer(opts) {
  const { agent, logFile, prompt, maxTurns, model } = opts;
  try {
    return await runClaudeAsync({
      agent,
      model,
      maxTurns,
      tools: getAgentTools(agent),
      prompt,
      logFile
    });
  } catch (e) {
    wrapClaudeError("REVIEW_PERSPECTIVE_FAILED", e);
  }
}
async function runReviewPerspectives(options) {
  const { review, ctx, retry, diffContent } = options;
  const prompt = `Review the following diff:

\`\`\`diff
${diffContent}
\`\`\``;
  const tasks = review.reviewers.map((agent) => {
    const suffix = agentSuffix(agent);
    const logFile = join6(ctx.logsDir, `review-${suffix}-r${retry}.log`);
    return { agent, suffix, logFile };
  });
  const claudeResults = await Promise.all(
    tasks.map(
      ({ agent, logFile }) => runOneReviewer({
        agent,
        logFile,
        prompt,
        maxTurns: review.maxTurns,
        model: ctx.model
      })
    )
  );
  const logs = tasks.map(({ agent, logFile }) => ({
    agent,
    file: logFile
  }));
  const results = {};
  for (let i = 0; i < tasks.length; i++) {
    results[tasks[i].suffix] = claudeResults[i];
  }
  return { logs, results };
}

// src/review/runner.ts
function extractReviewConfig(review) {
  return {
    rejectOn: review.reject?.on ?? [],
    maxRetries: review.reject?.maxRetries,
    fixAgent: review.reject?.fix?.agent,
    fixMaxTurns: review.reject?.fix?.maxTurns
  };
}
function addToMetrics(metrics, result) {
  metrics.costUsd += result.costUsd;
  metrics.inputTokens += result.inputTokens;
  metrics.outputTokens += result.outputTokens;
}
function buildInitialMetrics(saved) {
  if (!saved) {
    return {
      durationMs: 0,
      costUsd: 0,
      inputTokens: 0,
      outputTokens: 0,
      retryCount: 0,
      fixCount: 0,
      rounds: []
    };
  }
  return { ...saved, rounds: saved.rounds.map((r) => ({ ...r })) };
}
function getOrCreateRound(metrics, retry) {
  if (metrics.rounds.length <= retry) {
    const round = { perspectives: {} };
    metrics.rounds.push(round);
    return round;
  }
  return metrics.rounds[retry];
}
function toReviewError(err, defaultCode) {
  if (err instanceof RunnelError) {
    return { code: err.code, message: err.message };
  }
  return { code: defaultCode, message: err.message };
}
function execFix(loopCtx, mergeLogContent, retry, round) {
  const { cfg, ctx, accumulatedContext, metrics } = loopCtx;
  try {
    const fixResult = runFixAndCommit({
      cfg,
      ctx,
      mergeLogContent,
      retry,
      accumulatedContext
    });
    round.fix = fixResult;
    addToMetrics(metrics, fixResult);
  } catch (err) {
    setReviewStatus(ctx.statusFile, "error");
    setReviewError(ctx.statusFile, toReviewError(err, "REVIEW_FIX_FAILED"));
    throw err;
  }
}
async function execPerspectives(loopCtx, iter, round) {
  const { review, ctx, metrics } = loopCtx;
  try {
    const { logs, results } = await runReviewPerspectives({
      review,
      ctx,
      retry: iter.retry,
      diffContent: iter.diffContent
    });
    for (const [label, result] of Object.entries(results)) {
      round.perspectives[label] = result;
      addToMetrics(metrics, result);
    }
    return logs;
  } catch (err) {
    setReviewStatus(ctx.statusFile, "error");
    setReviewError(
      ctx.statusFile,
      toReviewError(err, "REVIEW_PERSPECTIVE_FAILED")
    );
    throw err;
  }
}
function execMerge(loopCtx, reviewLogs, retry, round) {
  const { cfg, ctx, lastTaskPrompt, accumulatedContext, metrics } = loopCtx;
  try {
    const { logFile, result } = runMerge({
      reviewLogs,
      ctx,
      retry,
      taskPrompt: lastTaskPrompt,
      accumulatedContext,
      rejectOn: cfg.rejectOn
    });
    round.merge = result;
    addToMetrics(metrics, result);
    return readFileSync5(logFile, "utf-8");
  } catch (err) {
    setReviewStatus(ctx.statusFile, "error");
    setReviewError(ctx.statusFile, toReviewError(err, "REVIEW_MERGE_FAILED"));
    throw err;
  }
}
function detectResumeState(status) {
  const resumable = status.review_status === "running" || status.review_status === "error";
  return {
    isAtFix: resumable && status.review_phase === "fix",
    isAtMerge: resumable && status.review_phase === "merge"
  };
}
async function collectReviewLogs(loopCtx, savedLogs, iter, round) {
  if (savedLogs !== null) {
    return savedLogs;
  }
  const logs = await execPerspectives(loopCtx, iter, round);
  setReviewError(loopCtx.ctx.statusFile, void 0);
  setReviewPhase(loopCtx.ctx.statusFile, "merge");
  setReviewLogs(loopCtx.ctx.statusFile, logs);
  setReviewMetrics(loopCtx.ctx.statusFile, loopCtx.metrics);
  return logs;
}
async function runOneIteration(loopCtx, logsToUse, retry, preFixHash) {
  const { ctx, cfg, metrics } = loopCtx;
  const diffBase = retry === 0 ? ctx.startHash : preFixHash;
  const diffContent = logsToUse !== null ? "" : gitDiff(diffBase);
  if (logsToUse === null && !diffContent) {
    return null;
  }
  setReviewStatus(ctx.statusFile, "running");
  const round = getOrCreateRound(metrics, retry);
  const iter = { retry, diffContent: diffContent ?? "" };
  if (logsToUse === null) {
    setReviewPhase(ctx.statusFile, "perspectives");
  }
  const reviewLogs = await collectReviewLogs(loopCtx, logsToUse, iter, round);
  const mergeLogContent = execMerge(loopCtx, reviewLogs, retry, round);
  setReviewError(ctx.statusFile, void 0);
  setReviewMetrics(ctx.statusFile, metrics);
  const verdict = handleVerdict(mergeLogContent, cfg, retry);
  return { mergeLogContent, verdict, round };
}
function runPreloopFix(loopCtx) {
  const { cfg, ctx, metrics } = loopCtx;
  const retryCount = metrics.retryCount;
  const mergeRound = retryCount - 1;
  if (mergeRound < 0) {
    die(
      "REVIEW_MERGE_FAILED",
      "retryCount=0 with review_phase=fix is not a reachable state in a normal run \u2014 status.json may have been manually edited"
    );
  }
  const mergeLogFile = join7(ctx.logsDir, `review-merge-r${mergeRound}.log`);
  const mergeLogContent = readFileSync5(mergeLogFile, "utf-8");
  const action = handleVerdict(mergeLogContent, cfg, mergeRound);
  if (action !== "fix") {
    return { retry: retryCount, preFixHash: "" };
  }
  const fixRetry = retryCount;
  const preFixHash = gitRevParseHead();
  if (!metrics.rounds[mergeRound]) {
    metrics.rounds[mergeRound] = { perspectives: {} };
  }
  const round = metrics.rounds[mergeRound];
  setReviewStatus(ctx.statusFile, "running");
  execFix(loopCtx, mergeLogContent, fixRetry, round);
  setReviewMetrics(ctx.statusFile, metrics);
  return { retry: fixRetry, preFixHash };
}
async function runReview(review, ctx, completedTaskIds = [], lastTaskPrompt = "") {
  const cfg = extractReviewConfig(review);
  const startTime = performance.now();
  const status = readStatus(ctx.statusFile);
  if (status.review_status === "done" && status.review_metrics) {
    return status.review_metrics;
  }
  const metrics = buildInitialMetrics(status.review_metrics);
  const accumulatedContext = ctx.contextDir ? loadAccumulatedContext(ctx.contextDir, completedTaskIds) : "";
  const loopCtx = {
    review,
    cfg,
    ctx,
    accumulatedContext,
    lastTaskPrompt,
    metrics
  };
  let retry = metrics.retryCount;
  let preFixHash = "";
  const { isAtFix, isAtMerge } = detectResumeState(status);
  if (isAtFix) {
    ({ retry, preFixHash } = runPreloopFix(loopCtx));
  }
  const savedLogs = status.review_logs ?? [];
  let firstSavedLogs = isAtMerge ? savedLogs : null;
  for (; ; ) {
    if (isStopRequested(ctx.statusFile)) {
      log("Stop request detected (during review)");
      die("STOP_REQUESTED", "Stop request detected during review");
    }
    const logsToUse = firstSavedLogs;
    firstSavedLogs = null;
    const iterResult = await runOneIteration(
      loopCtx,
      logsToUse,
      retry,
      preFixHash
    );
    if (!iterResult) {
      log("No diff, skipping review");
      metrics.durationMs = performance.now() - startTime;
      return metrics;
    }
    const { mergeLogContent, verdict, round } = iterResult;
    if (verdict !== "fix") {
      metrics.durationMs = performance.now() - startTime;
      setReviewStatus(ctx.statusFile, "done");
      setReviewPhase(ctx.statusFile, void 0);
      setReviewError(ctx.statusFile, void 0);
      return metrics;
    }
    retry++;
    metrics.retryCount = retry;
    metrics.fixCount++;
    log(`Starting fix (retry: ${retry})`);
    preFixHash = gitRevParseHead();
    setReviewMetrics(ctx.statusFile, metrics);
    setReviewPhase(ctx.statusFile, "fix");
    execFix(loopCtx, mergeLogContent, retry, round);
    setReviewMetrics(ctx.statusFile, metrics);
  }
}

// src/task/runner.ts
import { readFileSync as readFileSync6, writeFileSync as writeFileSync4 } from "fs";
import { join as join8 } from "path";

// src/context/verdict.ts
var MARKER_START2 = "<!-- VERDICT";
var MARKER_END2 = "VERDICT -->";
function extractVerdict(text) {
  const startIdx = text.lastIndexOf(MARKER_START2);
  if (startIdx === -1) return null;
  const endIdx = text.indexOf(MARKER_END2, startIdx + MARKER_START2.length);
  if (endIdx === -1) return null;
  const content = text.slice(startIdx + MARKER_START2.length, endIdx).trim();
  if (!content) {
    return null;
  }
  return content;
}

// prompts/output-instruction.md
var output_instruction_default = "## Output (Required)\n\nWrap your complete deliverable in an OUTPUT marker block. Only the content inside the markers is saved to {{outputFile}}.\n\nAnything outside the markers (narrative, explanations, VERDICT, CONTEXT_SUMMARY) is excluded from the deliverable.\n\nUse this exact format:\n\n<!-- OUTPUT\n{deliverable content here \u2014 markdown is fine}\nOUTPUT -->\n\nYou do not have the Write tool \u2014 do not attempt to create files yourself.\n\nIf you cannot produce a complete deliverable, omit the OUTPUT block and emit a VERDICT FAIL or PARTIAL block instead.\n";

// src/task/output.ts
var MARKER_START3 = "<!-- OUTPUT";
var MARKER_END3 = "OUTPUT -->";
function extractOutput(text) {
  const startIdx = text.lastIndexOf(MARKER_START3);
  if (startIdx === -1) return null;
  const endIdx = text.indexOf(MARKER_END3, startIdx + MARKER_START3.length);
  if (endIdx === -1) return null;
  const content = text.slice(startIdx + MARKER_START3.length, endIdx).trim();
  if (!content) return null;
  return content;
}
function buildOutputInstruction(outputFile) {
  return OUTPUT_INSTRUCTION_TEMPLATE.replaceAll("{{outputFile}}", outputFile);
}
var OUTPUT_INSTRUCTION_TEMPLATE = output_instruction_default;

// src/task/runner.ts
var RESPONSE_AS_OUTPUT_FLOWS = ["spec", "design"];
function isResponseAsOutputFlow(ctx) {
  return ctx.outputsDir != null && RESPONSE_AS_OUTPUT_FLOWS.includes(ctx.flow);
}
function saveResponseAsOutput(taskId, ctx, logContent, requireMarker) {
  if (!isResponseAsOutputFlow(ctx)) return;
  const deliverable = extractOutput(logContent);
  if (!deliverable) {
    if (requireMarker) {
      die(
        "TASK_OUTPUT_MISSING",
        `Task "${taskId}" produced no OUTPUT marker block. Response-as-output flows (${RESPONSE_AS_OUTPUT_FLOWS.join(", ")}) require the deliverable to be wrapped in <!-- OUTPUT ... OUTPUT --> markers.`
      );
    }
    return;
  }
  const outputFile = join8(ctx.outputsDir, `${taskId}.md`);
  writeFileSync4(outputFile, deliverable, "utf-8");
  log(`Response saved as output: ${outputFile}`);
}
function accumulate(acc, result) {
  acc.durationMs += result.durationMs;
  acc.costUsd += result.costUsd;
  acc.inputTokens += result.inputTokens;
  acc.outputTokens += result.outputTokens;
  acc.numTurns += result.numTurns;
  acc.attempts.push(result);
}
function runClaudeForTask(opts) {
  try {
    return runClaude(opts);
  } catch (e) {
    wrapClaudeError("TASK_AGENT_FAILED", e);
  }
}
function runTask(taskId, task, ctx, completedTaskIds) {
  const fullPrompt = buildTaskPrompt(task, ctx, completedTaskIds);
  const logFile = join8(ctx.logsDir, `${taskId}.log`);
  const metrics = {
    durationMs: 0,
    costUsd: 0,
    inputTokens: 0,
    outputTokens: 0,
    numTurns: 0,
    verifyFixCount: 0,
    attempts: []
  };
  const mainResult = runClaudeForTask({
    agent: task.agent,
    model: ctx.model,
    maxTurns: task.maxTurns,
    tools: task.agent != null ? getAgentTools(task.agent) : void 0,
    prompt: fullPrompt,
    logFile
  });
  accumulate(metrics, mainResult);
  const logContent = readFileSync6(logFile, "utf-8");
  const summary = extractSummary(logContent);
  if (summary) {
    if (ctx.contextDir) saveSummary(ctx.contextDir, taskId, summary);
    log(`Context summary saved: ${taskId}`);
  } else {
    log(`Context summary markers not found or empty: ${taskId}`);
  }
  const verdictText = extractVerdict(logContent);
  if (verdictText) {
    if (/^PARTIAL/m.test(verdictText)) {
      saveResponseAsOutput(taskId, ctx, logContent, false);
      gitAdd();
      if (gitHasStagedChanges()) {
        gitCommit(`runnel: ${taskId}`);
        log(`Partial work committed: runnel: ${taskId}`);
      }
      die(
        "TASK_VERDICT_PARTIAL",
        `Task "${taskId}" produced VERDICT PARTIAL
${verdictText}`
      );
    }
    if (/^FAIL/m.test(verdictText)) {
      die(
        "TASK_VERDICT_FAIL",
        `Task "${taskId}" produced VERDICT FAIL
${verdictText}`
      );
    }
  }
  saveResponseAsOutput(taskId, ctx, logContent, true);
  gitAdd();
  if (!gitHasStagedChanges()) {
    die(
      "TASK_NO_CHANGES",
      `Task produced no changes: ${taskId}. Tasks must produce at least one committable change \u2014 a no-op run usually indicates the agent stopped early (confirmation wait, misunderstood prompt, or already-satisfied state).`
    );
  }
  gitCommit(`runnel: ${taskId}`);
  log(`Committed: runnel: ${taskId}`);
  if (task.verify) {
    runVerifyFixLoop(task, ctx, metrics);
  }
  return metrics;
}
function buildOutputSection(taskId, ctx) {
  if (!ctx.outputsDir) return "";
  if (RESPONSE_AS_OUTPUT_FLOWS.includes(ctx.flow)) {
    const outputFile = join8(ctx.outputsDir, `${taskId}.md`);
    return `

${buildOutputInstruction(outputFile)}`;
  }
  return `

## Output directory

Write any output documents (design docs, specs, etc.) to: ${ctx.outputsDir}`;
}
function buildTaskPrompt(task, ctx, completedTaskIds) {
  const promptFile = join8(ctx.runDir, task.prompt);
  const taskPrompt = readFileSync6(promptFile, "utf-8");
  const verifyInstruction = task.verify ? `

## Verify command

Before finishing, ensure the following command passes:
\`\`\`
${task.verify}
\`\`\`` : "";
  const outputDirSection = buildOutputSection(task.id, ctx);
  const basePrompt = `${taskPrompt}${verifyInstruction}${outputDirSection}${SUMMARY_INSTRUCTION}`;
  const accumulatedContext = ctx.contextDir ? loadAccumulatedContext(ctx.contextDir, completedTaskIds) : "";
  return buildPromptWithContext(basePrompt, accumulatedContext);
}
function runVerifyFixLoop(task, ctx, metrics) {
  const taskPrompt = readFileSync6(join8(ctx.runDir, task.prompt), "utf-8");
  const taskId = task.id;
  const verifyCmd = task.verify;
  let lastVerifyOutput = "";
  if (!verifyCmd) return;
  for (let retry = 1; retry <= VERIFY_MAX_RETRIES; retry++) {
    const { success, output } = runShellCommand(verifyCmd);
    if (success) {
      log(`Verify passed: ${taskId}`);
      return;
    }
    log(`Verify failed (retry: ${retry}): ${taskId}`);
    log(output);
    if (output === lastVerifyOutput) {
      die(
        "VERIFY_FIX_FAILED",
        `Verify fix ineffective (same error repeated): ${taskId}`
      );
    }
    lastVerifyOutput = output;
    if (retry >= VERIFY_MAX_RETRIES) {
      die(
        "VERIFY_FIX_FAILED",
        `Verify max retries exceeded: ${taskId} (maxRetries: ${VERIFY_MAX_RETRIES})`
      );
    }
    const fixPrompt = `The following verify command failed after completing a task.
Fix the errors, but only if the fix is within the task's scope.

## Original task
${taskPrompt}

## Failed command
${task.verify}

## Error output
\`\`\`
${output}
\`\`\``;
    const fixLogFile = join8(ctx.logsDir, `${taskId}-verify-fix-${retry}.log`);
    const fixResult = runClaudeForTask({
      agent: task.agent,
      model: ctx.model,
      maxTurns: task.maxTurns,
      tools: task.agent != null ? getAgentTools(task.agent) : void 0,
      prompt: fixPrompt,
      logFile: fixLogFile
    });
    accumulate(metrics, fixResult);
    metrics.verifyFixCount += 1;
    gitAdd();
    if (!gitHasStagedChanges()) {
      die(
        "VERIFY_FIX_FAILED",
        `Verify fix produced no changes: ${taskId}-verify-fix-${retry}. The fix agent was invoked but made no edits while verify is still failing.`
      );
    }
    gitCommit(`runnel: ${taskId}-verify-fix-${retry}`);
    log(`Verify fix committed: runnel: ${taskId}-verify-fix-${retry}`);
  }
}

// src/index.ts
function executeTasks(manifest, ctx) {
  const completedTaskIds = [];
  for (const task of manifest.tasks) {
    if (isStopRequested(ctx.statusFile)) {
      throw new RunnelStop("Stopped by request");
    }
    if (getTaskStatus(ctx.statusFile, task.id) === "done") {
      log(`Skipping (already done): ${task.id}`);
      completedTaskIds.push(task.id);
      continue;
    }
    log(`Task started: ${task.id}`);
    setTaskStatus(ctx.statusFile, task.id, "running");
    try {
      const metrics = runTask(task.id, task, ctx, completedTaskIds);
      setTaskMetrics(ctx.statusFile, task.id, metrics);
      setTaskStatus(ctx.statusFile, task.id, "done");
      log(`Task completed: ${task.id}`);
      completedTaskIds.push(task.id);
      if (task.notify) {
        notify(ctx.notify, `[runnel] Task completed: ${task.id}`);
      }
    } catch (err) {
      setTaskStatus(ctx.statusFile, task.id, "error");
      throw err;
    }
  }
  return completedTaskIds;
}
async function executeReview(manifest, ctx, completedTaskIds) {
  if (!manifest.review) return;
  const status = readStatus(ctx.statusFile);
  const reviewStatus = status.review_status;
  if (reviewStatus === "done") {
    log("Review skipped (already done)");
    return;
  }
  if (isStopRequested(ctx.statusFile)) {
    throw new RunnelStop("Stopped by request (before review)");
  }
  if (reviewStatus === "pending" || reviewStatus === void 0) {
    log("Review phase started");
  } else {
    log(`Review phase resumed (status: ${reviewStatus})`);
  }
  const lastTaskId = completedTaskIds[completedTaskIds.length - 1];
  const lastTask = manifest.tasks.find((t) => t.id === lastTaskId);
  const lastTaskPrompt = lastTask ? readFileSync7(join9(ctx.runDir, lastTask.prompt), "utf-8") : "";
  const reviewMetrics = await runReview(
    manifest.review,
    ctx,
    completedTaskIds,
    lastTaskPrompt
  );
  setReviewMetrics(ctx.statusFile, reviewMetrics);
  setReviewStatus(ctx.statusFile, "done");
  setReviewPhase(ctx.statusFile, void 0);
  log("Review completed");
}
async function main() {
  const runDirArg = process.argv[2];
  if (!runDirArg) {
    die("INIT_USAGE", "Usage: runnel <run-directory>");
  }
  const runDir = resolve(runDirArg);
  const manifest = loadManifest(runDir);
  const statusFile = join9(runDir, "status.json");
  const logsDir = join9(runDir, "logs");
  mkdirSync(logsDir, { recursive: true });
  const outputsDir = `${runDir}-outputs`;
  mkdirSync(outputsDir, { recursive: true });
  const contextDir = join9(runDir, "context");
  mkdirSync(contextDir, { recursive: true });
  const pidFile = join9(runDir, "runnel.pid");
  try {
    let startHash;
    if (!statusExists(statusFile)) {
      if (gitHasUncommittedChanges()) {
        die(
          "INIT_DIRTY_TREE",
          "Working tree is dirty. Commit or stash your changes before starting a run \u2014 runnel commits per-task and would otherwise bundle unrelated edits into task commits."
        );
      }
      startHash = gitRevParseHead();
      const status2 = initStatus(statusFile, manifest, startHash);
      log(`New run started: ${status2.run_id} (start_hash: ${startHash})`);
    } else {
      const status2 = readStatus(statusFile);
      startHash = status2.start_hash;
      log(`Re-run: ${status2.run_id} (start_hash: ${startHash})`);
    }
    const ctx = {
      runDir,
      logsDir,
      outputsDir,
      contextDir,
      statusFile,
      startHash,
      flow: manifest.flow,
      model: manifest.model,
      notify: manifest.notify
    };
    const completedTaskIds = executeTasks(manifest, ctx);
    await executeReview(manifest, ctx, completedTaskIds);
    const status = readStatus(statusFile);
    log("All tasks completed");
    notify(ctx.notify, `[runnel] All tasks completed: ${status.run_id}`);
  } catch (err) {
    if (err instanceof RunnelStop) {
      log(err.message);
      notify(manifest.notify, `[runnel] ${err.message}`);
      throw err;
    }
    if (err instanceof RunnelError) {
      log(`ERROR: ${err.message}`);
      notify(manifest.notify, `[runnel] ERROR: ${err.message}`);
      throw err;
    }
    notify(manifest.notify, "[runnel] Unexpected error");
    throw err;
  } finally {
    rmSync(pidFile, { force: true });
  }
}
main().catch((err) => {
  if (err instanceof RunnelStop) process.exit(0);
  if (err instanceof RunnelError) process.exit(1);
  throw err;
});
//# sourceMappingURL=runnel.js.map