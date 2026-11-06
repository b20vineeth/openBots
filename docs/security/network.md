# Network access boundary

Agent-controlled requests pass through `packages/core/src/network`:

1. `address.ts` classifies a destination address. Loopback, private, link-local, CGNAT,
   unique-local, multicast, unspecified, reserved, and cloud metadata ranges are distinguished, and
   IPv4-mapped IPv6 addresses are unwrapped before classification. Hostnames are lowercased and
   de-trailed; the URL parser canonicalizes alternative IPv4 forms (`2130706433`, `0x7f.1`) and IDNs.
2. `policy.ts` decides from the project settings (`none`, `public`, `restricted`, `private`). Metadata
   is denied in every mode, and an allowlist entry never makes a metadata address reachable. A
   `restricted` project still may not reach an allowlisted host at a private address.
3. `transport.ts` resolves the destination, classifies every resolved address, and refuses when any
   address is not permitted. The socket's `lookup` returns only the addresses that were validated,
   so the connection is bound to a checked address instead of resolving again. Resolution happens
   before the socket is created because Node skips a custom `lookup` for IP literals. Redirects are
   followed manually: each hop is parsed, validated, and resolved again, credentials are dropped on a
   cross-origin hop, an HTTPS hop may not downgrade, and the hop count is limited.
4. `service.ts` layers the OB-40B sandbox decision above the policy (`network.public` and
   `network.private`) and logs one sanitized audit event per decision: project, session, agent, host,
   port, decision, reason, and policy revision. Headers, cookies, query values, and bodies are never
   logged.

## Where it is enforced

- Code Mode `fetch` (`codemode/web.ts`) uses the bound transport with the default public policy.
- Webfetch refuses local and metadata destinations before permission or transport.

## Known gaps

- Webfetch still sends through Effect's `HttpClient`, which resolves DNS itself and follows redirects
  internally. It therefore has no connection-level binding and no per-hop redirect validation; a
  public URL that redirects to a private address is not refused there. Closing this requires moving
  webfetch onto the bound transport.
- Project settings are held in process memory and are not persisted; a restart returns a project to
  the default public policy. Weblog and REST/OpenAPI execution do not consult the policy yet.
- MCP HTTP/SSE transports, provider clients, and child processes open their own sockets. Application
  level validation cannot restrict them; shell, CLI, and plugin process-level confinement depends on
  OB-40D and OB-40F.
- Behind an enterprise proxy, the proxy resolves the destination, so end-to-end destination-IP
  validation is unavailable and must be enforced by the proxy.
