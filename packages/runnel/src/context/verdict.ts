const MARKER_START = '<!-- VERDICT';
const MARKER_END = 'VERDICT -->';

/**
 * Extract the verdict block from task log content.
 * Uses last end marker to handle nested examples, similar to extractSummary.
 * Returns the trimmed content between markers, or null if not found / empty.
 */
export function extractVerdict(text: string): string | null {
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
