export type BrowserNetworkRoute = "system" | "server"

/**
 * A local sidecar shares the desktop's OS network, so Chromium can safely inherit its proxy, PAC, DNS, and VPN
 * routing. A remote server keeps the authenticated tunnel because its localhost and DNS belong to that server.
 */
export function browserNetworkRoute(localServer: boolean): BrowserNetworkRoute {
  return localServer ? "system" : "server"
}

export function browserProxyConfig(route: BrowserNetworkRoute, proxy?: string) {
  if (route === "system") return { mode: "system" as const }

  if (!proxy) throw new Error("The remote browser route requires its authenticated server proxy")

  return { mode: "fixed_servers" as const, proxyRules: proxy, proxyBypassRules: "<-loopback>" }
}
