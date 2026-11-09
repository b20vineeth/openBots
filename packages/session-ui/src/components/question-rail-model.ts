export type QuestionItem = { id: string; text: string }

/** Collapses whitespace and drops the light Markdown that would read as noise in a tooltip. */
export function questionText(text: string) {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^[-*+]\s+/gm, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_~]/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

/** The question's first line, which names the turn in the navigation rail. */
export function questionTitle(text: string, limit = 72) {
  const line = text
    .split("\n")
    .map((value) => questionText(value))
    .find((value) => value.length > 0)

  if (!line) return ""
  return line.length > limit ? `${line.slice(0, limit - 1).trimEnd()}…` : line
}

/** The first two lines of the question, flattened for the tooltip preview. */
export function questionPreview(text: string, limit = 180) {
  const flat = questionText(text)

  return flat.length > limit ? `${flat.slice(0, limit - 1).trimEnd()}…` : flat
}

/**
 * Picks the question whose turn currently owns the viewport.
 *
 * Virtualization unmounts rows, so `mounted` only carries the user turns that exist in the DOM. The
 * active turn is the last mounted question whose row top is above the reading threshold; when the
 * conversation is scrolled above the first question, that first one stays active.
 */
export function activeQuestionIndex(
  questions: readonly QuestionItem[],
  mounted: readonly { id: string; top: number }[],
  threshold: number,
) {
  if (questions.length === 0) return -1
  const positions = new Map(mounted.map((entry) => [entry.id, entry.top]))
  const known = questions.flatMap((question, index) => {
    const top = positions.get(question.id)
    return top === undefined ? [] : [{ index, top }]
  })

  if (known.length === 0) return -1
  const above = known.filter((entry) => entry.top <= threshold).at(-1)
  return above?.index ?? known[0]!.index
}
