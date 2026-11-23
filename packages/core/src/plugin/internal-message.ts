export * as InternalMessage from "./internal-message.js"

/**
 * Whether a user-role message was written by the runtime rather than by the user.
 *
 * The transcript carries runtime text in the user role because that is the role the model reads as
 * instruction. Everything the runtime writes is wrapped in its own element, so the tag decides the
 * origin: reminders, plans and their settled results, requirement gate notes, and subagent notices.
 * A message the user typed is never wrapped, so it stays a request.
 *
 * Requirement analysis and task decomposition both ask "what did the user just ask for". Answering
 * that with a completion notice spends provider calls classifying the runtime's own bookkeeping, and
 * can add a plan for work nobody requested, so both read this predicate instead of their own list.
 */
export function internal(text: string) {
  return PREFIXES.some((prefix) => text.startsWith(prefix))
}

const PREFIXES = [
  "<system-reminder>",
  "<task-plan",
  "<requirement-gate",
  "<subagent ",
  "You are a subagent spawned by another session.",
] as const
