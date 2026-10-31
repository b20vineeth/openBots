/** The parts of a pane attachment that an embed lookup reads. */
type Owner = {
  readonly window: number
  readonly sessionID: string
  readonly focusedTabID: string | null
  readonly tabs: ReadonlyMap<string, unknown>
  readonly pages: ReadonlyMap<string, { readonly embed: string }>
}

/**
 * The host embed of a tab the session's pane owns, or null before its page exists.
 *
 * The session's own tab inventory authorizes the lookup: another chat's tab, another window's pane,
 * and an unknown tab all fail rather than naming a view this caller may not present. A call naming no
 * tab means the one the pane has focused, which is where `browser.tabs.open` puts the page it opens.
 */
export function resolveEmbed(
  owners: Iterable<Owner>,
  window: number,
  session: string,
  tabID?: string,
): string | null {
  const owner = Array.from(owners).find((owner) => owner.window === window && owner.sessionID === session)
  const target = tabID ?? owner?.focusedTabID

  if (!owner || !target || !owner.tabs.has(target)) throw new Error("browser.pane.unavailable")

  return owner.pages.get(target)?.embed ?? null
}
