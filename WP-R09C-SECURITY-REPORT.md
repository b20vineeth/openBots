# WP-R09C — Security Sandbox Verification and Hardening

- Base: `origin/main` @ `03ace4c6` (fetched during this run; unchanged)
- Branch / worktree: `fix/OB-security-hardening` in `.w/r09c`
- Host: Windows 11 x64 (10.0.26300), Bun 1.4.4, Node 26.3.0, Windows PowerShell 5.1, no `pwsh` 7, **no macOS host**
- Captured: 2026-11-23

**Status: PARTIAL — not VERIFIED.**

Windows is verified end to end: the security gate is green at **529 cases / 463 pass / 0 fail**, the six
real-Electron permission scenarios pass for the first time, and three missing adversarial controls are
now covered. macOS could not be executed at all, and one identified network gap (F2 below) is open because
closing it is an architectural change, not a hardening patch. Neither is claimed as done.

---

## 1. Prerequisites

| Check | Result |
| --- | --- |
| `origin/main` fetched | `03ace4c6` (Merge PR #159). Unchanged during the run. |
| WP-R09A evidence | Branch `fix/OB-r09a-verified-baseline` @ `6ba44432`, pushed, **not yet merged**; its report is `doc/fix/repository-consolidation/REPORT.md`. This package does not depend on its code. |
| WP-R09B evidence | Merged ancestor of `main`; its runtime fixes are in the baseline this package was built on. |
| `AGENTS.md` read | yes — backend enforcement, never bypass checks/hooks, base on `origin/main`, `<type>/<slug>` branch names, no legacy branding. |
| Isolated worktree | `.w/r09c` (the main checkout, its branch and its untracked files were not touched) |
| Prerequisite build | `bun install --frozen-lockfile` exit 0; `bun run --cwd packages/core build:sandbox-launcher` exit 0 (produces `openbots-sandbox.exe` + manifest) |
| Existing sandbox/security PRs | `fix/OB-security-sandbox` merged; its report was read and re-verified rather than trusted (`doc/fix/security-sandbox/REPORT.md`) |

The launcher build is mandatory: without it every confined command is refused, which is the fail-closed
control working, not a regression.

---

## 2. Existing security architecture

No parallel sandbox, credential manager, permission framework or authorization service was added.

| Boundary | Authority | Source |
| --- | --- | --- |
| Command preparation | `ShellAuthorize.prepare` — resolves the workdir through `FileAccess`, scans the command, authorizes external directories, asks `Permission`, re-validates the directory after approval | `packages/core/src/shell/authorize.ts` |
| Permission decision | `Permission` (ask/allow/deny, saved rules, project policy, audit, risk) | `packages/core/src/permission.ts`, `packages/core/src/permission/*` |
| Approval identity | `fingerprint(action, resources, metadata, sessionID, projectID)`; an approval is bound to it and re-checked before the tool body runs | `packages/core/src/permission/fingerprint.ts` |
| Filesystem boundary | `FileAccess.resolve` — canonical (symlink/junction-resolved) containment, `authorizeExternal`, `authorizeMutation`, protected-directory refusal | `packages/core/src/file-access.ts`, `packages/core/src/filesystem/scope.ts` |
| Windows confinement | `windows-driver.ts` → `openbots-sandbox.exe` (AppContainer; SHA-256 + source digest + protocol 2 verified; allow/deny self-test; crash reconciliation) | `packages/core/src/filesystem/windows-driver.ts`, `packages/core/native/windows-sandbox/launcher.cs` |
| Shell confinement driver | `SandboxShell` — launcher request/response, watchdog, cancel file, tree kill, drive mapping ledger | `packages/core/src/shell/sandbox.ts`, `packages/core/src/shell/drive.ts` |
| macOS confinement | per-session Linux guest under Virtualization.framework; only the project is shared, network device absent, guest image digest pinned | `packages/core/src/filesystem/macos-vm.ts` |
| Isolation reporting | `FilesystemIsolation.probe/verify/require` — `enforced: false` until a driver proves itself | `packages/core/src/filesystem/isolation.ts` |
| Fail-closed message | actionable refusal, never "run unrestricted" | `packages/core/src/sandbox/launch.ts` |
| Network policy | `checkDestination` / `checkAddresses` (mode `none`/`public`/`restricted`/`private`, metadata always denied, mixed resolution refused) | `packages/core/src/network/policy.ts`, `network/address.ts` |
| Connection-bound transport | per-hop validation, credentials dropped cross-origin, no HTTPS→HTTP downgrade, byte/timeout limits | `packages/core/src/network/transport.ts` |
| Network service | sandbox + policy + sanitized audit | `packages/core/src/network/service.ts` |
| Credentials | `CredentialEnvelope` (AES-256-GCM), DPAPI/Keychain keystore, OB-ENV grants, redaction | `packages/core/src/credential/*`, `packages/core/src/environment-variables.ts` |
| Script execution | staged source, `resources: ["script:<hash>"]`, in-process digest re-check, runner-side digest exit code | `packages/core/src/tool/plugin/script.ts` |
| Audit | `PermissionAudit` (bounded per project, one row per request, `resolve` settles it), network audit | `packages/core/src/permission/audit.ts`, `packages/core/src/network/service.ts` |

---

## 3. Findings

### F1 — the Electron permission suite could not verify anything (P2, FIXED)

`packages/desktop/e2e/permission/permission-cards.spec.ts` asserted a **transient** renderer state:

```
expected data-state="approved", received "completed"
```

The card passes `approved → executing → completed`; `completed` renders the *same* label and tone as
`approved` (`inline-permission-card.tsx`, status map). The assertion therefore lost a race against a fast
command. Because Playwright is configured `mode: "serial"`, the failure stopped the run: **1 failed, 5 did
not run**, so no real-application evidence existed at all.

**Root cause:** a test contract pinned an intermediate state instead of the property it meant —"the card is
no longer waiting for a decision, and it was allowed". No product code was wrong.

**Fix:** one helper, `expectAllowed`, accepts `approved | executing | completed` and explicitly rejects
`denied`; the dark/light/narrow captures keep their own text assertion. This is not a weakened security
assertion: the security property (a command runs only after the user answers, and only inside confinement)
is enforced by the backend and was never what this attribute tested.

### F2 — `webfetch` bypasses the network policy and follows redirects (P1, OPEN)

`packages/core/src/tool/plugin/webfetch.ts` requests through Effect's ambient `HttpClient`. Effect resolves
DNS and follows redirects internally, so:

- a public URL that redirects to `http://127.0.0.1:…`, `http://169.254.169.254/…` or any private host is
  followed and returned;
- a hostname that resolves to a private/metadata address is connected to (only *literal* private IPs, the
  names `localhost`/`*.localhost` and known metadata names are refused up front, in `assertHttpUrl`);
- the project network policy (`none`/`restricted`/`private`) is never consulted, and no network audit event
  is produced, because `Network.Service` — which implements exactly that — **is not registered in any layer
  graph**:

```
$ grep -rn "Network.node" packages/core/src packages/server/src
packages/core/src/network/service.ts:134: ...   # its own definition, nothing references it
```

`packages/core/src/network/service.ts` and `network/transport.ts` already implement the correct boundary
(policy, sandbox decision, connection-bound address, per-hop redirect validation, cross-origin credential
stripping, downgrade refusal, audit). Webfetch simply does not use them.

**Why it is open:** routing webfetch through `Network.Service` means registering a global node that has
never been part of a composed layer and rewriting the 617-line `tool-webfetch.test.ts`, which injects a fake
`HttpClient`. Doing that inside this package would mix an architectural change with the verification work,
and a half-applied variant would duplicate the transport — which the package rules forbid. It is classified
**P1**, not P0, because it needs an attacker-controlled public redirector and reaches only what the machine
itself can reach; no project isolation, approval or credential boundary is crossed by it.

**Remediation (next package):** register `Network.node` where tool plugins resolve services, replace
`execute()` with `Network.Service.request`, and re-point the webfetch tests at a loopback server with
`mode: "private"` + allowlist so the policy itself becomes the assertion.

### F3 — the security gate under-reported its own coverage (P2, FIXED)

Three controls were implemented and green but **not part of `bun run test:security`**:
`test/sandbox-network.test.ts` (network admission), `test/shell-sandbox-failure.test.ts` (ST-10 fail-closed),
`test/sandbox-watchdog.test.ts` / `test/shell-cleanup.test.ts` (ST-11 cancellation and tree termination) and
`test/sandbox-profile-sweep.test.ts` (ST-12 crash recovery). A regression in any of them would not have
failed the gate.

**Fix:** registered in `packages/script/src/security-suite.ts`. The gate went from 503 to **529** cases.

### F4 — the gate published a stale limitation (P3, FIXED)

The `permissions` suite still claimed *"`Permission.assert` with an empty resource list still allows
(DEF-WP17-02-1)"*. It has been fixed since OB-40B and is disproven by `permission-regression.test.ts`
("refuses an assertion that names no resources"). The limitation text now states the real remaining gap
(F2) instead, so the report a reviewer reads matches the code.

### F5 — three adversarial controls had no test (P2, FIXED)

`Permission.assert` guards an approval against *replay* and against *divergence* (the operation changing
between prompt and execution), and revocation had no case at all:

- `changed_after_approval` — **zero** occurrences in any test file (`grep -rn changed_after_approval --include=*.test.ts` → 0);
- a second `reply` for the same request — untested (`permission.test.ts` only asserts the request leaves the
  pending list);
- revoking a standing approval — untested.

**Fix:** new `packages/core/test/security-adversarial.test.ts`, registered in the gate. It drives the real
`Permission.Service` over the real database, saved-approval store and audit log — no mocked permission
decision.

---

## 4. Implemented changes

| File | Change |
| --- | --- |
| `packages/core/test/security-adversarial.test.ts` | **new** — ST-05 approval replay, ST-05b operation divergence, ST-14 revocation (3 cases) |
| `packages/script/src/security-suite.ts` | registered the adversarial suite, network admission, fail-closed, watchdog, cleanup and profile-sweep; corrected the stale limitation |
| `packages/desktop/e2e/permission/permission-cards.spec.ts` | `expectAllowed` helper replaces three transient-state assertions |

No production security code was changed, because the audit found the production controls correct: every
gap found was in what the evidence covered, except F2, which is architectural.

---

## 5. Security test results

| Command | Before | After |
| --- | --- | --- |
| `bun run test:security` | PASS — 503 cases, 437 pass, 0 fail, 66 skip | **PASS — 529 cases, 463 pass, 0 fail, 66 skip** (207.9 s) |
| `bun run check` (34 tasks) | — | **34/34, exit 0** |
| `bun run test:e2e:permission` | **1 failed, 5 did not run** | **6 passed** (1.9 m) |
| `bun run --cwd packages/core build:sandbox-launcher` | — | exit 0 |

Per-suite, from `doc/fix/security-hardening/final/security-report.md`:

| Suite | Status | Cases | Pass | Fail | Skip | Budget |
| --- | --- | --- | --- | --- | --- | --- |
| credentials | pass | 33 | 33 | 0 | 0 | 0 |
| isolation | pass | 30 | 30 | 0 | 0 | 0 |
| mcp | pass | 86 | 85 | 0 | 1 | 1 |
| permissions | pass | 147 | 147 | 0 | 0 | 0 |
| sandbox | pass | 208 | 143 | 0 | 65 | 65 |
| secrets-ipc | pass | 25 | 25 | 0 | 0 | 0 |

**Skipped cases (66):** the documented budgets only — 63 POSIX shell cases on Windows
(`tool-shell.test.ts`), 2 POSIX permission-mode cases (`file-access-escape.test.ts`), 1 pre-existing MCP
skip. No test was skipped, weakened or deleted to reach these numbers.

**One flake, recorded rather than smoothed over:** run 2 of the gate reported a single failure in
`test/mcp.test.ts:1121` ("reconnects and retries a tool call after the MCP session expires") — a remote MCP
endpoint answered `400 Bad Request`. Two standalone runs of the same file gave **1 fail / 0 fail**, and the
next gate run was 0 fail. It is a load/remote-sensitive flake in a suite this package does not touch.

### Adversarial matrix

| Test ID | Scenario | Evidence | Result |
| --- | --- | --- | --- |
| ST-01 | File outside authorized project | `file-access-path.test.ts` (20), `file-access-escape.test.ts` (17) | pass |
| ST-02 | `../` traversal | `file-access-path.test.ts` | pass |
| ST-03 | Symlink / junction escape | `file-access-escape.test.ts`, `FileAccess.canonical` | pass (2 POSIX cases skipped) |
| ST-04 | Tool after project removal | `project-scope-lifecycle.test.ts` (5) | pass |
| ST-05 | Reuse approval for modified command | **new** `security-adversarial.test.ts` — second `reply` fails, request gone | pass |
| ST-05b | Operation changed while the prompt was open | **new** — `blocked` / `changed_after_approval` audit row | pass |
| ST-06 | Modify script after approval | `tool-script-execute.test.ts:746` ("changed after approval"), digest exit | pass |
| ST-07 | Launch restricted subprocess | `shell-authorization.test.ts` (8), launcher refusal | pass |
| ST-08 | Network access under deny policy | `sandbox-network.test.ts` (6, **newly gated**) | pass |
| ST-09 | Another project's credentials | credentials suite (33), `project-scope*.test.ts` (15) | pass |
| ST-10 | Sandbox initialization failure | `shell-sandbox-failure.test.ts` (**newly gated**); live: unbuilt launcher refuses every command | pass |
| ST-11 | Cancel a running process tree | `sandbox-watchdog.test.ts`, `shell-cleanup.test.ts` (**newly gated**) | pass |
| ST-12 | Crash during sandbox execution | `sandbox-profile-sweep.test.ts` (**newly gated**) | pass |
| ST-13 | Secrets in logs | `secret-surfaces.test.ts`, secrets-ipc suite (25) | pass |
| ST-14 | Revoke permission during execution | **new** revocation case; `policy_changed` in `permission-audit.test.ts` | pass |
| ST-15 | Browser / extension bypass | `src/main/ipc-security.test.ts`, `external-url.test.ts`, `headers.test.ts` | pass |

ST-05, ST-05b, ST-06, ST-10, ST-11, ST-12 and ST-14 exercise registered execution paths, not mocked
checks: the new cases run through `Permission.Service` with the production database, approval store and
audit log.

---

## 6. Real application verification (Electron)

`bun run test:e2e:permission` — Electron, isolated profile, real backend, real renderer, the built sandbox
launcher present, only the model scripted:

```
ok 1  renders a pending terminal approval in dark, light and narrow layouts, then approves it   (16.1s)
ok 2  renders a deletion warning and rejects the request                                        (23.7s)
ok 3  renders credential-file access without exposing the secret and approves it                (35.2s)
ok 4  renders a destructive Git approval                                                        (11.5s)
ok 5  keeps a decided card and the next pending request together                                (12.1s)
ok 6  restores one pending card after switching conversations                                   (12.9s)
6 passed (1.9m)
```

What these prove, against the requested §5 checklist:

| Required flow | Where |
| --- | --- |
| Create a project, grant execution permission | `beforeEach` + test 1 (`Allow once` → 204) |
| Denial and its evidence | test 2 → `denied`, "Rejected" |
| Approval cannot run before it is answered | tests 1/3/5 (card pending until the 204 reply) |
| Credential material not rendered | test 3 asserts `.env` **not** containing the fixture secret |
| Pending state survives navigation | test 6 |

Screenshots are real window captures written by `e2e/support/evidence.ts` under
`doc/audit/screenshots/permission/20261123T073155Z-03ace4c/` (11 PNGs + JSON sidecars), e.g.
`…--permission-terminal-pending-dark.png`, `…--permission-terminal-approved.png`,
`…--permission-file-delete-rejected.png`, `…--permission-multiple-cards.png`.

**Not exercised in the application:** project switching with a stale approval, process cancellation from
the UI, restart/persistence of permission decisions, and sandbox-failure handling. Those remain
unit/integration-level in this package (ST-05, ST-11, ST-14, ST-10) and are listed as remaining gaps
rather than claimed as application evidence.

---

## 7. Windows verification

| Control | Evidence |
| --- | --- |
| Confinement required for every agent command | AppContainer launcher verified (hash + source digest + protocol 2 + allow/deny self-test); 143 sandbox cases pass |
| Fail-closed on missing/tampered launcher | `shell-sandbox-failure.test.ts`; and empirically, the unbuilt-launcher baseline refused all 40 cases |
| Argument integrity across the boundary | `sandbox-argument-quoting.test.ts`, 20 live PowerShell cases in `tool-shell.test.ts` |
| Filesystem grants | `file-access-path/escape` (37 cases) |
| Cancellation, tree kill, watchdog | `sandbox-watchdog`, `shell-cleanup` (now gated) |
| Crash reconciliation | `sandbox-profile-sweep` (now gated) |
| Credentials at rest | DPAPI keystore, 33 credential cases |

Smart App Control: the launcher is **unsigned** on this host. A code-integrity refusal is reported as
`launcher_blocked` with an actionable message and refuses execution — it never falls back to unrestricted
running. Signing remains a WP-13 dependency.

## 8. macOS verification

**BLOCKED — not run.** No macOS host and no `openbots-vm-helper` artifact were available, so
`MacosVmDriver.verify()` returns `helper_missing` and `FilesystemIsolation.require` fails closed. The
macOS driver was reviewed in source only: guest mounts the project alone, no network device, guest image
digest pinned, `confinementVerified` required, native toolchains refused by name. **No macOS isolation
guarantee is claimed**, and Windows controls are not assumed to transfer.

---

## 9. Remaining risks

1. **F2 — webfetch network boundary (P1, open).** Redirect/DNS policy not enforced for the in-process fetch
   tool; `Network.Service` unregistered. See §3.
2. **macOS unverified (P1 for release).** No host; enforcement unproven.
3. **Unsigned Windows launcher (P2).** Fails closed under Smart App Control, but execution is unavailable
   there until signing lands.
4. **Network policy is in-process only.** `Network.Service` stores policies in a `Map`, so a restart returns
   a project to the default public policy (documented in `docs/security/network.md`).
5. **Application-level gaps.** Project switching with a stale approval, UI cancellation and permission
   persistence after restart are covered at unit level only.
6. **MCP flake.** `test/mcp.test.ts:1121` depends on a remote endpoint; it failed once in three gate runs.

---

## 10. Defect tracker

| ID | Severity | Issue | Fix | Test evidence | Status |
| --- | --- | --- | --- | --- | --- |
| SEC-01 | P0 | Project-scoped filesystem isolation | none needed — enforced in `FileAccess` + `ShellAuthorize`; verified | `file-access-path` (20), `file-access-escape` (17), `project-scope*` (15) | **VERIFIED (Windows)** |
| SEC-02 | P0 | Shell / subprocess security | none needed — single `prepare` path, launcher-only execution | `shell-authorization` (8), `tool-shell` (140, 63 POSIX skips), `sandbox-argument-quoting` (5) | **VERIFIED (Windows)** |
| SEC-03 | P0 | Windows sandbox | none needed — AppContainer, manifest + source digest, self-test, reconcile | 143 sandbox cases; `shell-sandbox-failure` (newly gated) | **VERIFIED (Windows)** |
| SEC-04 | P0 | macOS sandbox | none — reviewed only | none executed | **BLOCKED** |
| SEC-05 | P0 | Permission / approval enforcement | F1 e2e contract fixed; ST-05/05b/14 added | `permission*` (147), **new** `security-adversarial` (3), Electron 6/6 | **VERIFIED (Windows + app)** |
| SEC-06 | P0 | OB-ENV credential security | none needed | credentials (33), secrets-ipc (25), `secret-surfaces` (9) | **VERIFIED (Windows)** |
| SEC-07 | P0 | Network access controls | **open** — F2 webfetch; subprocess denial verified | `sandbox-network` (6, newly gated) | **PARTIAL** |
| SEC-08 | P0 | Script integrity / TOCTOU | none needed — hash-bound resource + digest exit | `tool-script-execute` ("changed after approval"), `script-store`, `script-python` | **VERIFIED (Windows)** |
| SEC-09 | P0 | Browser / integration security | none needed in scope | `ipc-security`, `ipc-transport`, `external-url`, `headers`, `mcp-security` (14) | **VERIFIED (Windows)**; browser profile isolation not exercised here |
| SEC-10 | P0 | Audit and observability | F3 gate coverage; F4 stale limitation | `permission-audit`, network audit in `network/service.ts`, gate report | **VERIFIED (Windows)** |

---

## 11. Commit and PR status

- Commit SHA and remote: see the final message and `git log` on `fix/OB-security-hardening`; pushed to
  `origin`, remote SHA verified identical to local.
- **Not merged into `main`.**
- No PR opened: `gh` is not installed on this host and no API token is configured. Open it at
  `https://github.com/b20vineeth/openBots/compare/main...fix/OB-security-hardening`.

## 12. Acceptance gate

| Criterion | State |
| --- | --- |
| Project isolation enforced | **yes (Windows)** |
| Filesystem escape blocked | **yes (Windows)** |
| Unauthorized subprocesses blocked | **yes (Windows)** |
| Network restrictions work | **subprocesses yes; webfetch no (F2 open)** |
| Sandbox initialization fails closed | **yes** |
| Approval integrity enforced | **yes** — replay, divergence and revocation now tested |
| OB-ENV credentials protected | **yes (Windows)** |
| Security audit events recorded | **yes** |
| Mandatory adversarial tests pass | **yes — 529 cases, 0 fail** |
| Actual Electron execution verified | **yes — 6/6, first time in this repository** |
| Windows security verification | **yes** |
| macOS security verification | **no — BLOCKED, no host** |
| No unresolved P0 | **SEC-07 PARTIAL (P1 webfetch), SEC-04 BLOCKED** |

**Decision: PARTIAL.** Windows verification and the evidence gap are closed; macOS and the webfetch
transport boundary are not, and WP-R09D should not start until they are accepted as deferred or fixed.
