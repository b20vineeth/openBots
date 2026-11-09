import { createContext, useContext, type Accessor } from "solid-js"

const context = createContext<Accessor<boolean>>()

/**
 * Whether this conversation is waiting on a permission. A working turn hides its streaming content
 * from assistive technology, but the approval card inside that turn must stay reachable.
 */
export function useApprovalPending() {
  return useContext(context) ?? (() => false)
}

export const ApprovalPendingProvider = context.Provider