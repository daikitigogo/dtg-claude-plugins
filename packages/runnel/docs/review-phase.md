# Review Phase

The review phase runs after all tasks complete (if `manifest.review` is defined):

1. **Reviewers** — multiple reviewer agents run in parallel, each producing a review log
2. **Merge** — `runnel:review-merger` deduplicates findings across reviewers, assigns severities, and builds a file-by-file **action plan** for findings matching `reject.on` severities. The merger reads the original task prompt, accumulated context, and the actual source files to decide Edit vs Write strategy per file. The output begins with a counts block: `<!-- COUNTS {"critical":N,"high":N,"medium":N,"low":N} COUNTS -->`. Runnel derives the verdict deterministically from this block — all zeros means PASS, any non-zero severity is reported as FAIL
3. **Verdict handling**:
   - All counts zero → review complete (PASS)
   - Non-zero counts with no `reject.on` config → accept (record only, proceed)
   - Non-zero counts whose severities do not match `reject.on` → accept
   - Non-zero counts whose severities match `reject.on` → auto-fix and re-review
4. **Fix** — the fix agent acts as a **plan executor**: it receives the action plan extracted from the merge output and executes it without re-evaluating findings or re-exploring the codebase. Deviation from the plan is only allowed when the plan is factually wrong (e.g., file no longer exists)

## Review diff baseline

On the first pass, the diff is `start_hash..HEAD`. After a fix, the pre-fix HEAD becomes the new baseline, so subsequent reviews only diff the fix changes.
