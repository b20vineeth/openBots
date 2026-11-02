# WP-20-SSO-01 — Enterprise network routing compatibility

**Platform exercised:** Windows 11 x64. **Not exercised:** macOS and a managed enterprise proxy/PAC/VPN lab.

## Root cause

Every embedded-browser partition was configured as `fixed_servers` with the desktop-only `BrowserProxy`. HTTPS used
HTTP CONNECT to that localhost listener. The listener opened a browser RPC tunnel, and `BrowserTunnel` completed it
with `node:net.createConnection` on the connected OpenBots server. DNS therefore belonged to the server-side socket,
and the Electron/Chromium system proxy resolver never selected the host proxy, PAC/WPAD result, or integrated proxy
authentication route. A corporate VPN could still affect the direct server socket, but a required explicit upstream
proxy could not.

This establishes a routing difference; it does not claim that every Akamai 403 is caused by a proxy. Akamai response
policy remains external and unchanged.

## Resolution

- A local sidecar now gives its private Chromium partition `mode: "system"`. Direct connections, fixed OS proxies,
  PAC/WPAD, proxy fallback/authentication, host DNS, and VPN routing remain owned by Chromium and the operating system.
- A remote server retains the authenticated localhost proxy and RPC tunnel. Its DNS and localhost must continue to
  mean the remote server, not the desktop.
- Chromium's implicit loopback bypass is preserved for local-sidecar system routing. The remote route continues to
  subtract that bypass with `<-loopback>` so local development servers on the remote server remain reachable.
- WebRTC remains `disable_non_proxied_udp`; the existing permission denial, sandbox, context isolation, web security,
  navigation policy, TLS verification, and certificate validation are unchanged.
- Navigation errors report only Chromium error codes and the route class. They do not include destination URLs,
  cookies, authorization headers, proxy credentials, or tokens.

## Regression matrix

| Scenario | Local sidecar | Remote server |
|---|---|---|
| Direct network | Chromium system route | Authenticated server tunnel |
| Fixed system proxy | Chromium system route | Server tunnel; remote host policy owns upstream routing |
| PAC / WPAD | Chromium system route | Server tunnel |
| VPN | Host route selected by Chromium | Server host route |
| localhost | Desktop/local sidecar via implicit bypass | Remote server via `<-loopback>` tunnel |

`network-route.test.ts` asserts every row's configuration and fail-closed behavior when a remote proxy is absent.
`errors.test.ts` asserts sanitized CONNECT/PAC diagnostics and verifies that a sensitive navigation URL is not copied
into an error.

## Remaining platform validation

- Run a managed Windows lab comparison using the same non-sensitive origin in Edge and OpenBots, recording only
  route class (`DIRECT`, proxy, or PAC-selected), Chromium error code, and HTTP status—not proxy hostnames or URLs.
- Repeat on macOS with System Settings proxy, PAC, and a corporate VPN. Chromium documents the same system mode, but
  no macOS environment was available for this work package.
- Remote servers do not inherit the desktop's enterprise proxy by design. If a remote deployment needs an upstream
  proxy, that server needs its own managed routing; forwarding desktop integrated-auth credentials over RPC is out of
  scope and would weaken the trust boundary.
