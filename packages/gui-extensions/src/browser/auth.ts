export type BrowserAuth = { readonly persistent: boolean; readonly profile: string }

export function browserPartition(auth: BrowserAuth) {
  const name = `opencode-browser-${auth.profile}`

  return auth.persistent ? `persist:${name}` : name
}

