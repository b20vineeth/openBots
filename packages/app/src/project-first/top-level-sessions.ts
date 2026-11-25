/**
 * The session query a conversation-navigation surface asks for.
 *
 * A delegated agent runs in a child session (`Session.create({ parentID })`) that exists to hold one
 * agent's runtime, not to be a conversation a person navigates to. `session.list` only filters by
 * parent when the caller asks it to, so every surface that lists conversations states the intent
 * explicitly: `parentID: null` means top-level sessions only.
 *
 * Any `parentID` in the caller's object is dropped from the type and overwritten at runtime, so a new
 * call site cannot reopen the defect by passing one.
 */
export function topLevelSessionQuery<T extends object>(input: T): Omit<T, "parentID"> & { parentID: null } {
  return { ...input, parentID: null }
}
