export * as RequirementState from "./requirement-state.js"

import type { Document, GateDecision, Spec } from "@openbots/schema/requirement"
import type { SessionID } from "@openbots/schema/session-id"
import { Effect } from "effect"
import { Requirement } from "./requirement.js"
import { RequirementGate } from "./requirement-gate.js"

/**
 * The requirement state a Session's gate is read from.
 *
 * The store is deliberately small: the document is the durable record, and every read derives the
 * gate from it. A write replaces the whole document atomically, so a crash mid-write leaves either
 * the previous requirements or the new ones, never a half-written specification.
 */
export type Store = {
  readonly document: () => Document
  /** The newest specification for one conversation, whatever its state. */
  readonly forSession: (sessionID: SessionID) => Spec | undefined
  /** The gate for one conversation, or undefined when nothing was analysed. */
  readonly decision: (sessionID: SessionID) => GateDecision | undefined
  readonly save: (document: Document) => Effect.Effect<void>
}

let active: Store | undefined

/**
 * Publishes the store the process is using, so a plugin that did not create it — planning, for
 * example — can read the same gate. Process-global on purpose: one location owns one requirement
 * document, and clustering is not implemented yet.
 *
 * Every Location boots the requirement plugin against the same home, so the first activation owns
 * the store and later ones reuse it. Replacing it would publish whatever snapshot a concurrent boot
 * read before an analysis was written, hiding a specification the earlier activation already holds.
 */
export function publish(store: Store) {
  active ??= store
  return active
}

/** The published store, if a requirement plugin is active in this process. */
export function current() {
  return active
}

export function create(input: {
  readonly document?: Document
  readonly write?: (document: Document) => Promise<void>
} = {}): Store {
  let document = input.document ?? { version: 1, specs: [] }

  return {
    document: () => document,
    forSession: (sessionID) =>
      document.specs
        .filter((spec) => spec.sessionID === sessionID)
        // A conversation may hold several requests; the newest one decides what may run now.
        .toSorted((left, right) => Requirement.current(left).time - Requirement.current(right).time)
        .at(-1),
    decision: (sessionID) => {
      const spec = document.specs
        .filter((item) => item.sessionID === sessionID)
        .toSorted((left, right) => Requirement.current(left).time - Requirement.current(right).time)
        .at(-1)
      return spec === undefined ? undefined : RequirementGate.gate(spec)
    },
    save: (next) =>
      Effect.gen(function* () {
        document = next
        if (input.write !== undefined) yield* Effect.promise(() => input.write!(next))
      }),
  }
}

export const empty: Document = { version: 1, specs: [] }
