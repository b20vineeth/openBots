/**
 * The bounded passage attached knowledge contributes to a prompt.
 *
 * A document can be far larger than a chat request should carry, so the composer keeps the retrieved
 * passage and its citation instead of the whole text.
 */
export const MAX_KNOWLEDGE_SNIPPET = 1200

export function knowledgeSnippet(text: string) {
  const value = text.trim()

  return value.length > MAX_KNOWLEDGE_SNIPPET ? `${value.slice(0, MAX_KNOWLEDGE_SNIPPET)}…` : value
}
