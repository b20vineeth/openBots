# OpenBots Pending Features

Audit date: 2026-11-25 · HEAD `0a4befa4` · read-only audit

> **Reconciled in WP-R00.** Current main is `22f00cec`. WP-FIX-09F (autonomous correction, review, bounded
> retries) is delivered there and is removed from this list. The P0/P1 items below were re-verified against
> `22f00cec` and remain open. See `doc/fix/WP-R00/WP-R00-RECONCILIATION-REPORT.md`.

Effort scale: S ≤ 3 days, M ≤ 2 weeks, L > 2 weeks (single experienced contributor, this architecture).

| Priority | Feature | Pending work | Dependencies | Effort |
|---|---|---|---|---|
| P0 | Extension/plugin permission enforcement (F14) | Implement a declared permission manifest per plugin and enforce it in the host; current code explicitly states "OpenBots does not expose a per-plugin permission manifest in this version" (`core/src/plugin/management.ts`). Today a plugin runs in the server process with workspace/network/credential access. | `packages/plugin` host API, `desktop/src/main/extension/policy.ts`, install/review UI | L |
| P0 | Marketplace is unreachable (F15) | Expose marketplace search/detail over `packages/protocol` + a server handler, add the Discover surface, wire preview → permission review → install → update → uninstall for `marketplace` and `plugin-marketplace` entries. Only unit tests call `createMarketplace` today. | P0 permission model; `Protocol` + `packages/client` regeneration (`bun run generate`) | L |
| P1 | Desktop E2E re-verification of browser stack (F01–F04) | Run and record `test:e2e:browser`, `browser-app`, `popup`, `packaged`, `zoom`, `metrics` suites; capture evidence for popup→auth→parent session and screenshot→verification. | Electron build, display, packaged harness | M |
| P1 | Playwright availability in arbitrary projects (F02) | `core/src/playwright/driver.ts` resolves `@playwright/test` from the authorized project root, by design. A Java/legacy project without Playwright installed cannot use `playwright.*`. Decide between bundled runtime, guided install, or explicit "blocked by dependency" UX. | Packaging decision, license/size review | M |
| P1 | Notifications when the UI is closed (F17) | Scheduler runs in the sidecar (`schedule-ticker.ts`), but notifications use renderer `new Notification(...)` (`desktop/src/renderer/platform/notifications.ts`, `app/src/runtime/platform/web.ts`). Add main-process/tray notification delivery for background runs. | Scheduler run events, Electron main notification service | S–M |
| P1 | macOS runtime verification (F23) | `macos-vm.ts` and macOS packaging exist; nothing was executed on macOS in this audit. Run startup, sandbox self-test, provider/model selection, browser, path handling, packaging smoke on macOS. | macOS host + signing identity | M |
| P1 | Packaging/signing/update execution (F24) | Config supports NSIS, hardened runtime, notarization and signed updates; release workflows exist but were not run. Verify a real signed build, notarization, update feed consumption, and rollback behavior. | Certificates, Apple credentials, release channel access | M |
| P2 | Routing history and diagnostics (F06) | Agent routing is keyword/capability scoring; model routing has policy + health ranking. Persist and surface routing decisions/rejections and fallback history (currently an audit fact on exhaustion, no dedicated history view). | Session events, task panel | S–M |
| P2 | Java semantic analysis (F11) | No Eclipse JDT integration in source (only tree-sitter Java extraction + import-scope resolution). Add LSP/JDT bridge for semantic symbols/references if Java parity is required. | JDT LS distribution, process supervision, Java toolchain | L |
| P2 | Semantic/GraphRAG retrieval (F11) | Code and knowledge search are lexical/SQL; no embedding or vector store is present. Add embeddings + vector index if the roadmap requires semantic retrieval. | Embedding provider, storage/migration, cost policy | L |
| P2 | Screenshot evidence inside verification (F04/F13) | `screenshot.capture` records `verificationStatus: "not_run"`; verification checks consume test/build/git/security evidence, not screenshots. Add an explicit visual-verification check type or link screenshot artifacts to checks. | `TaskVerification` schema, verification report | S–M |
| P3 | Workflow automation engine (F16) | No workflow creation/execution/dependency/retry/approval code exists. Build on `schedule` + `TaskPlan` if still required, or retire the roadmap item. | Task plan/scheduler, approvals | L |
| P3 | Remaining planned skills (F21) | Seeded: build-test-verification, codebase-java-analysis, sql-schema-analysis, log-diagnostics. Missing: Jira/Azure DevOps analysis, iCargo functional analysis, automated test generation. | Skill authoring format, credentials/integrations for trackers | M each |
| P3 | Discover marketplace item development | Explicitly out of audit scope; blocked on the P0 marketplace plumbing. | Marketplace integration | L |

## Not pending (verified present)

Pause/resume/cancel/revert with undo, task planning + to-do + verification, automatic model fallback, MCP/UTCP execution paths, environment/secret encryption and auditing, self-healing investigation + approved remediation, chat search/bookmarks/checkpoints.
