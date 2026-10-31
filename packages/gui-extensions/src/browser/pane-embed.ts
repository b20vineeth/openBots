/** The parts of a pane attachment that an embed lookup reads. */
type Owner = {
  readonly window: number
  readonly sessionID: string
  readonly focusedTabID: string | null
  readonly tabs: ReadonlyMap<string, unknown>
  readonly pages: ReadonlyMap<string, { readonly embed: string }>
}

/** Whose page it is, and the host embed that presents it: null until the pane creates the page. */
export type Page = { readonly tabID: string; readonly embed: string | null }

/**
 * The tab a session's pane owns, with the host embed that presents it, or null when its page does not
 * exist yet.
 *
 * The session's own tab inventory authorizes the lookup: another chat's tab, another window's pane,
 * and an unknown tab all fail rather than naming a view this caller may not present. A call naming no
 * tab means the one the pane has focused, which is where `browser.tabs.open` puts the page it opens.
 * The tab comes back with the embed so a chat card can lease presentation per tab instead of per chat.
 */
export function resolveEmbed(
  owners: Iterable<Owner>,
  window: number,
  session: string,
  tabID?: string,
): Page {
  const owner = Array.from(owners).find((owner) => owner.window === window && owner.sessionID === session)
  const target = tabID ?? owner?.focusedTabID

  if (!owner || !target || !owner.tabs.has(target)) throw new Error("browser.pane.unavailable")

  return { tabID: target, embed: owner.pages.get(target)?.embed ?? null }
}
