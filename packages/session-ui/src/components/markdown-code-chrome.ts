/**
 * The chrome a code block adds around its highlighted tokens: a line-number gutter and a collapse
 * control for long blocks.
 *
 * Nothing here touches tokenisation. The block's text stays exactly what the highlighter produced, so
 * copy, search and streaming updates keep reading the same `code` element; this module only decides
 * how many lines that text has and whether a reader should see all of them at once.
 */

/** A block longer than this offers to collapse once it has finished streaming. */
export const collapsibleCodeLines = 20

/**
 * The number of rendered lines. A trailing newline ends the last line rather than starting an empty
 * one, which is what a reader counts and what a gutter must number.
 */
export function codeLineCount(text: string): number {
  if (text.length === 0) return 0

  return (text.endsWith("\n") ? text.slice(0, -1) : text).split("\n").length
}

/** The gutter text for a block, empty for blocks too short to need numbering. */
export function codeGutterText(lines: number): string {
  if (lines < 2) return ""

  return Array.from({ length: lines }, (_, index) => index + 1).join("\n")
}

/** Whether a block of this length is worth collapsing. */
export function codeCollapsible(lines: number): boolean {
  return lines > collapsibleCodeLines
}

/** The control's label, which states how much is hidden while collapsed. */
export function codeToggleLabel(lines: number, collapsed: boolean): string {
  return collapsed ? `Show all ${lines} lines` : "Show less"
}
