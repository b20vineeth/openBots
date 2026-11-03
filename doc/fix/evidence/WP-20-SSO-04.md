# WP-20-SSO-04 — Chat authentication status

**Platform exercised:** Windows 11 x64, static checks and unit tests only. **Not exercised:** any live identity
provider, a real Electron click-through of the panel, or macOS.

## Change

- The challenge rule moved from `packages/gui-extensions/src/browser/challenge.ts` to
  `packages/util/src/authentication-challenge.ts`, and the panel now imports it through a one-line re-export. The chat
  row and the side-panel banner therefore share one implementation instead of two copies that could disagree.
- The chat's browser row renders a compact `Authentication required` status (`data-slot="browser-auth-required"`)
  beside the existing Open Browser control whenever the operation's page is a sign-in, consent, or multi-factor
  surface. Nothing in the message opens the panel, and no viewport is rendered inline.
- Strings: `ui.tool.browser.signInRequired` in `packages/openbots/ui/src/i18n/en.ts`.

Unchanged and reused: partition isolation and the temporary-by-default/persistent-opt-in lifecycle from
[WP-20-SSO-02](./WP-20-SSO-02.md), the ownership handoff added in [WP-20-SSO-03](./WP-20-SSO-03.md), and the
system-browser fallback in the panel.

## Verification performed

| Check | Result |
|---|---|
| `bun test src/authentication-challenge.test.ts` (`packages/util`) | 21 pass, 0 fail |
| `bun typecheck` in `util`, `openbots/ui`, `session-ui`, `gui-extensions`, `app` | clean |
| `bun test --conditions=browser src/browser` (`packages/gui-extensions`) | 79 pass, 0 fail |
| `bunx oxlint` on the changed files | 0 errors |
| `bunx electron-vite build` (`packages/desktop`) | exit 0 |

## Not performed — recorded, not claimed

| Area | State |
|---|---|
| Real Windows Electron click-through: open panel, close/reopen, resize, confirm the live page paints | **Not performed.** Verification is static plus unit level only. |
| Microsoft Entra ID, Google, Okta OIDC/SAML, Ping, MFA, consent, redirects, login popups, logout | **Not performed.** No authorized tenant or lab was available. |
| Cookies and persistence across an application restart | **Unit-level only** (WP-20-SSO-02); not re-run here. |
| macOS | **Pending.** No host available. |
| Take Control reflecting backend ownership on mount | **Partly.** The panel states the owner returned by the last handoff it made; there is no read channel for the backend's current owner, so a page already owned by the user before the panel opened shows the default until the first handoff. |
| OpenBots as an OAuth client (authorization code + PKCE, state/nonce) | **Not implemented.** The fallback opens the address in the system browser. |
| Importing cookies/tokens from another browser; automating passwords, MFA, or consent | **Deliberately not implemented.** |
