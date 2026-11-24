# WP-R11 — security audit

This pass executed the security surfaces listed below. It does **not** claim a complete SEC-R matrix: the
sandbox, packaged runtime, real extension permission workflow and macOS enforcement could not be exercised.

## Executed evidence

| Boundary | Evidence | Result |
|---|---|---|
| Project-folder requirement | Production quote run: new chat in a project without a root shows `Project Folder Required`; composer is not mounted | Enforced |
| Project-scoped quote authorization | `quote.spec.ts` OB33-E2E-07 (not reached in the failing serial run) and the existing API contract; cross-project quote request is expected to return 400 | Not re-executed in this pass |
| Quote prompt-injection boundary | `quote.spec.ts` OB33-E2E-03: `<system>…</system>` is escaped as `&lt;system&gt;` in the model context; model receives an untrusted-reference wrapper | Passed |
| Quote source navigation | `quote.spec.ts` OB33-E2E-04: sent quote jumps to and highlights its source | Passed |
| Composer draft isolation | `quote.spec.ts` OB33-E2E-05 | **FAILED** — source conversation shows its own stale quote card after switching back (D-R11-05) |
| Extension execution boundary | Production settings suite shows the execution-boundary screen | Passed (screen only) |
| Tool inventory | Both `location-layer.test.ts` inventories include `code_log_analyze`; no duplicate/unknown tool names | Passed |
| Browser tool surface | `plugin-browser` 92/92; production browser-app 4/4 including popups/tabs/screenshots | Passed for executed paths |
| Electron lifecycle | Backend/port stop cleanly on crash and normal quit | Passed |
| Backend authorization APIs | Protocol 9/9; core targeted suites | Passed for executed paths |
| Source/browser screenshot path | Production browser-app capture test | Passed |
| Filesystem boundary | No symlink/junction/UNC/case-fold traversal suite was run in this pass | **NOT VERIFIED** |
| AppContainer sandbox | Confinement launcher absent on this host; product fails closed | **BLOCKED** |
| Extension permission grant/revoke | EXT-08 real 26-step workflow not run | **BLOCKED** |
| Installed extension renderer | EXT-15 not supported/verified | **BLOCKED** |
| Credential handling (OB-ENV) | No secret-leak scan was run in this pass | **NOT VERIFIED** |
| Malicious document content | DOCX/PDF unit tests only; no hostile fixture campaign | **PARTIAL** |

## Security conclusions

1. The quote injection boundary behaves correctly: source markup is escaped and sent as untrusted data.
2. Project roots are mandatory before a composer is available, preventing execution in a project with no authorized
   workspace.
3. Fail-closed sandbox behaviour is preserved; no security control was disabled to make a test pass.
4. The quote draft-isolation failure is a UI/data-scope defect, not a demonstrated cross-project authorization
   bypass, but it is still a P0 chat-navigation defect and remains open.
5. A complete security acceptance requires the sandbox, packaged runtime, real extension permission workflow,
   filesystem-boundary fixtures and macOS enforcement. Those remain **BLOCKED** or **NOT VERIFIED**.

No credentials, secrets or production data were used in the evidence.
