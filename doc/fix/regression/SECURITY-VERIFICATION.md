# WP-R11 Security Verification

Candidate `6810d830`, branch `fix/OB-r11-closure`, host Windows 11 10.0.26300. Only checks actually
executed are marked VERIFIED; everything else is NOT TESTED or BLOCKED.

## 1. Executed checks

| Control | Evidence | Result |
| --- | --- | --- |
| Project-scoped search cannot reach a foreign folder | `packages/core`: `bun test test/project-folders-security.test.ts` (part of 51 pass across two files) — "14. a project-wide search cannot reach a foreign folder" | **VERIFIED (test)** |
| Folder removed from disk does not fail a project-wide search | same suite, case 20 | **VERIFIED (test)** |
| Protected credential directory refused even inside an approved root | `packages/core`: `bun test test/filesystem-scope.test.ts` — "refuses a protected credential directory even inside an approved root" | **VERIFIED (test)** |
| No scope ⇒ deny; unknown capability ⇒ deny | same suite — "refuses an operation with no scope at all", "refuses a capability this build does not recognize" | **VERIFIED (test)** |
| Confinement fail-closed | same suite — `require` succeeds **only** when `probe()` reports `enforced`; refusal carries a reason | **VERIFIED (test)** |
| Launcher integrity | `bun run build:sandbox-launcher` → manifest + SHA-256 written beside the binary; driver verifies hash before claiming confinement | **VERIFIED (build output)** |
| Extension capability denial | `packages/desktop`: `bun test src/main/extension` → 69 pass, including `Denied` for undeclared/ungranted permissions, revocation, cross-extension isolation, malformed journal ⇒ no grants | **VERIFIED (unit)** |
| Cancellation propagation to child processes | `packages/core`: `test/ripgrep.test.ts` → 20 pass, including "cancels while results are streaming", "releases children acquired during startup", "leaves no unhandled rejection after a cancellation" | **VERIFIED (tool level)** |
| Application crash does not leave a backend or profile behind | `packages/desktop`: real Electron `test:e2e:lifecycle` → "a crashed application still ends its process, backend and profile" | **VERIFIED (Electron)** |

## 2. Confirmatory negative findings

- **Extension capability escalation is currently possible (P0).** `packages/desktop/src/main/extension/capabilities.ts`
  is imported by no non-test module:

  ```
  $ grep -rln 'from "./capabilities|Capabilities.grant|Capabilities.assert' packages/desktop/src --include=*.ts | grep -v test
  packages/desktop/src/main/extension/capabilities.ts      # the module's own self re-export
  ```

  `manager.install()` writes `{ enabled: true, manifest, revision }` in one transaction and never records an
  approval, and `host.ts` never calls `Capabilities.assert`. A manifest's `permissions` array is therefore
  display metadata. Until enforced, "denies an undeclared capability" holds only for the journal's pure
  functions, not for a running extension.

- **Rollback conflict detection** is not covered by an executed test; `session-revert.test.ts` covers only
  selective paths and rename undo.

## 3. Not tested (no claim)

The following brief requirements were **not executed** in this pass and are not asserted:

- workspace path traversal and symbolic-link escape end to end;
- unauthorized file access through an extension or tool;
- OB-ENV credential isolation and secret redaction;
- script mutation after approval and re-approval;
- network access denial from a real agent workload;
- subprocess restriction matrix beyond the sandbox unit suites;
- prompt-injection resistance at tool boundaries;
- agent delegation permissions;
- browser session isolation and managed popups;
- UI-level enforcement for any of the above.

## 4. Release impact

One confirmed P0 boundary failure (D1, extension capability enforcement) remains. Under the brief's own
rule — "any confirmed P0 security boundary failure blocks release readiness" — WP-R11 cannot be marked
VERIFIED on security grounds even before the environment gates are considered.
