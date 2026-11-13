export type WorkingPhase = "thinking" | "tools" | "responding"

/**
 * What a busy reply is doing, from state the timeline already projects. The label follows this, so a
 * finished step never keeps claiming to think, and a running tool is named as one.
 *
 * `drafting` is the moment before the first token lands: the assistant already carries text that the
 * model has not streamed yet, so the reply is not waiting on the model and shows no status at all.
 */
export function resolveWorkingPhase(input: {
  readonly busy: boolean
  readonly blocked: boolean
  readonly active: boolean
  readonly retried: boolean
  readonly failed: boolean
  readonly drafting: boolean
  readonly running: boolean
  readonly responding: boolean
}): WorkingPhase | undefined {
  if (!input.busy || input.blocked || !input.active) return

  if (input.retried || input.failed || input.drafting) return

  if (input.running) return "tools"

  if (input.responding) return "responding"

  return "thinking"
}
