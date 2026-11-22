# Gate Closure Report — P0 security and runtime acceptance

Date: 2026-11-22
Repository: `b20vineeth/openBots`
Worktree: `.worktrees/OB-p0-closure`
Branch: `fix/OB-p0-gate-closure`, based on `origin/main` `f2f13afc`
Host: Windows 11 x64, Bun 1.4.4, Python 3.14.3
Platform acceptance: **Windows partially verified, macOS NOT TESTED**

## Decision

**No gate is marked complete in this pass.** The script-authorization corrections from
PR #131 are present on `main` and their unit-level gates pass. The mandatory desktop and
runtime-security scenarios cannot execute on this host because Windows Smart App Control
refuses to start the unsigned AppContainer launcher. Executions fail closed, which is the
correct security behaviour, but it leaves Gate 2 and Phase B unverified.

One independent correction was implemented and tested: crash-recovery ownership now
detects a reused PID instead of treating any live process with the recorded PID as the
owner (`packages/core/src/script/store.ts`).

## Repository identity and already-merged work

| Fact | Evidence |
| --- | --- |
| `origin/main` is `f2f13afc` (PR #135 merged) | `git fetch origin`, `git log origin/main --oneline -6` |
| Script authorization is merged, not reverted | `da534535` = merge of PR #131; `4eeec549` = merge commit |
| Permission-card render fix is in `main` | `packages/session-ui/src/tools/tool-renderer.tsx`; `doc/p0/P0-CONSOLIDATED-STATUS.md` |
| Script classification is in `main` | `packages/core/src/permission/critical.ts` (`script_execute`, structured script metadata) and `risk.ts` (`assessScript` floors at high, never savable) |
| Transactional drive allocation is merged | PR #133; `packages/core/src/shell/drive.ts` |
| Unrelated worktree and untracked files were preserved | Main checkout stays on `fix/OB-project-folder-icons`; all work in `.worktrees/OB-p0-closure` |

## Blocking host condition (new, precise)

```
HKLM\SYSTEM\CurrentControlSet\Control\CI\Policy\VerifiedAndReputablePolicyState = 1
```

Smart App Control is enabled. Windows refuses to start the repository's unsigned
`openbots-sandbox.exe`:

```
$ ./packages/core/native/windows-sandbox/bin/openbots-sandbox.exe --version
bash: .../openbots-sandbox.exe: Permission denied
EXIT=126
```

The product detects this and refuses to run the command instead of falling back:

```
An agent-controlled command runs only inside verified confinement.
No verified confinement driver is available: the AppContainer launcher is not verified:
launcher_blocked. The command was refused rather than run unrestricted.
```

`launcher_missing` appeared first because this worktree had not built the launcher; after
`bun run --cwd packages/core build:sandbox-launcher` it became `launcher_blocked`. Both
states are refusals, so no script ran in either case.

This blocks, on this host: `SCRIPT-DESKTOP-*`, `SCRIPT-RECOVERY-A/B`, the live Python
suite, filesystem/network containment runs, native-launcher acceptance and any desktop
screenshot capture of a script execution. It cannot be corrected in the repository:
satisfying SAC needs a signed launcher, and disabling SAC would weaken operating-system
security, which this task forbids.

## Acceptance matrix

Status vocabulary: **VERIFIED** (command and result in this pass or in a cited report on
this commit lineage), **IMPLEMENTED** (source present, not verified in this pass),
**BLOCKED** (host/infrastructure), **NOT TESTED**.

| Gate / requirement | Implementation | Verification this pass | Status |
| --- | --- | --- | --- |
| Gate 0 repository audit | `doc/p0/CONSOLIDATED-DEFECT-TRACKER.md` | Branch, base and merge history re-checked | **VERIFIED** |
| Gate 1 namespace migration | Migrated namespaces and legacy read paths | Desktop migration scenarios need Electron; blocked | **IMPLEMENTED / BLOCKED** |
| Gate 1 first start, consent, restore, refusal, interrupted/concurrent migration | `doc/p0/NAMESPACE-MIGRATION.md`, `GATE1-UPGRADE-SAFETY.md` | Not re-run | **NOT TESTED (this pass)** |
| Gate 2 transactional drive allocation | `shell/drive.ts` intent → map → verify → ledger → lock | `sandbox-drive` unit suite previously 20 pass; not re-run this pass | **IMPLEMENTED** |
| Gate 2 exhausted pool handling | Fail-closed allocator; no unowned removal | `subst` = 14 mappings, ledger `[]`; integration cases remain blocked | **BLOCKED** |
| Gate 2 sandbox capability availability | `sandbox/launch.ts` refusal messages; no unrestricted fallback | Observed at runtime: `launcher_blocked`, command refused | **VERIFIED (refusal path)** |
| Gate 2 filesystem containment | Sandbox grants + junction tests | Live execution blocked | **BLOCKED** |
| Gate 2 network containment | Listener-based denial test | Live execution blocked | **BLOCKED** |
| Gate 2 native launcher integrity/protocol | Manifest hash, source digest, protocol 2, self-test | Launcher built (`sha256 a8df757d…`), then refused by OS policy | **IMPLEMENTED / BLOCKED** |
| Phase B script approval classification | Structured `script_execute` classification, high-risk floor, `save: []` | `permission-risk.test.ts` + `script-store.test.ts`: 22 pass | **VERIFIED (unit)** |
| Phase B permission request rendering | `Show when={slot}` fix in `tool-renderer.tsx` | Previously SCRIPT-DESKTOP-H passed; not re-run (blocked) | **IMPLEMENTED / BLOCKED** |
| Phase B approval binding | Hash, args, workdir, runtime, timeout, retention, grants, credentials in `metadata.script` | Code inspection; live run blocked | **IMPLEMENTED** |
| Phase B denial / mutation / credential revocation | Tool tests | Live suite blocked (`undefined.outputFile` baseline) | **BLOCKED** |
| Phase B cancellation semantics | Tool returns `cancelled` when its job is cancelled; a user Stop still interrupts the turn | Desktop SCRIPT-DESKTOP-D not run | **IMPLEMENTED / NOT ACCEPTED** |
| Phase B post-crash recovery | Restart terminalizes interrupted scripts; `ScriptStore.sweep` reclaims dead owners | SCRIPT-RECOVERY-A reproduction stopped at launcher refusal, before a script could start | **BLOCKED** |
| Phase B recovery ownership on PID reuse | **Corrected this pass** (below) | `script-store.test.ts` 12 pass (3 new cases) | **VERIFIED (unit)** |
| Phase B execution evidence (File Activity, replay, screenshots) | Tool metadata carries `files`, execution id, verification `not_run` | Desktop surfaces need Electron; blocked | **BLOCKED** |
| Windows actual verification | — | Refusal path only; no successful confined run on this host | **PARTIAL** |
| macOS | — | No host | **NOT TESTED** |
| GitHub Actions | Workflows unchanged | Hosted jobs have no runner / billing block (pre-existing) | **BLOCKED (external)** |

## Correction implemented in this pass

**Defect.** `ScriptStore.sweep` reclaimed an execution only when its recorded `hostPid`
was dead. PIDs are reused; after a crash, an unrelated live process with the same PID made
the abandoned execution look owned, so its staging directory and evidence survived for the
whole retention window. The recovery guarantee depended on an assumption the OS does not
make.

**Correction** (`packages/core/src/script/store.ts`):

- The owner's recorded `startedAt` (staging time) is compared with the OS-reported start
  time of the live process (`ProcessIdentity.startTime`, cached per sweep).
- A process that started more than five seconds after staging cannot be the stager, so the
  execution is reclaimed.
- An unreadable start time keeps the record: an unknown process is not evidence of
  abandonment. No execution is ever removed by directory name or age alone.
- The default liveness probe now uses `ProcessIdentity.alive`, which treats `EPERM` as
  alive.

Tests added to `packages/core/test/script-store.test.ts`:

- a live-but-reused PID is reclaimed;
- a live process that started before staging is kept;
- an unknown OS start time is kept.

```
$ bun test --conditions=solid test/script-store.test.ts   # packages/core
12 pass, 0 fail, 24 expect() calls
$ bun typecheck
No type errors in 2,129 files across 2 projects
```

## Verification commands actually run

| Command | Result | Exit |
| --- | --- | --- |
| `bun install --frozen-lockfile` | 2,163 packages, 52.1 s | 0 |
| `bun run build` (`packages/desktop`) | built `out/main/index.js` | 0 |
| `bun run --cwd packages/core build:sandbox-launcher` | launcher + manifest `a8df757d…` | 0 |
| `bunx playwright test --config e2e/script-recovery/playwright.config.ts -g SCRIPT-RECOVERY-A` | failed after 4.4 m; script refused `launcher_missing` | 1 |
| same after building the launcher | script refused `launcher_blocked`; no heartbeat | 1 |
| `./openbots-sandbox.exe --version` | `Permission denied` (exit 126) | 126 |
| `bun test … permission-risk.test.ts script-store.test.ts` | 22 pass, 0 fail | 0 |
| `bun test … tool-script-execute.test.ts -t approval` | 1 pass, 3 fail; live baselines refused by the launcher | 1 |
| `bun typecheck` (core, after the correction) | 2,129 files, 0 errors | 0 |

The live failures are not product assertions failing: the suite's baseline script cannot
start, so `output(baseline)` is undefined (`tool-script-execute.test.ts:732`).

## Gate 2 drive-pool evidence

`subst` currently reports exactly the fourteen mappings named in the brief:

```
M: N: O: P: Q: R: S: T: U: V:  -> D:\
W: X: Y: Z:                    -> %TEMP%\openbots-core-test-*
```

`%TEMP%\openbots-sandbox-drives.json` is `[]`. With no ledger entry, none of the fourteen
mappings can be positively identified as OpenBots-owned and abandoned, so none was removed.
The ten root mappings are indistinguishable from a user's `subst D:\ M:`; the four temp
mappings belong to old test trees that no live process's ledger claims. Removing them would
violate the ownership rule in the brief. The pool stays exhausted, and the allocator's
fail-closed path is the correct behaviour until a person removes mappings they own.

## Remaining blockers

1. **Smart App Control blocks the unsigned launcher** — desktop, recovery, containment,
   network, approval and evidence scenarios cannot run on this host. Resolution: use a host
   with SAC disabled or a signed release launcher; neither is a repository change.
2. **Drive pool exhausted** — 14 unowned mappings; not removed by design.
3. **GitHub Actions** — no hosted runner; required checks cannot be produced locally.
4. **macOS** — NOT TESTED.
5. **Cancellation presentation** — the tool-level `cancelled` result exists, but a user
   Stop interrupts the turn before it can be recorded; making it a first-class tool status
   is a schema/UI change that was not attempted without a way to run the desktop acceptance.

## Gate decisions

- **Gate 0: accepted** (audit facts re-verified).
- **Gate 1: not accepted** — implementation exists, desktop scenarios were not re-run.
- **Gate 2: not accepted** — refusal path and allocator code verified; confinement,
  containment, network, launcher and concurrency acceptance blocked.
- **Phase B: not accepted** — classification and recovery ownership are verified at unit
  level; approval rendering, denial, mutation, cancellation, crash re-execution and
  execution evidence require the blocked desktop host.
