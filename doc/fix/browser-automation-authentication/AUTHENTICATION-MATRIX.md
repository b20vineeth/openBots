# Authentication matrix — WP-R05

Branch `fix/OB-browser-auth`, base `origin/main@e8211fdf`. Captured 2026-11-22.

**Result: NOT VERIFIED against any real identity provider.** No test account, tenant or client registration was
available, and none was used. A simulated OAuth flow is not proof that a provider works, so nothing below is marked
passed.

| Provider / flow | Required verification | State |
| --- | --- | --- |
| Google | supported authentication or external-browser handoff | **BLOCKED** — no account |
| Microsoft Entra ID | SSO + MFA | **BLOCKED** — no tenant |
| Atlassian (Jira/Confluence) | OAuth or connector auth | **BLOCKED** — no account |
| Azure DevOps | supported flow | **BLOCKED** — no account |
| GitHub | OAuth | **BLOCKED** — no OAuth app |
| Okta | SSO + MFA | **BLOCKED** — no tenant |
| SAML application | redirect + session establishment | **BLOCKED** — no IdP |
| Kibana | configured authentication | **BLOCKED** — no deployment |
| AWS | supported auth or CLI integration | **BLOCKED** — no credentials |
| Figma | OAuth | **BLOCKED** — no account |

## What is verified instead

| Capability | Evidence |
| --- | --- |
| Challenge detection (login walls, MFA prompts, CAPTCHA markers) | `packages/util`: `bun test src/authentication-challenge.test.ts` → **40 pass, 0 fail** |
| Partition naming and per-profile isolation | `packages/gui-extensions`: `bun test src/browser` (includes `auth.test.ts`) → **86 pass, 0 fail**; partition is `openbots-browser-${profile}` (`auth.ts:4`) |
| Auth popups render and close as managed windows | popup E2E cases pass (`POPUP-LIFECYCLE.md`) |
| Plugin credentials come from OB-ENV, not the browser | `packages/plugin-browser/test` → **91 pass, 0 fail**, including `security.test.ts` ownership rules |

## External browser handoff

The Browser Settings switch (Built-in / External) exists and is honoured by the existing configuration path, but **no
scenario was executed** that drives an external-browser handoff: it needs a provider that refuses embedded browsers,
which needs a real tenant. BR-13 stays open.

## Gates that must run before authentication can be claimed

1. A controlled identity provider (local Keycloak or equivalent) covering OAuth, OIDC, MFA and SAML.
2. One real enterprise tenant per matrix row, authorized for testing.
3. PKCE/state validation exercised end-to-end, including an invalid-state refusal and an expired-code refusal.
4. A cancellation and a timeout scenario per flow.
