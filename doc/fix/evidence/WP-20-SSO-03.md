# WP-20-SSO-03 — Authentication challenge handoff in the right-side browser

**Platform exercised:** Windows 11 x64, static checks and unit tests only. **Not exercised:** any live identity
provider, macOS, or an enterprise conditional-access lab.

## What this builds on

[WP-20-SSO-02](./WP-20-SSO-02.md) already delivered the partition lifecycle this work reuses: one Electron partition
per chat browser, temporary by default, an explicit per-chat opt-in to a `persist:` partition, clearing on opt-out,
and no cookie API on the agent protocol. [WP-20-SSO-01](./WP-20-SSO-01.md) left Chromium's system proxy routing in
place. Neither needed changes here.

## Change

- `challenge.ts` recognises an authentication surface from the document's own URL and main-frame status: known
  provider hosts (`login.microsoftonline.com`, `accounts.google.com`, `*.okta.com`, `auth.pingone.com`, `*.auth0.com`,
  `adfs.*`, and similar), identity-provider host labels, sign-in/consent/multi-factor path segments, and HTTP
  `401`/`407`. It is a pure function with a table test; ordinary pages, guides about login, and `about:blank`,
  `file:`, and `data:` documents are explicitly not challenges.
- The panel shows a compact sign-in banner while the current page is a challenge, with **Open in system browser**
  (the existing external fallback, still disabled for addresses that only resolve on the server's machine) and the
  Take control / Return to AI action. The panel never opens itself.
- The first challenge on a page hands control to the user through the existing ownership channel, so agent tools stop
  while a sign-in or multi-factor step is on screen. It happens once per challenged URL; returning control to the AI
  is the user's explicit action, exactly as `Session Core` handoff rules already require.

Nothing here disables sandboxing, context isolation, web security, navigation policy, permission denial, or
`setWindowOpenHandler`; the popup path that identity providers use for their own windows is the existing adopted-tab
path with the same hardened `webPreferences` and partition.

## Not implemented or not verified

| Area | State |
|---|---|
| Live Entra ID, Google, Okta OIDC/SAML, Ping, MFA, consent flows | **Not run.** No authorized tenant or lab was available. No claim of universal SSO compatibility. |
| macOS | **Not run.** No host available. |
| Chat-side "authentication required" status | **Not implemented.** The status is shown in the panel banner only; the chat keeps its compact operation row. |
| OpenBots as OAuth client (authorization-code + PKCE, state/nonce validation) | **Not implemented.** The external fallback opens the address in the system browser; it does not complete a first-party OAuth flow. |
| Importing cookies or tokens from Chrome/Edge | **Deliberately not implemented.** |
| Automating password, MFA, or consent entry | **Deliberately not implemented.** |
| Kerberos/NTLM integrated authentication | Governed by Chromium and OS policy; unchanged by this work. |

## Verification performed

- `bun typecheck` in `packages/gui-extensions` (1,144 files): clean.
- `bun test --conditions=browser src/browser` in `packages/gui-extensions`: 100 pass, 0 fail, including the new
  challenge table.
- `bunx electron-vite build` in `packages/desktop`: exit 0.
