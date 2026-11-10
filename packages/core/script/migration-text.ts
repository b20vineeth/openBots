/**
 * Text normalization shared by migration generation and its `--check` mode.
 *
 * Git can check these files out with CRLF on Windows. A rendered registry is always LF, so a
 * comparison of raw text reports a stale registry that is byte-identical apart from line endings.
 * Normalizing both sides keeps the check meaningful: it still compares every statement, order,
 * identifier, and index, but never a checkout artifact.
 */
export function normalizeNewlines(text: string) {
  return text.replaceAll("\r\n", "\n").replaceAll("\r", "\n")
}

export function renderStatements(sql: string) {
  return normalizeNewlines(sql)
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0)
    .map(renderRun)
    .join("\n")
}

function renderRun(statement: string) {
  const lines = statement.replaceAll("\t", "  ").split("\n")
  if (lines.length === 1) return `      yield* tx.run(\`${escapeTemplate(lines[0])}\`)`
  return `      yield* tx.run(\`\n${lines.map((line) => `        ${escapeTemplate(line)}`).join("\n")}\n      \`)`
}

function escapeTemplate(line: string) {
  return line.replaceAll("\\", "\\\\").replaceAll("`", "\\`").replaceAll("${", "\\${")
}
