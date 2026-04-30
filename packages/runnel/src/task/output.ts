import outputInstructionTemplate from '../../prompts/output-instruction.md';

const MARKER_START = '<!-- OUTPUT';
const MARKER_END = 'OUTPUT -->';

/**
 * Extract the deliverable from an OUTPUT marker block in the agent's response.
 *
 * Uses the *last* opening marker (and the first closing marker after it) so
 * that template-style examples earlier in the response do not capture the
 * actual deliverable.
 *
 * Returns `null` when the markers are missing, mismatched, or the block body
 * is empty after trimming.
 */
export function extractOutput(text: string): string | null {
  const startIdx = text.lastIndexOf(MARKER_START);
  if (startIdx === -1) return null;

  const endIdx = text.indexOf(MARKER_END, startIdx + MARKER_START.length);
  if (endIdx === -1) return null;

  const content = text.slice(startIdx + MARKER_START.length, endIdx).trim();
  if (!content) return null;
  return content;
}

/** Build the per-task output instruction by substituting the output file path. */
export function buildOutputInstruction(outputFile: string): string {
  return OUTPUT_INSTRUCTION_TEMPLATE.replaceAll('{{outputFile}}', outputFile);
}

/** Raw template with `{{outputFile}}` placeholder. Exported for tests. */
export const OUTPUT_INSTRUCTION_TEMPLATE = outputInstructionTemplate;
