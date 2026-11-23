# Browser security — WP-R05

Branch `fix/OB-browser-auth`, base `origin/main@e8211fdf`. Captured 2026-11-22. This is a code-level review plus the
executed suites; no penetration test was performed.

## 1. Web content hardening (read from source, unchanged by this pass)

| Setting | Value | Location |
| --- | --- | --- |
| `nodeIntegration` | `false` | `chromium.ts:179`, `chromium.ts:512`, `popup.ts:82` |
| `contextIsolation` | `true` | `chromium.ts:180`, `chromium.ts:513`, `popup.ts:81` |
| `sandbox` | `true` | `chromium.ts:181`, `chromium.ts:514`, `popup.ts:83` |
| `webSecurity` | `true` | `chromium.ts:182`, `chromium.ts:515` |

No passing scenario in this work package required relaxing any of them, and none was relaxed. There is no certificate
exception, no `--ignore-certificate-errors`, no stealth/fingerprint configuration and no CAPTCHA-bypass service in the
browser packages.

## 2. Authorization and isolation

| Control | Implementation | Evidence |
| --- | --- | --- |
| Project-scoped tab ownership | `plugin-browser/src/security.ts` (`InstanceMetadata.projectID`, `controlFor`, `blockedRequest`) | `plugin-browser` units **91 pass, 0 fail** |
| Operation authorization per action | `tools.ts` single `browser` tool registration; actions validated before dispatch | `tools.test.ts`, `security.test.ts` |
| Action serialization | `queue.ts` `createActionQueue(limit = 8)` — one action per tab at a time | `queue.test.ts` |
| Session partition isolation | `openbots-browser-${auth.profile}` (`auth.ts:4`) | `auth.test.ts` inside the 86 pane units |
| Popup permission | window-open handler asked before creation; denial creates nothing | popup E2E cases |

## 3. Prompt-injection posture

Browser content is external data: the agent reads it through the `browser` tool result, and no browser code path turns
page text into a tool call or a permission grant. Sensitive operations still pass through the existing permission service
(`permission.ts`) and the browser tool's own action validation. **No dedicated prompt-injection scenario was executed**
(BR-23/T23 in the matrix); the claim above is a code-level property, not a tested one.

## 4. Credential handling

Plugin browser credentials are resolved through the existing OB-ENV service; the browser never stores provider passwords
or tokens itself, and cookies stay in the Electron partition. No new credential store was added. **No assertion was
executed** that a challenge page's DOM never contains a granted secret.

## 5. Downloads and uploads

`plugin-browser/src/files.ts` (`read`, `save`, `captureName`) routes transfers through the existing filesystem policy.
Unit coverage exists (`files` cases inside the 91); an end-to-end download and upload scenario was **not executed**
(T20/T21).

## 6. Open security items

- BR-12 project isolation is verified at unit level only, not with two projects through the packaged app.
- Prompt-injection resistance is unreviewed by an adversarial test.
- No TLS-certificate-negative test was run.
- `webviewTag`, remote content and preload exposure were reviewed but not dynamically probed.
