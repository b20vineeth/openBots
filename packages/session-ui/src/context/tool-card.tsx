import { createContext, useContext, type JSX } from "solid-js"

/** One tool call, as the host needs it to decide what to show under its card. */
export type ToolCardInput = {
  /** The model's call ID, which is also the ID of the assistant part that holds it. */
  callID: string
  /** The tool that ran, such as `shell`. */
  tool: string
  /** The call's structured arguments. */
  input: Record<string, unknown>
  /** The part's tool state, so a host can tell approval from the execution that follows it. */
  status?: string
  /** The failure the card shows, when the call failed. */
  error?: string
}

/** A host's own content under a tool card, or nothing when the card needs none. */
export type ToolCardSlot = (input: ToolCardInput) => JSX.Element | undefined

const context = createContext<ToolCardSlot>()

/**
 * A host renders conversation-level state under a tool card through this slot, such as an approval
 * that belongs to the call. Hosts without a provider render no extra content.
 */
export function useToolCardSlot() {
  return useContext(context)
}

export const ToolCardProvider = context.Provider
