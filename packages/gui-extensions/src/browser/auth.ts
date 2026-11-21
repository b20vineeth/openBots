export type BrowserAuth = { readonly persistent: boolean; readonly profile: string }

export function browserPartition(auth: BrowserAuth) {
  const name = `openbots-browser-${auth.profile}`

  return auth.persistent ? `persist:${name}` : name
}
