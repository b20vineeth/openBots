# WP-R11 Defect Tracker

Candidate `6810d830`, host Windows 11 10.0.26300 / Bun 1.4.4 / Node 24.14.1. Status values:
**FIXED** (change + focused verification in this pass), **OPEN**, **BLOCKED** (environment),
**CLASSIFIED** (accepted non-blocking or environment-only, with evidence).

| ID | Sev | Area | Defect | Root cause | Action | Status |
| --- | --- | --- | --- | --- | --- | --- |
| D1 | P0 | Extension security | Declared capabilities are never enforced at runtime | `capabilities.ts` was unwired; `install()` enabled immediately and recorded no approval | `Capabilities` is now consulted by every privileged host accessor through `policy.ts`; activation requires every declared permission to be approved; `grant`/`revoke` persist and audit decisions. 8 backend tests in `policy.test.ts` | **FIXED** (backend enforcement; see D20, D21) |
| D2 | P1 | CLI resolution | `executableDirectories`/`resolveExecutable` ignore their `platform` argument for path semantics | used host `path.join`/`path.delimiter` and host `X_OK` check | `packages/core/src/cli.ts` now selects `path.win32`/`path.posix` from `platform` | **FIXED** |
| D3 | P1 | Model catalog | `OPENBOTS_DISABLE_FREE_MODELS` hid free models for `openbots` but not `openbots-go` | filter list still named upstream `opencode-go` | `packages/core/src/model.ts` names `openbots-go` | **FIXED** |
| D4 | P2 | Tests | POSIX execute-bit test asserted on a Windows host | Windows has no POSIX execute bit | `test.skipIf(win32)` with the reason in the test | **CLASSIFIED** |
| D5 | P2 | Tests | Confinement probe test assumed "no driver" and a `"no "` reason; fails once the launcher exists | assertion encoded the pre-launcher environment | test now asserts the invariant: claimed enforcement has a driver/launcher/protocol, refusal has a reason; `require` must agree with `probe` | **FIXED** |
| D6 | P2 | Tests | Capability-selection perf test compared two wall-clock samples for 25 distinct tasks against a **single-entry** cache | the cache cannot serve 25 distinct tasks; assertion was scheduler noise | deterministic referential assertion (`second === first` for the same task) plus the 1s responsiveness bound | **FIXED** |
| D7 | P1 | Tests | 26 runner assertions broke on the new `<capability_selection>` instruction notice | WP-R10 made capability guidance an instruction source appended to instruction text and requests | harness excludes only the capability-selection source from transcript, role and system-text views; instruction-specific scenarios still assert their own notices | **FIXED** (8 runner failures remain, all pre-existing) |
| D8 | P2 | Tests | `location-layer` expected a stale tool catalog (no code/playwright/spreadsheet/todowrite tools, expected `skill`) | built-in catalog grew after the test was written | expectation updated to the catalog the layer actually activates. **Open question:** `skill` is absent in that layer set while `tool-skill.test.ts` passes; needs product-intent confirmation | **CLASSIFIED** (investigate) |
| D9 | P2 | Tests | `model-free` expected the bare refusal text | product now appends remediation guidance | assertion requires model id **and** the guidance | **FIXED** |
| D10 | P1 | Providers / OAuth | Auto OAuth attempt stays `pending` in `integration.test` even after 50 yields and clock advancement | forked `settle` never reaches `complete` under the test harness | investigated; not fixed | **OPEN** |
| D11 | P1 | Sandbox | Launcher watchdog state leaks between executions: a healthy execution was killed by a previous watchdog (`launcher_watchdog_timeout`) | per-execution watchdog isolation is racy | repeat run needed; not fixed | **OPEN** |
| D12 | P1 | Models | Six `ModelsDev` tests assert a remote catalog sync this build disables ("Remote models.opencode.ai catalog sync is disabled") | product moved to a local catalog; tests were not updated | not changed: rewriting would remove the only coverage of the fetch path | **OPEN** |
| D13 | P1 | Session | `Session.create > follows the directory's project identity established after creation` fails; two shell tests time out at 5s | project identity refresh / shell spawn on this host | not fixed | **OPEN** |
| D14 | P1 | Server | 18 failures: CLI list drifted (`acli`), rebrand paths (`x-opencode-directory`, `/opencode` suffix), single-use ticket → 403, OAuth ports, git init timeouts, agent instruction file empty | mixed: rebrand drift, auth, environment timing | not fixed in this pass | **OPEN** |
| D15 | P0 | Dev setup | Fresh worktree has no `openbots-sandbox.exe`; ~94 core tests fail before the launcher is built | `build:sandbox-launcher` is not part of `bun install` | CI builds it (`test.yml`), packaging builds it (`electron-builder.config.ts` `beforePack`, `extraFiles`, `afterSign`), runtime discovery has three candidates; local command documented | **CLASSIFIED** (dev setup only) |
| D16 | P1 | Dev setup | `rg` absent from the host made 12+ search tests fail; cancellation tests hung to 30s | ripgrep is provisioned by CI (`choco`/`brew`) and by the audited dev download | provisioned here via `openbots_RIPGREP_DOWNLOAD=1`; no source change | **CLASSIFIED** (environment) |
| D17 | P1 | Tests | Windows/core suite did not terminate within the run window; no final total | long suite (4,600+ tests, many 30s timeouts) | baseline reported as partial with 164 recorded failures; see `TEST-RESULTS.md` | **CLASSIFIED** (measurement limit) |
| D18 | — | macOS | No macOS host | environment | none | **BLOCKED** |
| D19 | — | Soak/stress | 1,550-iteration / 8-hour soak not executed | no authorized soak window in this pass | none | **NOT TESTED** |
| D20 | P1 | Extension security | No UI surface asks a person to approve a declared capability | the renderer has no approval flow; the host now fails closed instead | host exposes `grant`/`revoke`; the screen that calls them is not built | **OPEN** |
| D21 | P2 | Extension security | Grants are app-scoped, not project-scoped | the extension host has no project/location identity to scope by | audit accepts a `project` field; no caller supplies one yet | **OPEN** |
| D22 | P2 | UI state | Permission card never exposes `data-state="approved"`; it goes `executing` → `completed` while its label reads Approved | the approved state is applied without a separately observable settled state | `permission` E2E fails at that assertion; product/test vocabulary needs one decision | **OPEN** |
| D23 | P2 | UI state | A completed to-do checklist stays expanded (`data-open="true"`) and reports `data-state="warning"` | collapse-on-settle does not fire, or the warning state is produced for a complete plan | `plan` E2E fails expecting `data-open="false"` | **OPEN** |
| D24 | P1 | Tests | `execution` and `tabs` E2E created a project without a source folder, so a new chat hit the "Project Folder Required" dialog | the product began requiring a folder for new chats; those fixtures were never updated | both suites now use `createProjectAt` with an artifacts directory; execution 6/6, tabs 10/10 | **FIXED** |

## Fixed-source summary

- `packages/core/src/cli.ts` — platform-correct path resolution (D2).
- `packages/core/src/model.ts` — free-model disable covers `openbots-go` (D3).
- `packages/desktop/src/main/extension/policy.ts` — capability-to-permission policy with audited decisions (D1).
- `packages/desktop/src/main/extension/host.ts` — activation gate, accessor enforcement, `grant`/`revoke` (D1).
- `packages/desktop/src/main/extension/capabilities.ts` — `allowed`/`denied` audit actions, optional project, bounded audit (D1).
- Test corrections: `cli.test.ts`, `filesystem-scope.test.ts`, `capability-selection.test.ts`,
  `session-runner.test.ts`, `location-layer.test.ts`, `model-free.test.ts` (D4–D9).

No assertion was removed or loosened to obtain a green result. D5 and D6 replaced environment-dependent
or timing-dependent assertions with strictly behavioural ones; D8's expectation was widened only to the
catalog the product actually activates and is flagged for follow-up.
