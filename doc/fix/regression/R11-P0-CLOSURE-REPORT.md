# WP-R11 P0 Closure Report — Project-Scoped Extension Permissions

- **Branch:** `feature/OB-project-permissions`
- **Base:** `origin/main` at `b11fac9d` (screenshot capture work from PR #168 is merged)
- **Implementation commit:** `79b56869`
- **Platform exercised:** Windows 11 (`win32`)
- **macOS:** BLOCKED — no macOS host available to this run

## 1. What was wrong

The extension capability journal recorded only application-level approvals. The privileged
accessors in the desktop main host (`storage`, `cli`, `serverEndpoints`, `embeds`, `restart`)
enforced that journal, but:

1. No privileged access received an explicit project identity. `policy.decide` accepted a
   `project` field that no caller supplied, so the audit could not attribute a decision.
2. A grant was keyed only by extension id. One approval therefore reached every project the
   extension could be run against.
3. Project-sensitive surfaces (`server.endpoints`, `window.embed`) were treated exactly like
   application surfaces (`storage.extension`, `process.cli`, `app.restart`).
4. Nothing bound a renderer window to a backend-confirmed project, so the host had no trusted
   project identity to authorize an invocation for.
5. The grant/revoke RPC and Settings UI had no scope, denial, or project selection.

## 2. Permission model

Capabilities are classified once, in `packages/desktop/src/main/extension/policy.ts`:

| Scope | Permissions |
| --- | --- |
| Application | `storage.extension`, `process.cli`, `app.restart`, `ai.model`, `http.request`, `workflow.execute` |
| Project | `server.endpoints`, `window.embed`, `filesystem.read`, `filesystem.write`, `filesystem.delete`, `context.read`, `project.read`, `shell.execute`, `browser.automation`, `screenshot.capture`, `credential.reference`, `document.read`, `document.write`, `spreadsheet.read`, `spreadsheet.write` |

A permission outside both sets is **unknown**, not application-level. An extension that declares
one is refused activation, and the host refuses to approve it. A capability whose reach nobody
decided never becomes reachable.

A grant is identified by:

- extension installation identity (`manifest.version`),
- capability name,
- scope (`application` or `project`),
- trusted project id for project scope,
- status (`granted` or `denied`),
- approval timestamp.

An application approval never authorizes a project-scoped access. A project approval never
authorizes an application-scoped access, another project, or another installation.

## 3. Persisted format

Stored in the existing desktop state store (`StateStore`) under namespace
`extensions.capabilities`, key `journal`. No new database or permission store was introduced.

```json
{
  "version": 2,
  "grants": {
    "acme.notes": {
      "permissions": ["storage.extension", "app.restart"],
      "status": "granted",
      "approved": 1763900000000,
      "installation": "1.2.0"
    }
  },
  "projects": {
    "acme.notes": {
      "<trusted-project-id>": {
        "permissions": ["filesystem.read", "screenshot.capture"],
        "status": "granted",
        "approved": 1763900000000,
        "installation": "1.2.0"
      }
    }
  },
  "audit": [
    {
      "extension": "acme.notes",
      "permission": "filesystem.read",
      "action": "allowed",
      "at": 1763900000100,
      "scope": "project",
      "project": "<trusted-project-id>",
      "invocation": "<uuid>"
    }
  ]
}
```

- A version 1 journal (`{ grants, audit }`) still decodes, so upgrading the app does not wipe an
  existing application approval.
- A damaged or malformed journal decodes to no grants. Damage can only deny.
- The audit keeps the newest 512 entries. It records extension, permission, action, timestamp,
  scope, trusted project id, invocation id and a non-secret denial reason.
- `Capabilities.reconcile` drops project approvals recorded for another installation. It runs on
  enable and install; the policy also refuses a project entry whose recorded installation differs
  from the running one.
- `Capabilities.forget` removes every approval on uninstall. `Capabilities.forgetProject` removes
  one project's approvals from every extension and is available to the project-removal path.

## 4. Execution context

`packages/desktop/src/main/extension/execution-context.ts` defines an immutable context:

| Field | Trusted source |
| --- | --- |
| `extension.id`, `extension.version`, `extension.installation` | Installed manifest |
| `project.id`, `project.root` | Backend `GET /api/project`, plus `GET /api/session/:id` when a session is named |
| `sessionID` | The same backend session reply, verified to belong to the project |
| `invocationID` | `crypto.randomUUID()` at the invocation boundary |
| `declared` | Manifest permissions |
| `granted` | Capability journal for the invocation's scope |
| `origin` | `project` only when a confirmed project is present |
| `signal` | The RPC caller's abort signal |
| `issuedAt`, `expiresAt` | Host clock; 60-second invocation lifetime |
| `verify(permission)` | Closure over the live journal, so a revocation refuses the next access |

No extension-supplied project id is accepted. The renderer asks the host to bind its window to a
project; the host resolves that id through the server's own project list using the desktop's
existing credential, then stores the confirmed id and root. Bindings are re-confirmed every 30
seconds and cleared when the window closes or the project can no longer be confirmed.

Context propagation uses `AsyncLocalStorage`, not a global current-project variable. Concurrent
invocations have independent stores, and an access outside an invocation sees no project at all.
`Object.freeze` protects the context and its project.

## 5. Authorization enforcement points

1. **Invocation admission** — `host.call` builds the context, validates cancellation and expiry,
   and for a project-authorized invocation refuses unless every project capability the manifest
   declares is currently granted for that exact project.
2. **Privileged accessors** — `host.allow` answers from `policy.decide` with the invocation's
   context, the running installation, enabled/installed state and the confirmed project.
   Application-scoped access needs an application grant; project-scoped access needs a project
   grant and a project-authorized invocation.
3. **Activation** — an installed extension activates only when its declared permissions are all
   classifiable and its application-scoped permissions are approved. Project permissions are not
   required at activation; they are required per project invocation.
4. **Grant/revoke RPC** — the host verifies the extension is installed, refuses undeclared or
   unknown permissions, and resolves the project through the backend before writing. The stored
   project id is the backend's id, not the request's.
5. **Lifecycle** — disable is refused by `enabled: false`; uninstall forgets approvals; a newer
   installation resets project approvals; a removed project stops resolving and is denied.

## 6. UI

`packages/app/src/runtime/extension/settings-page-dev.tsx` now shows, for each installed
extension:

- name and version;
- declared capabilities with their scope label;
- application approval, explicit denial or pending state;
- project approval, explicit denial or pending state for the selected project;
- the project this window is authorized for;
- the backend-confirmed project list, used as the only choices for scoping;
- approve, deny and revoke controls for the application; approve, deny and revoke for the selected
  project;
- existing enable/reload controls.

The page remains in the existing Settings → Extensions tab. No second permission screen was added.

## 7. Tests

All commands were run from the package directory named in the table, on Windows 11.

| Command | Result |
| --- | --- |
| `bun test src/main/extension/capabilities.test.ts src/main/extension/policy.test.ts src/main/extension/execution-context.test.ts src/main/extension/projects.test.ts --timeout 30000` (`packages/desktop`) | **41 pass, 0 fail**, exit 0 |
| `bun test src/main/extension --timeout 30000` (`packages/desktop`) | **103 pass, 0 fail**, exit 0 |
| `bun test src/runtime/extension/ipc.test.ts --timeout 30000` (`packages/app`) | **4 pass, 0 fail**, exit 0 |
| `bun typecheck` (`packages/desktop`) | 0 errors, exit 0 |
| `bun typecheck` (`packages/gui-extensions`) | 0 errors, exit 0 |
| `bun typecheck` (`packages/app`) | 0 errors, exit 0 |
| `bun run lint` (repository root) | 0 errors, exit 0 |
| `bun run check` (repository root) | 34/34 tasks successful, exit 0 |
| `bun run build` (`packages/desktop`) | built successfully, exit 0 |

Covered security cases:

1. valid project grant — `capabilities.test.ts`, `policy.test.ts`
2. missing project grant — `policy.test.ts`
3. cross-project denial — `capabilities.test.ts`, `execution-context.test.ts`
4. forged project id — `projects.test.ts` (unknown and traversal ids never resolve)
5. undeclared capability — `policy.test.ts`, `execution-context.test.ts`
6. revoked capability — `capabilities.test.ts`, `policy.test.ts`, `execution-context.test.ts`
7. disabled extension — `policy.test.ts`
8. uninstalled extension — `policy.test.ts`, `capabilities.test.ts`
9. removed project — `policy.test.ts`, `projects.test.ts`
10. extension update introducing capabilities — `capabilities.test.ts` (new permission stays pending; project approval resets on a new installation)
11. concurrent project sessions — `execution-context.test.ts` (AsyncLocalStorage isolation)
12. application restart — `capabilities.test.ts` round-trip with the persisted journal
13. credential access denial — `credential.reference` is project-scoped and refused without a project grant
14. browser automation authorization — `browser.automation` project grant/denial
15. screenshot capture authorization — `screenshot.capture` project grant and installation reset
16. filesystem access outside the project — policy refuses any project other than the confirmed grant
17. shell execution without approval — `shell.execute` project grant/denial
18. stale invocation context — `execution-context.test.ts` expiry
19. cancellation — `execution-context.test.ts` aborted signal
20. audit persistence — `capabilities.test.ts` serialize/load and bounded audit

## 8. Electron E2E

**Status: BLOCKED / NOT TESTED for the permission workflow.**

A production Electron build was produced (`bun run build`), and the repository's real
Electron/Playwright settings suite was launched twice against the built app. Both runs stopped at
renderer startup: the app elected a background service reporting
`0.0.0-phase-1-verification-202611131931` while the desktop staged its own CLI as
`0.0.0-main-202611151406`, and the startup handshake timed out. The failure occurs before the app
interface mounts, so no extension code ran. The startup-failure screenshot is preserved at
`doc/fix/regression/evidence/electron-startup-blocked.png`; details and the log excerpt are in
`R11-FINAL-ACCEPTANCE.md`.

The permission workflow in section 10 of the task was not driven through Electron because the
GUI-extension permission page is registered only in development builds
(`packages/app/src/settings/shell.tsx`: `import.meta.env.DEV`), while the packaged E2E harness
loads the production build. There is also no installed-extension fixture that loads a renderer
bundle: `packages/desktop/src/main/extension/manager.ts` states that installed archives currently
run their main entry only. Driving steps 1–18 through the UI therefore needs a development-mode
Electron harness plus an installed test archive that exercises a project-scoped main invocation,
which does not exist in this repository. This is recorded as an open defect, not a pass.

## 9. Windows / macOS

- **Windows 11:** focused tests, full extension suite, app IPC test, three package typechecks,
  repository lint and check, production desktop build, and the Electron settings smoke above.
- **macOS:** BLOCKED. No macOS host was available. No macOS result is claimed.

## 10. Remaining gaps

1. **Installed main code is not sandboxed (P0).** `module.ts` allows an installed bundle's
   `imports.main` to name `electron` and Node builtins, and evaluates it inside the desktop main
   process. A malicious archive can take a capability the person never approved by using those
   modules directly, so the grant journal guards the extension SDK, not arbitrary installed code.
   Fixing this needs process or worker isolation with a restricted loader (R11-P0-EXT-14).
2. Electron permission workflow E2E (section 8) is BLOCKED at renderer startup by the stale
   backend/CLI version mismatch; it is NOT TESTED.
2. Project grants are exercised through the main-process boundary. Installed extensions cannot
   load renderer bundles yet; when they can, the renderer host's file, browser, screenshot and
   embed APIs must call the same `ExecutionContext.require` check. Built-ins remain trusted.
3. The Settings project list is requested from the desktop's own server (`sidecar`). The RPC
   already carries a server id, so another listed server can be supported without a schema change.
4. macOS is unverified.
5. The branch is pushed; no pull request was created because the `gh` CLI is not installed on this
   host. The compare URL is recorded in the final acceptance document.

## 11. Commit

- Implementation: `79b56869cf9afb5dd4455758fbd1f23ad2563b8d`
- Evidence documents: recorded in `R11-FINAL-ACCEPTANCE.md`.
