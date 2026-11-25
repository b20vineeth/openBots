# WP-FIX-09B — Secure extension contract, declarative renderer contribution and update safety

## 1. Baseline and worktree

| Item | Value |
| --- | --- |
| Repository | `https://github.com/b20vineeth/openBots` |
| Base | `origin/main` = `91c817f2` (PR #183 already merged) |
| Worktree | `D:\app\proj\openbots-dev` (reused; root-level `node_modules` reused, no reinstall) |
| Branch | `fix/OB-extension-runtime-closure` |
| Runtime | Windows 11, Bun 1.4.4, Node v24.14.1, MSYS/Git Bash |
| Disk | 252 G available before and after; no dependency install ran in this package |

No new worktree and no clone were created. The Electron and Playwright caches already in the repository
were reused; nothing was downloaded.

## 2. Prerequisite status

WP-FIX-09A is delivered and pushed (`fix/OB-fix-09a-cli-startup` = `7e1062cd`, 6 commits ahead of
`origin/main`), so the CLI starts from the repository root and the schema/core suites are green.

PRs #184, #185 and #186 do not contain `91c817f2`; their bases are stale. This package is therefore based
directly on `origin/main`, not on any of them.

## 3. Existing infrastructure reused

Nothing in this package creates a second runtime, permission service, credential store or registry. The
extension subsystem at `packages/desktop/src/main/extension/` keeps its existing parts:

| Component | File | Reused as |
| --- | --- | --- |
| Manifest contract | `manifest.ts` | Extended, not replaced |
| Package reading | `archive.ts` | Extended with contribution validation |
| Installation and updates | `manager.ts` | Corrected update behaviour |
| Permission classification | `policy.ts` | Consulted by contribution validation |
| Grant journal | `capabilities.ts` | Unchanged |
| Project authorization | `projects.ts` | Unchanged |
| Lifecycle | `lifecycle.ts` | Unchanged |
| IPC host | `host.ts` | Unchanged (one accessor widened to accept a missing bundle) |
| Isolated runtime | `runtime/` | Unchanged; AppContainer test still executes |
| Window host | `packages/app/src/runtime/extension/` | Unchanged |

## 4. Confirmed defects and root causes

### D-09B-01 — There was no declarative UI contribution, so EXT-15 was unreachable even in principle

`manifest.ts` required a `renderer` bundle path, and nothing in the product evaluated it: `host.ts`
served its source, and `packages/app/src/runtime/extension/root.tsx` states plainly that built-ins only
are loaded. Every installed archive therefore had to ship a JavaScript bundle that no code ran, and an
extension that only wanted a configuration screen had no way to declare one.

Root cause: EXT-15 was specified as an installed *JavaScript* renderer host, while the approved
architecture is configuration-driven. The manifest carried no field for a declarative contribution, so
the safe path had no contract to validate.

### D-09B-02 — An update silently re-enabled a disabled extension

`manager.install()` wrote `enabled: true` unconditionally. A person who had disabled an extension got it
switched back on by the next version, which is an activation nobody approved.

Root cause: installation treated every write as a first installation and never read the row it was
replacing.

### D-09B-03 — A downgrade silently replaced a reviewed version

Nothing compared versions at install time. `compatibilityFailure` checked only the platform list and the
minimum application version, so a package with a lower version than the installed one overwrote it.

Root cause: the update path had no ordering rule; `compareVersions` already existed in `manifest.ts` but
was never consulted by the installer.

## 5. Implementation

### 5.1 Declarative contribution contract — `packages/desktop/src/main/extension/ui.ts` (new)

The approved EXT-15 default path, expressed entirely as data:

- `schema: "openbots.extension-ui/1"`, one to eight sections, at most thirty-two fields and sixteen
  actions per section, at most 128 fields per contribution.
- Ten field kinds: `text`, `number`, `checkbox`, `select`, `radio`, `secret`, `url`, `file`,
  `directory`, `info`. A `secret` is a reference the host resolves through OB-ENV; the value is never
  handed to the extension.
- Per-field `required`, `default`, `placeholder`, `help`, `options`, `min`, `max`, `maxLength`,
  `pattern`, plus `visibleWhen` and `enabledWhen`.
- `visibleWhen` / `enabledWhen` are comparisons against an **earlier field in the same section**. The
  window never evaluates an expression an extension wrote; it compares two values it already holds, and
  the single-pass ordering rule makes that possible.

`validationFailure(ui, declared)` enforces what the schema cannot see on its own:

| Rule | Why |
| --- | --- |
| A key is unique across the whole contribution | A stored value must map to exactly one field |
| Bounds only on `number`; text rules only on `text`/`url`; options only on choice fields | A meaningless attribute is a bug the author should see at install |
| A default must be the kind the field holds, and one of the offered values | Otherwise the screen opens holding a value it cannot display |
| A read-only row cannot be required and cannot hold a value | `info` is explanation, not state |
| A condition reads an earlier field of the same section | Keeps rendering single-pass and the dependency order explicit |
| An action's permission must be **classified** by `policy.classify` | A capability nobody classified must never become reachable |
| An action's permission must be **declared** in the manifest | The person reviewed that list before installing |

An action is a request, never a grant: it names a permission and an operation, and the host still decides
whether that permission admits the operation for this project.

### 5.2 Manifest — `manifest.ts`

- `ui: Schema.optionalKey(path)` — the declarative contribution the host validates and renders.
- `renderer` became optional. An extension whose only window presence is a validated document needs no
  bundle at all, which is the point of the declarative path. `manager.file()` now accepts
  `string | undefined`, so `host.ts`'s `source()` needed no change and still fails closed with
  `notFound` when there is no bundle to serve.

### 5.3 Install-time enforcement — `archive.ts`

The contribution is validated with the manifest, before anything replaces a working installation:

1. the document named by `ui` must exist in the package;
2. it is refused above `uiLimit` (64 KiB) before parsing, so a hostile archive cannot allocate it;
3. it must decode against the schema;
4. `validationFailure` must accept it against the manifest's declared permissions.

Every refusal is `invalidManifest`, and the message names the file or the exact rule. A package the host
could not render never displaces the version that works.

### 5.4 Update safety — `manager.ts`

`install()` now reads the row it is replacing, before the transaction:

- **Enable state is preserved.** `enabled: previous?.enabled ?? true`, so a first install still enables
  (existing behaviour), and an update leaves a disabled extension disabled.
- **A downgrade is refused**, with `incompatibleVersion` and a message naming both versions; the
  installed row is untouched.
- The existing single transaction (delete files, upsert the row) still makes the swap atomic, so a
  partially installed version cannot become active.

Additional semantics that already existed and were re-verified rather than reimplemented: a version change
resets project grants bound to the previous installation, new permissions arrive as `pending` and block
activation, and revoked permissions are never carried forward by an update.

## 6. Verification actually executed

| Command | Where | Result |
| --- | --- | --- |
| `bun test src/main/extension` | `packages/desktop` | **150 pass, 0 fail**, 418 assertions, 15 files |
| `bun test src/main/extension/ui.test.ts src/main/extension/install.test.ts` | `packages/desktop` | **18 pass, 0 fail** (new) |
| `bun run typecheck` | `packages/desktop` | No type errors in 2,878 files, 2 projects |
| `bun run lint:changed` | repository root | **0 problems**, exit 0 |
| `bun run check` | repository root | **34/34 tasks**, exit 0 |
| `bun run build` | `packages/desktop` | exit 0 (production Electron build) |

The 18 new tests are 11 contribution-validation cases and 7 install-pipeline cases. The install cases build
**real zip archives** with `@zip.js/zip.js` and run them through `readArchive` and `createManager`, so the
checks exercise the shipped code path rather than a stub.

The isolated-runtime test `runs a bundle in AppContainer and enforces the project and host boundaries`
executed in this run against the real Windows AppContainer launcher, so the OS-level boundary below is
still live, not inferred.

### What the tests prove

- A valid contribution is accepted and stored with the package.
- A document that does not decode is refused, and the package is not installed.
- An action naming an undeclared or unclassified permission is refused at install time.
- A manifest that names a contribution it does not ship is refused.
- A first install enables; an update preserves a disabled state; a downgrade is refused and leaves the
  prior version intact.

### What the tests do **not** prove

No Electron window was launched, so nothing here shows an installed contribution rendered on screen, and
no production permission dialog was exercised end to end. Those are recorded as blockers below rather than
claimed.

## 7. Not delivered in this package

### EXT-15 window rendering (still PARTIAL)

The contract, limits, validation, install-time enforcement and permission binding are delivered. The
window still renders built-ins only. The remaining work is a single vertical slice:

1. expose the validated contribution on the existing IPC host (`host.ts`) as a method on the extension
   RPC group in `packages/desktop/src/shared/ipc-rpc/extensions.ts`;
2. render `sections`/`fields` in `packages/app/src/runtime/extension/` from the host's existing
   component library — one renderer per field kind, no interpretation of extension code;
3. route action clicks through the existing invocation path (`host.invoke`), which already revalidates the
   permission, the project and the grant before executing;
4. add the Electron scenario that opens the contributed screen, fills a field, runs an action and restarts
   the application to confirm persistence.

Until step 4 exists, EXT-15 remains PARTIAL by the acceptance rule in the work package: a configuration
form rendering is not the whole requirement, and neither is a validated document no window draws.

### EXT-08 production Electron permission workflow (still PARTIAL)

The backend workflow was already complete and is unit-tested: review, grant, deny, revoke, application and
project scope, history, and the `pending` gate on activation after an update. This package did not add
Electron coverage, and the backend remains the enforcement point. The missing piece is the production
harness, not the permission service.

### Custom renderer execution

Not implemented, and deliberately so. Loading arbitrary extension JavaScript into the privileged renderer
is exactly what the declarative path exists to avoid, and the isolation requirements for a separate
renderer (sandbox, narrow preload bridge, CSP, restricted navigation and downloads) have not been built or
verified. The capability stays blocked rather than enabled as a shortcut.

### macOS isolation

BLOCKED. There is no macOS host in this environment. Fail-closed behaviour is preserved, and no Windows
result is extrapolated to macOS.

## 8. Acceptance matrix

| Area | Status | Basis |
| --- | --- | --- |
| Manifest contract | PARTIAL | `ui` added, `renderer` optional; dependency declarations and resource limits not yet in the contract |
| Contribution validation | VERIFIED | 11 unit cases |
| Installation | VERIFIED | Real archives through `readArchive` + `manager.install` |
| Install failure recovery | VERIFIED | Every refusal leaves the previous installation in place |
| Update keeps enable state | VERIFIED | `install.test.ts` |
| Downgrade refusal | VERIFIED | `install.test.ts` |
| Atomic replacement | VERIFIED (existing) | Single transaction, unchanged |
| Permission re-approval on update | VERIFIED (existing) | `pending` gate, project grants reset |
| Secure runtime (Windows) | VERIFIED | AppContainer test executed in this run |
| RPC broker and validation | VERIFIED (existing) | `runtime/protocol.test.ts`, unchanged |
| Project authorization | VERIFIED (existing) | Backend revalidation per call |
| Live permission revocation | VERIFIED (existing) | Revalidation tests, unchanged |
| EXT-08 production workflow | PARTIAL | Backend complete and tested; no Electron E2E |
| EXT-15 renderer | PARTIAL | Contract delivered; window rendering not delivered |
| Declarative UI contract | VERIFIED | Schema, limits, cross-validation |
| Custom renderer isolation | BLOCKED | Not implemented, stays disabled |
| Common Services SDK | PARTIAL (unchanged) | No adapter work in this package |
| OB-ENV integration | PARTIAL (unchanged) | Secret references only; no raw secret path added |
| macOS isolation | BLOCKED | No host |
| Security regression | PARTIAL | Full extension suite green; no new E2E |
| Root verification | VERIFIED | `bun run check` 34/34 |
| Production build | VERIFIED | `electron-vite build` exit 0 |
| Production Electron E2E | NOT TESTED | No extension harness exists |
| `bun run verify:local` | NOT RUN | Unchanged blockers from WP-FIX-09A: `pwsh` and `rg` are absent from this host, so preflight fails; see that report |

## 9. Blockers

| Blocker | Effect | What would clear it |
| --- | --- | --- |
| No Electron extension harness | EXT-08 and EXT-15 cannot be proven end to end | Build the harness described in §7 step 4 |
| No macOS host | macOS isolation unverified | A macOS runner with the approved isolation runtime |
| No `gh` CLI or `GH_TOKEN`; repository is private | Pull request cannot be opened from here | Open the PR from the web UI with the branch below |
| GitHub Actions billing condition | CI status unreadable | Account-level fix; unrelated to this branch |
| `pwsh` and `rg` absent | `verify:local` preflight fails | `winget install Microsoft.PowerShell`, `winget install BurntSushi.ripgrep.MSVC` |

## 10. Reference contribution

A minimal extension that renders a configuration screen and asks the host to test a connection, with no
window code at all:

`manifest.json`

```json
{
  "schema": "openbots.gui-extension/1",
  "id": "example.webhook",
  "name": "Webhook",
  "version": "1.0.0",
  "publisher": "OpenBots",
  "description": "Posts project events to an authorised endpoint.",
  "permissions": ["http.request", "storage.extension"],
  "compatibility": { "platforms": ["windows", "macos"], "minAppVersion": "2.0.20" },
  "imports": { "main": [] },
  "ui": "ui.json"
}
```

`ui.json`

```json
{
  "schema": "openbots.extension-ui/1",
  "sections": [
    {
      "id": "connection",
      "title": "Connection",
      "description": "Stored per project.",
      "fields": [
        { "key": "endpoint", "kind": "url", "label": "Endpoint", "required": true },
        { "key": "token", "kind": "secret", "label": "Token", "help": "Resolved by OpenBots; never shown." },
        {
          "key": "mode",
          "kind": "select",
          "label": "Mode",
          "options": [
            { "value": "basic", "label": "Basic" },
            { "value": "advanced", "label": "Advanced" }
          ],
          "default": "advanced"
        },
        {
          "key": "retries",
          "kind": "number",
          "label": "Retries",
          "min": 0,
          "max": 5,
          "default": 2,
          "visibleWhen": { "field": "mode", "equals": "advanced" }
        }
      ],
      "actions": [
        {
          "id": "probe",
          "label": "Test connection",
          "permission": "http.request",
          "operation": "probe"
        }
      ]
    }
  ]
}
```

Note there is no `renderer` entry: the package ships no JavaScript for the window. The two permissions are
declared, so `probe` is accepted at install time; an undeclared permission, or one this build does not
classify, is refused before the package is unpacked.

`retries` is shown only while `mode` is `advanced`, and `mode` is declared before it: a condition may only
read an earlier field of the same section, which is what lets the window render the screen in one pass.

## 11. Git delivery

| Item | Value |
| --- | --- |
| Branch | `fix/OB-extension-runtime-closure` |
| Commits | `fix(extensions): …`, `docs(extensions): …` — SHAs recorded in the hand-off below |
| Push | See the hand-off message |
| Pull request | Not opened: no `gh` CLI and no token on this host, and the repository is private, so the API is unreachable unauthenticated |

No force-push, no direct commit to `main`, no branch-protection bypass and no automatic merge were used.
