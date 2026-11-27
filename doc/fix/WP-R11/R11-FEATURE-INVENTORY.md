# WP-R11 — consolidated feature inventory

Baseline: `origin/main@8e73db49` (PR #196 merged; WP-R00 reconciled `22f00cec` and `9c1add58` below it).
Integration branch: `fix/OB-wp-r00-stability-closure` (stability closure, 2026-11-25).
Platform: Windows 11 x64. macOS: **BLOCKED** (no host).
Production Electron evidence for the 2026-11-25 rows: 29/29 across scheduler, lifecycle, queue, plan, sandbox and
browser-app suites; see `doc/fix/WP-R00/WP-R00-VERIFICATION.md`.
Historical note: the `9c1add58` rows below were produced before PRs #187–#195 landed. Where WP-R00 re-measured a
row, the newer result replaces the older text and the reconciliation report carries the delta
(`doc/fix/WP-R00/WP-R00-RECONCILIATION-REPORT.md`).

Status meanings: `VERIFIED` has executed evidence from the named suite or production flow; `PARTIAL` has some
implemented and executed surface but a required path is unverified; `IMPLEMENTED BUT NOT VERIFIED` has source
only; `BLOCKED` has a named external or platform dependency; `NOT IMPLEMENTED` / `DEFERRED` are P1 gaps.

The request lists 57 rows but the supplied table contains 58; this inventory keeps all 58 so nothing is dropped.

| # | Feature area | Priority | Implementation | Integration | Windows | macOS | Final status |
|---|---|---|---|---|---|---|---|
| 1 | Application Startup | P0 | Main + R11 | Yes | Lifecycle 2/2, scheduler 2/2 (titlebar after service elect, 2026-11-25) | BLOCKED | VERIFIED (Windows production) |
| 2 | Project Management | P0 | Main | Yes | Create/open/switch in E2E | BLOCKED | PARTIAL |
| 3 | Workspace Security | P0 | Main | Yes | Folder-required dialog; no traversal suite | BLOCKED | PARTIAL |
| 4 | Chat Management | P0 | Main | Yes | Quote suite; long-chat not measured | BLOCKED | PARTIAL |
| 5 | Advanced Chat Navigation (OB-33) | P0 | Main | Yes | 9/15 quote tests pass; E2E-05 fails | BLOCKED | PARTIAL / FAILED scenario |
| 6 | Provider Management | P0 | Main | Yes | Fixture provider only | BLOCKED | IMPLEMENTED BUT NOT VERIFIED |
| 7 | Model Selector | P0 | Main | Yes | Fixture model label observed | BLOCKED | IMPLEMENTED BUT NOT VERIFIED |
| 8 | Multi-Agent Runtime | P0 | PR #173 merged | Yes | No production E2E | BLOCKED | PARTIAL |
| 9 | Agent Management | P0 | PR #173 merged | Yes | No production E2E | BLOCKED | PARTIAL |
| 10 | Automatic To-Do | P0 | WP-R07 + PR #174 | Yes | Plan suite 10/10 | BLOCKED | VERIFIED (Windows production) |
| 11 | Task Lifecycle | P0 | WP-R07 + PR #174 | Yes | Plan suite 10/10 | BLOCKED | VERIFIED (Windows production) |
| 12 | Conversation Queue | P0 | WP-R07 + PR #174 | Yes | Queue suite 6/6 in the production app (FIFO, edit/remove, hold after stop, restart restore, per-conversation) | BLOCKED | VERIFIED (Windows production) |
| 13 | Checkpoints | P0 | WP-R07 | Yes | `session-checkpoint-transport` and replay suites pass; no production recovery E2E | BLOCKED | PARTIAL |
| 14 | Selective Revert | P0 | WP-R07 | Yes | `session-revert` suite passes; no production revert E2E | BLOCKED | PARTIAL |
| 15 | Undo Revert | P0 | WP-R07 | Yes | `session-revert` suite covers undo; no production E2E | BLOCKED | PARTIAL |
| 16 | File Activity | P0 | Main + PR #174 | Yes | File Activity 5/5 | BLOCKED | VERIFIED (Windows production) |
| 17 | Secure Extension Runtime | P0 | PR #171; re-measured 2026-11-25 | Yes | Desktop extension suites 150/150 including AppContainer bundle isolation (`runtime/runtime.test.ts`) | BLOCKED | PARTIAL (isolation verified on Windows; renderer/permissions surface unverified) |
| 18 | Common Services SDK | P0 | PR #171 / WP-R08 | Yes | SDK unit surface only | BLOCKED | PARTIAL |
| 19 | Extension Permissions | P0 | PR #171 | Yes | Settings boundary screen only | BLOCKED | BLOCKED |
| 20 | Extension Renderer | P0 | PR #171 | Yes | Installed renderer unsupported | BLOCKED | BLOCKED |
| 21 | OB-ENV | P0 | Main | Yes | Unit environment tests only | BLOCKED | PARTIAL |
| 22 | Skills Management | P0 | PR #175 merged | Yes | Scheduler/skill export tests | BLOCKED | PARTIAL |
| 23 | MCP | P0 | Main | Yes | Fixture/unit only | BLOCKED | PARTIAL |
| 24 | UTCP | P0 | Main | Yes | Fixture/unit only | BLOCKED | PARTIAL |
| 25 | Automatic Tool Discovery | P0 | Main | Yes | Tool inventory 57 tools | BLOCKED | PARTIAL |
| 26 | Discover Infrastructure | P0 | Main | Yes | No production catalog run | BLOCKED | PARTIAL |
| 27 | Browser Automation | P0 | PR #172 + #171 | Yes | Browser-app 4/4, plugin-browser 92 | BLOCKED | VERIFIED (Windows production) |
| 28 | Browser Popups and Tabs | P0 | PR #172 | Yes | Browser-app popup/tab test | BLOCKED | VERIFIED (Windows production) |
| 29 | Browser Screenshots | P0 | PR #172 | Yes | Browser-app screenshot test | BLOCKED | VERIFIED (Windows production) |
| 30 | Application Screenshots | P0 | PR #171 | Yes | Not exercised for Electron window | BLOCKED | PARTIAL |
| 31 | Scheduler | P0 | PR #176 merged; production E2E recovered in WP-R00 | Yes | Scheduler model 13/13; `packages/desktop/e2e/scheduler/` restores the server-ticker proof that #184 never merged to `main` | BLOCKED | PARTIAL (execution proven in the app; closed-desktop execution still unproven) |
| 32 | Background Execution | P0 | PR #176 | Yes | Closed-app execution not run | BLOCKED | BLOCKED |
| 33 | Notifications | P0 | Main | Yes | Not exercised | BLOCKED | IMPLEMENTED BUT NOT VERIFIED |
| 34 | Workflow Automation | P0 | Main | Yes | Not exercised end-to-end | BLOCKED | PARTIAL |
| 35 | AI Self-Review (OB-70) | P0 | Main; WP-FIX-09F delivered (`ca6db891`) | Yes | `session/review.ts` graded findings + completion gate (unit); not surfaced in the panels yet | BLOCKED | PARTIAL |
| 36 | Build and Test Verification | P0 | Main; WP-FIX-09F | Yes | WP-FIX-04: launcher built; `build_verify` ran a real build in the production app (`SANDBOX-E2E-D`). WP-FIX-09F adds Maven/Gradle module and test targeting plus Spring Boot detection (unit fixtures only; no JDK project built) | BLOCKED | PARTIAL (Windows; Java/Spring fixtures not run) |
| 37 | Autonomous Error Investigation (OB-74) | P0 | PR #177 merged; WP-FIX-09F | Yes | Log analysis unit; WP-FIX-09F adds stable failure fingerprints, attempt ledger and bounded stop reasons (unit) | BLOCKED | PARTIAL |
| 38 | Code Intelligence | P0 | PR #178 merged | Yes | Code index/references unit | BLOCKED | PARTIAL |
| 39 | Java Semantic Analysis | P0 | PR #178 | Yes | JDT LS not exercised | BLOCKED | BLOCKED |
| 40 | Knowledge Base | P0 | PR #179 merged | Yes | Context orchestrator unit | BLOCKED | PARTIAL |
| 41 | Automatic Context Retrieval | P0 | PR #179 | Yes | Runner fixtures only | BLOCKED | PARTIAL |
| 42 | Context7 | P0 | Main | Yes | Not exercised | BLOCKED | IMPLEMENTED BUT NOT VERIFIED |
| 43 | Conversation Memory | P0 | Main/PR #179 | Yes | Not exercised | BLOCKED | PARTIAL |
| 44 | Document Intelligence | P0 | PR #180 merged | Yes | DOCX/PDF unit tests | BLOCKED | PARTIAL |
| 45 | Artifact Generation | P0 | PR #180 | Yes | No production export run | BLOCKED | PARTIAL |
| 46 | Mermaid | P0 | Main | Yes | Renderer present; no artifact E2E | BLOCKED | PARTIAL |
| 47 | Apache ECharts | P0 | Main | Yes | Renderer present; no artifact E2E | BLOCKED | PARTIAL |
| 48 | Onboarding | P0 | Main | Yes | Not re-run in this pass | BLOCKED | IMPLEMENTED BUT NOT VERIFIED |
| 49 | Security Sandbox (OB-40) | P0 | Main; re-measured 2026-11-25 | Yes | Launcher present; AppContainer bundle-isolation test passes and the production sandbox suite is 5/5 (Windows). macOS driver unverified | BLOCKED | PARTIAL (Windows only) |
| 50 | Application Reliability | P0 | Main + PR #176 | Yes | Lifecycle crash/quit only | BLOCKED | PARTIAL |
| 51 | Performance | P0 | Main | Yes | No benchmark suite run | BLOCKED | NOT MEASURED |
| 52 | Storage Management | P0 | Main | Yes | Audit measured; cleanup not added | BLOCKED | PARTIAL |
| 53 | Semantic Search | P1 | None | No | — | — | NOT IMPLEMENTED |
| 54 | GraphRAG | P1 | None | No | — | — | NOT IMPLEMENTED |
| 55 | OCR | P1 | None | No | — | — | NOT IMPLEMENTED |
| 56 | Voice Interaction | P1 | Partial surfaces | Yes | Not exercised | BLOCKED | DEFERRED |
| 57 | Agent Task Replay | P1 | Partial | Yes | Not exercised | BLOCKED | DEFERRED |
| 58 | Production Electron E2E | P0 | This pass | Yes | 6 suites green — 29/29 (scheduler 2, lifecycle 2, queue 6, plan 10, sandbox 5, browser-app 4); quote fails | BLOCKED | PARTIAL |

## Source and evidence references

- Startup/lifecycle: `packages/desktop/e2e/lifecycle/` — 2/2.
- Settings/extension boundary: `packages/desktop/e2e/settings/` — 7/7.
- Plan/TODO/queue restart: `packages/desktop/e2e/plan/` — 10/10.
- File Activity: `packages/desktop/e2e/file-activity/` — 5/5.
- Browser automation, popups and screenshots: `packages/desktop/e2e/browser-app/` — 4/4.
- Quote/navigation: `packages/desktop/e2e/quote/` — 9 pass, 1 fail, 5 did not run.
- Application E2E: `packages/app/e2e/` — 314 pass / 235 fail of 549 with 0 unmocked requests (WP-R00A); the
  remainder is expectation drift against the redesigned interface, not missing coverage.
- Component suites: `packages/app/component-tests/` — 148/24; `packages/session-ui/component-tests/` — 153/1.
  Both are only meaningful with the preview-worker cap from D-WP-R00-21, without which they read 106/66 and 110/44.
- Tool inventory: `packages/core/test/location-layer.test.ts`, both expected lists now include `code_log_analyze`.
- Integrated intelligence: `packages/core/src/context-orchestrator.ts`, `packages/core/src/document/*`,
  `packages/core/src/tool/plugin/document.ts`, `packages/plugin-browser/src/tools.ts`.

**MP-WP04D note (2026-11-26).** Rows 17–20 keep their status. What changed is the authority behind plugin
installation and activation: options are validated against the API shape before an approval is requested
(`packages/app/src/settings/extensions/plugin-options.ts`), and a package or folder — whether installed
through the dialog, added by hand to a configuration document, or dropped into a `plugin/`/`plugins/`
directory — does not run until `ExtensionApproval` holds a consumed record for its target
(`packages/core/src/plugin/supervisor.ts`, `packages/core/test/plugin/activation-authorization.test.ts`).
Process isolation and package trust remain MP-WP05, so rows 17–20 are not promoted by this note.

Rows marked PARTIAL or IMPLEMENTED BUT NOT VERIFIED are not release evidence; they require the named production
flow before they can be promoted.

**MP-WP05A note (2026-11-26).** Rows 17-20 are unchanged and **not promoted**. The process foundation
landed and is verified on Windows: the AppContainer launcher builds, verifies (`enforced: true`) and now
hosts a long-running confined worker over a relay (`test/sandbox-stream.test.ts`, `test/sandbox-channel.test.ts`).
What did not land is the isolated plugin worker and capability broker (MP-WP05B), so activation refuses
every external plugin with the isolated-worker reason. Row 49 keeps its PARTIAL status: Windows streaming
is verified, macOS is **NOT TESTED**.

**MP-WP05 note (2026-11-26).** Rows 17-20 are unchanged and **not promoted**. External plugins no longer
execute at all: activation refuses an authorized plugin when no verified driver can host its process
(`SandboxGateway.plugin`, `PluginSupervisor`), because every shipped driver reports `streaming: false`.
That is a fail-closed refusal, not isolation; the runtime, capability broker and resource limits remain
open (`doc/fix/WP-R11/MP-WP05-REPORT.md`).

## MP-WP05A-RC (2026-11-27)

Verified: Windows streaming sandbox (AppContainer + job object), verified-launcher readiness contract,
owned launcher build lock, blocked/unblocked gate status contract, external plugins fail-closed, PowerShell
5.1 and 7 shell execution (77/0 each), recorded provider suites (1371/0). Not tested: macOS streaming.
**MP-WP05A closure note (2026-11-27).** Rows 17-20 stay unpromoted. The client contract that the
desktop uses to answer extension approvals is now consistent: the generated group is `extension` (not
`server.extension`), and `namespaceMigration`/`catalog` likewise lost their internal `server.` prefix. The
approval boundary is unchanged — location middleware, `acting()` on reads, `acting()` plus `approving()`
on decisions — so a device or automation credential still cannot answer an approval. Row 49 keeps PARTIAL:
Windows confinement, streaming and the blocked-path gate are verified; macOS is **NOT TESTED**. Row 18's
SDK surface is now reproducible: `bun run generate` is deterministic and the client suite is 245 pass, 4
skip, 0 fail.
## Verification gate repair (2026-11-27, `fix/OB-verification-gate`)

All 21 CLI failures are fixed. Twenty were one production defect: `9b1c123c` replaced the release request
with an unconditional failure instead of pointing it at the update Worker this repository ships, which made
every package-manager and installer upgrade path unreachable; `release()` now calls
`/api/<channel>/<artifact>/<distribution>` again (33 pass, 0 fail). The twenty-first was a stale web-UI
test still expecting pairing links to mint a cookie after `WP-17-ISO3-02A` disabled them.

Ripgrep: the core test harness isolated `HOME`, hiding the verified cache production resolves, so 28 tests
reported ripgrep unavailable while the gate's own search step passed; the harness now supplies that cache
entry through the runtime's explicit-path seam (75 pass). The verification runner killed only its direct
child, leaving `bun test` trees running for 20+ minutes after interrupted gates, which is what produced the
earlier "contention" failures in unrelated packages; it now stops every descendant it started.

The gate is still red: a full sequential run failed `@openbots/core` with 148 failures in 9054 tests, 53 of them tracing to the standalone catalog decision (`ModelsDev.fetchApi` refuses any request without an
explicit URL) and the rest to this host's missing `python3`, unpinned Playwright browsers, and Linux-only
confinement suites; security had one 3-second timeout in `tool-shell`. Turbo's cached `core#test` result had
been hiding that suite. MP-WP05A stays PARTIAL, macOS stays NOT TESTED, and no assertion was weakened to
reach a green count.
