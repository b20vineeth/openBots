# WP-02 — Offline Ripgrep Packaging and Search Reliability (Implementation Plan)

**Repository:** `D:\app\proj\opencode-dev`
**Branch:** `compact-sidebar`
**HEAD when written:** `64d1b8999771a42a9472e8bd4a45f56a15bb4a32` · **HEAD now (verified 2026-10-27):** `ba76e99c4681cff333685d5d7b92be51fda63e8c`
**Environment:** Windows 11 (x64) · **Target hardware:** 4 GB RAM, no discrete GPU
**Mode:** Planning only. No production code was modified to produce this document.
**Date:** 2026-10-27

---

## 0. Status of this plan (read first)

> **Revised 2026-10-27, after R01 — read this before the sections below.** This document was written
> while the WP-02 change set existed only in the working tree. It is now **landed**: commit
> `ba76e99` on `compact-sidebar` carries the 18 reviewed paths, R02 and R03 are complete, and the one
> known Windows defect recorded in §2.7 is fixed and regression-tested. Statements below that call
> the work uncommitted or the extraction defect live are therefore **historical**, and each is marked
> where it appears. The canonical current status is
> [WP-02-DOCUMENT-CONSISTENCY-REVIEW.md](./WP-02-DOCUMENT-CONSISTENCY-REVIEW.md).

An implementation of WP-02 **exists and is committed** as `ba76e99`
(`fix(ripgrep): bundle verified offline search assets`). It is documented in
[WP-02.md](../evidence/WP-02.md) with recorded runtime evidence for Windows x64.

Therefore this is not a from-scratch plan. Every task below carries a **State**:

| State | Meaning |
| --- | --- |
| **In tree** | Implemented in the working tree, with evidence already recorded |
| **In tree (partial)** | Implemented, but coverage or an edge case is missing |
| **Outstanding** | Not implemented; work required |
| **Decision** | Cannot be scheduled until a product/scope decision is made |

The plan's value is: (a) it records exactly how the current implementation works so it can be reviewed, (b) it isolates what is genuinely still missing, and (c) it stops later work packages from re-implementing something that already exists. **15 tasks**: 9 outstanding (one of them hardware-dependent, one a fix for a defect found in review), 5 that need hardening rather than new work, and 1 that needs a scope decision first. **State after R01/R02/R03:** 2 of the 15 are complete (T1, T10), 12 remain open, and T7 is hardware-blocked; the R-series in the task-numbering table below is the canonical execution list.

### Revision — review pass, 2026-10-27

This plan was reviewed against the repository after it was written. Six corrections were required; the affected sections below are already updated.

| Ref | Class | Correction |
| --- | --- | --- |
| R1 | BLOCKER | The in-tree extractor hands Windows `bsdtar` an **absolute** archive path. HEAD deliberately ran it with `cwd` = temp dir and a **relative** archive name, because bsdtar decodes its arguments in the ANSI code page — a profile path like `C:\Users\用户` reaches it as `C:\Users\??`. T10 now restores that invocation instead of merely testing it. |
| R2 | IMPORTANT | T6's premise was wrong: the binding only carries build-time metadata; the embedded file's **bytes** are verified only inside `install()`. A direct-execution fallback must verify content itself. |
| R3 | IMPORTANT | Install-time failures (permission *and* content mismatch) are re-classified as `invalid_binary` with an empty `searched` list, so T6's original acceptance criterion could not hold and permission failures currently show the wrong hint. |
| R4 | IMPORTANT | `Effect.cached` memoizes **failures** for the layer's lifetime (verified in `effect@4.0.1`), so a transient failure or a later repair never recovers without a process restart. Added as T15. |
| R5 | IMPORTANT | T4 proposed executing the packaged CLI to smoke-test ripgrep; that is impossible for a cross-architecture package (the host cannot run foreign-architecture code). T4 now guarantees the embedding at build time and verifies it by inspection at packaging time. |
| R6 | IMPORTANT | `bun.lock` is not unrelated work: its only hunk is WP-02's new `@openbots/core` dependency, so it belongs in T1's commit. |

### Task numbering — T1–T15 versus R01–R16

The task-by-task review in [WP-02-REMAINING-TASKS.md](./WP-02-REMAINING-TASKS.md) re-decomposed this
plan into 16 single-issue execution tasks, `R01`–`R16`. **The R-series is canonical for execution**;
the T-numbers below remain the design-level description of the same work and are not a second list to
schedule. Every T task maps onto exactly one R task except T10, which splits into a fix and a test
task, and R04, which is the injection seam the review found to be a precondition for three others.

| Plan task | Execution task(s) | Current state (2026-10-27) |
| --- | --- | --- |
| T1 Land the change set | R01 | **COMPLETE** — `ba76e99` |
| T10 Codepage-safe extraction | R02 (fix) + R03 (tests) | **COMPLETE** |
| T11 Binding mismatch rejection | R05 | NOT COMPLETE (needs R04) |
| T9 Offline assertion hardening | R06 | NOT COMPLETE (needs R04) |
| T6 Unwritable cache / classification | R07 | NOT COMPLETE (needs R04) |
| T15 Cache success only | R08 | NOT COMPLETE |
| T8 Automated cancellation test | R09 | NOT COMPLETE |
| T3 Fail a release build without ripgrep | R10 | NOT COMPLETE |
| T4 Build-time guarantee + packaging inspection | R11 | NOT COMPLETE (needs R10) |
| T5 Remove the network from the release build | R12 | NOT COMPLETE (needs R10, Q3) |
| T2 Ripgrep for the Node/SEA artifact | R13 | NOT COMPLETE (needs Q1) |
| T13 Licence notices for every redistribution | R14 | NOT COMPLETE (needs R13) |
| T14 Document offline behaviour | R15 | NOT COMPLETE (needs R07) |
| T12 Search-index memory bound | R16 | NOT COMPLETE |
| — (implicit in T6/T9/T11) | R04 injectable binding | NOT COMPLETE — **next eligible task** |
| T7 Platform runtime cells | T7 (kept) | **HARDWARE BLOCKED** — no Windows ARM64 or macOS host |

---

## 1. Objective

OpenBots Editor must search files and code with **no internet access**, on a packaged Windows application, from a machine with 4 GB of RAM and no dedicated GPU. The packaged Windows build must carry a verified ripgrep executable, pin its version, verify its SHA-256, never download it at runtime, and degrade to a typed, actionable diagnostic — not a crash — when no usable binary exists.

Secondary objectives: preserve current search behaviour and result correctness, keep memory bounded on 4 GB hardware, keep cancellation working, and prove all of it with tests that can run on the current machine.

---

## 2. Existing implementation (verified)

All paths below were read on disk in this session.

### 2.1 How ripgrep is currently found

Resolution lives in [binary.ts](../../../packages/core/src/ripgrep/binary.ts) as an Effect service (`RipgrepBinary.Service`), with an ordered chain in `locate()` (lines 91–152):

| Order | Source | Behaviour |
| --- | --- | --- |
| 1 | `OPENCODE_RIPGREP_PATH` | Explicit path; still passed through `trustedExecutable()` |
| 2 | **Bundled application resource** | `binding.path` (compile-time embedded file), verified against `binding.version` + `binding.sha256` before use |
| 3 | System `PATH` | `which(executableName(platform))` via [which.ts](../../../packages/core/src/util/which.ts) |
| 4 | Verified cache | `<global.bin>/ripgrep/<version>-<first 16 hex of the executable hash>/rg[.exe]` (`release.ts` → `cacheKey`, 16 characters — an earlier draft of this line said 12), bytes must equal the pinned executable hash |
| 5 | Dev-only download | Only when `OPENCODE_RIPGREP_DOWNLOAD=1`; **refused** when `OPENCODE_CLIENT=desktop` |
| 6 | Typed error | `RipgrepBinary.UnavailableError` with `reason`, `platform`, `arch`, `searched[]`, `message`, `hint` |

Trust rules (`trustedExecutable`, lines 173–182): must be absolute, on Windows must end in `.exe`, must resolve through `realpath`, must be a regular file, must be executable on POSIX, and **must not live inside the workspace being searched** (`inside()`, lines 184–190) so a repository cannot plant its own `rg`.

### 2.2 Whether ripgrep is downloaded at runtime

* **Packaged desktop builds: no.** Order 2 wins before PATH, and order 5 explicitly refuses when `OPENCODE_CLIENT=desktop`.
* **Development: only behind an explicit opt-in** (`OPENCODE_RIPGREP_DOWNLOAD=1`) — a deliberate change from HEAD, where a runtime download was the normal path.

### 2.3 How the Windows application is packaged

* `packages/desktop/package.json` → `prebuild` → `packages/desktop/scripts/prebuild.ts` stages `opencode-cli.exe` (and `opencode-cli.version`) into `resources/`.
* [electron-builder.config.ts](../../../packages/desktop/electron-builder.config.ts) ships those as `extraResources` (lines 132–138) and copies `../core/src/ripgrep/licenses` → `third-party/ripgrep` (lines 138–142).
* `afterPack` asserts the CLI is a non-empty file, matches the target architecture (`NativeArch.verify`), and that the version file is non-empty.
* **The `rg` binary travels inside `opencode-cli.exe`.** [build.ts](../../../packages/cli/script/build.ts) (lines 144–146, 169) resolves the pinned release and installs a Bun plugin that replaces `ripgrep/binding.ts` with an embedded file asset; [binding.ts](../../../packages/core/src/ripgrep/binding.ts) is the `undefined` stub in a source checkout.
* Build-time acquisition and verification: [cli/script/ripgrep.ts](../../../packages/cli/script/ripgrep.ts) — verifies the archive hash **before** extraction and the executable hash **before** embedding.

### 2.4 How searches are started

[ripgrep.ts](../../../packages/core/src/ripgrep.ts) exposes `find`, `glob`, `grep` over one internal `run()` (lines 108–166). It builds an argv array (`--no-config`, `--files`/`--json`, `--glob=…`), spawns through `environment.spawner.spawn(ChildProcess.make(binary.filepath, args, { cwd, extendEnv: true, stdin: "ignore" }))` — **no shell string is ever assembled** — and decodes stdout as a stream (`Stream.decodeText` → `splitLines` → `parse`). Results are capped by `Stream.take(limit + 1)`; stderr is collected to 8 KiB; exit codes 0/1/2 are handled, and `regex parse error` maps to `InvalidPatternError`.

Consumption: [filesystem/search.ts](../../../packages/core/src/filesystem/search.ts) builds a fuzzy index from `ripgrep.find` (10-second refresh, protected-directory exclusions, 100 000-file cap when the directory is not a VCS checkout), and the search tool layer consumes `grep`.

Failure mapping: `RipgrepBinary.UnavailableError` is translated into a `Ripgrep.Error` that **concatenates `hint` onto the message** (lines 155–165), so the remediation reaches the UI instead of being lost. This was the last change made to this file (`git diff`: +10/−… lines).

### 2.5 How searches are cancelled

`input.signal` (an `AbortSignal`) is raced against the program: `program.pipe(Effect.raceFirst(waitForAbort(input.signal)))` (line 154), and the whole run is `Effect.scoped`, so the spawned child process and the stderr fiber are released on interruption.

### 2.6 Which existing tests cover search

| Test | Scope |
| --- | --- |
| `packages/core/test/ripgrep.test.ts` (188 lines) | Execution behaviour, argv, parsing, result correctness |
| `packages/core/test/ripgrep-binary.test.ts` (**291** lines and **15** tests, **new**; 143 lines / 8 tests when this plan was written) | Resolution chain: explicit path accepted, workspace-planted binary refused, corrupt cache rejected, no download without opt-in, download refused for the desktop client, pinned table integrity, plus the 7 extraction path-shape tests added by R03 |
| `packages/core/test/filesystem/search.test.ts` | Fuzzy index search |
| `packages/core/test/tool-search.test.ts` (16 tests) | Search tool integration |
| `packages/desktop/electron-builder.config.test.ts` | Packaging configuration |

Recorded results at the time of writing (from [WP-02.md](../evidence/WP-02.md) §7): 8 pass / 11 pass / 16 pass, root `typecheck:tsc` exit 0 with 34/34 tasks, `bun run check` exit 0, `ast-grep` 0 findings. Those figures are historical; the earlier count is not wrong, it is older.

**Current (re-run 2026-10-27 during this review):** `cd packages/core && bun test test/ripgrep-binary.test.ts test/ripgrep.test.ts test/tool-search.test.ts` → **42 pass, 0 fail** (15 + 11 + 16), 135 `expect()` calls. `typecheck:tsc` and `bun run check` exit 0 with 34/34 tasks (recorded in [WP-02-R01.md](../evidence/WP-02-R01.md) §5).

### 2.7 Extraction on Windows — regression found in review (R1, **historical — fixed by R02**)

**Current status:** resolved on 2026-10-27. Windows extraction now stages the archive into the extraction directory under an ASCII name and passes the directory as the process `cwd`, with `-C` and absolute argv paths removed; the staged copy is deleted in `finally`, and the whole change is committed in `ba76e99`. R03 added 7 extraction tests, mutation-checked against the pre-fix code. The finding below is preserved as the historical record of the defect.

**As found in review**, [archive.ts](../../../packages/core/src/ripgrep/archive.ts) extracted with `execFileAsync(command, args, { windowsHide: true })` and, on Windows, called `<SystemRoot>\System32\tar.exe` with `["-xf", archive, "-C", directory]` where `archive` is **absolute**.

HEAD's implementation did the opposite on purpose. `git show HEAD:packages/core/src/ripgrep/binary.ts` runs bsdtar with the **temp directory as `cwd`** and passes the archive **relative** to it, with this comment:

> bsdtar decodes its arguments in the ANSI code page, so it runs inside the temp dir and only sees the ASCII archive name: a profile path such as `C:\Users\用户` would otherwise reach it as `C:\Users\??`.

Both call sites of the rewritten extractor are exposed to that:

| Caller | Directory that can be non-ASCII |
| --- | --- |
| [binary.ts:228](../../../packages/core/src/ripgrep/binary.ts) — development download | scratch dir under `<global.bin>`, and `Global` roots the cache under the user profile ([global.ts:20](../../../packages/util/src/global.ts) → `bin: path.join(cache, "bin")`) |
| [cli/script/ripgrep.ts:70](../../../packages/cli/script/ripgrep.ts) — build-time cache | `packages/cli/.cache/ripgrep/...`, i.e. wherever the repository is cloned |

**Blast radius.** Packaged end-user search is *not* affected: a packaged build runs no `tar` at all (Bun extracts the embedded file asset, and the cache install is a plain file copy). The regression hits the development download and the Windows build on any machine whose path contains non-ASCII characters. Both implementations are half-right: HEAD avoided the codepage mangling but called bare `tar` (which is GNU tar on Git installs and cannot read zip); the rewrite avoids GNU tar but reintroduces the codepage hazard. The correct invocation is **System32 `tar.exe` by absolute path, `cwd` set to the target directory, and a relative archive name**.

---

## 3. Gap analysis

### 3.1 What currently works

Offline search on Windows x64 from a bundled, hash-verified `rg.exe`; the six-step resolution chain above; PATH-free operation; a verified cache that repairs itself from the embedded copy; typed failures with remediation; byte-identical build output (the archive and the executable are each verified against a pinned SHA-256); no shell interpolation; workspace-planted binaries refused; cancellation; unchanged search results.

### 3.2 What is missing

1. ~~**The change is uncommitted.**~~ **Resolved 2026-10-27 (R01).** The change is now commit `ba76e99` on `compact-sidebar`; the offline guarantee is a property of the branch. (Historical text: nothing in `git status` was committed, so a branch switch, stash, or reset would have lost it.)
2. **The Node/SEA artifact path does not embed ripgrep.** [build-node.ts](../../../packages/cli/script/build-node.ts) collects assets through [node-assets.ts](../../../packages/cli/script/node-assets.ts) (OpenTUI assets, node-pty, parcel-watcher, fff, photon WASM, shell-parser WASM, attention sounds) — **ripgrep is absent**. Whatever shipped artifacts come from that path have no bundled `rg`.
3. **Nothing fails a build that ships without ripgrep.** `build.ts` line 145 only `console.warn`s when `resolveRipgrep` returns `undefined`; `afterPack` never inspects ripgrep inside the CLI.
4. **Release builds still depend on the network.** `resolveRipgrep` fetches the archive from GitHub when `packages/cli/.cache/ripgrep` is cold, so a clean CI machine cannot build offline and is not reproducible from a pinned artifact store alone.
5. **An unwritable cache disables search even when a bundled copy exists.** `install()` writes into `<global.bin>/ripgrep/…`; if that throws (read-only profile, roaming-locked directory, disk full), the whole `filepath` effect fails and search is unavailable despite the embedded binary being present.
6. **Cancellation, offline behaviour, and large-repository behaviour are proven manually, not by tests.**
7. **Platform cells unexecuted:** Windows ARM64, macOS ARM64, macOS x64, Linux (archives and executable hashes verified, but never run).
8. **Memory on the target hardware is unmeasured** for the 100 000-entry fuzzy index path.
9. ~~**The Windows extraction regression (R1, §2.7).**~~ **Resolved 2026-10-27 (R02, regression-tested by R03).** A previously documented codepage workaround had been dropped, so extraction failed wherever any path was non-ASCII. Windows extraction now stages the archive under an ASCII name and passes the extraction directory as `cwd`.
10. **Install-time failures lose their diagnosis (R3).** `resolve()` maps any non-`UnavailableError` to `reason: "invalid_binary"` with `searched: []`, so a read-only cache or a corrupt embedded copy is reported as "Install ripgrep and put rg on PATH" with no locations tried. T6 addresses it.
11. **A failed resolution is memoized for the process lifetime (R4).** `filepath: yield* Effect.cached(resolve(...))` caches the whole `Exit` — verified in `effect@4.0.1` `internal/effect.ts` (`makeCachedUnsafe` stores `exit`, with only interruption excluded). A transient failure therefore never recovers, and there is no "recheck" path short of a restart. T15 addresses it.

### 3.3 What is unsafe

* Carrying `OPENCODE_RIPGREP_DOWNLOAD` into a packaged runtime — mitigated by the `OPENCODE_CLIENT=desktop` refusal, but that refusal is the only barrier and depends on an environment variable being set correctly.
* Any future convenience path that skips `trustedExecutable()` (e.g. "just use the first `rg` we find") would reintroduce workspace-planted (and therefore repository-controlled) execution.
* Executing from a shared/multi-user cache without the ownership check — currently guarded by `privateDirectory`/`validate` (`uid` comparison plus symlink refusal).

### 3.4 What must change

Tasks T1–T5, T6, T8–T11, T13 below.

### 3.5 What should remain unchanged

The `Ripgrep` argv construction and JSON parsing; `FileSystemSearch` indexing behaviour and its 10-second refresh; result limits and truncation semantics; the `--no-config` isolation flag; the `Ripgrep` → `FileSystemSearch` → tool layering; the pinned version 15.1.0 and its hashes; the resolution *order* itself.

---

## 4. Proposed architecture

```
build time (per target)                         runtime (packaged)
─────────────────────────                       ──────────────────
ripgrep 15.1.0 release                          opencode-cli.exe
   │  archive SHA-256 ✓ (pinned)                  ├── embedded rg.exe  (bun file asset)
   │  extract (bsdtar on win32)                   ├── version + sha256  (binding)
   ▼                                              ▼
rg.exe ── executable SHA-256 ✓ (pinned) ──►  RipgrepBinary.locate()
   │                                             1 explicit path
   ▼                                             2 embedded resource → verify → cache install
bun plugin replaces ripgrep/binding.ts           3 PATH
   with { path, version, sha256 }                4 verified cache
   │                                             5 dev-only download (never for desktop)
   ▼                                             6 typed UnavailableError{reason,searched,hint}
opencode-cli.exe ──► extraResources ──►           │
   Resources/opencode-cli.exe                     ▼
   Resources/third-party/ripgrep/*                Ripgrep.find/glob/grep
                                                  (argv array, no shell; abort-raced)
```

Invariants the design must hold:

1. A packaged build never performs an outbound request for ripgrep.
2. No binary runs unless its bytes match the pinned SHA-256 for that platform.
3. No candidate inside the searched workspace is ever executed.
4. A missing or corrupt binary produces a typed diagnostic with a hint, never a crash and never a silent download.
5. Search results are identical to the pre-WP-02 behaviour.

---

## 5. File-level changes

| File | Existing/New | Planned change | Risk |
| --- | --- | --- | --- |
| `packages/core/src/ripgrep/release.ts` | New (in tree) | Pinned VERSION 15.1.0, per-target archive + executable SHA-256, URL/name/cache-key helpers | Hash drift if a release is re-cut; tests assert table well-formedness |
| `packages/core/src/ripgrep/binding.ts` | New (in tree) | Bundle-time stub replaced by the compiler with the embedded asset | In a source checkout it is `undefined`; a misconfigured plugin silently yields PATH-only search |
| `packages/core/src/ripgrep/archive.ts` | New (in tree) | SHA-256 helpers and archive extraction with separate argv. Windows calls `System32\tar.exe` with the extraction directory as `cwd` and the archive staged under an ASCII name (R02, replacing the absolute-path invocation this row originally described); POSIX still passes an absolute archive path in argv, which is correct there | The two platforms now use different argument shapes, so the POSIX and Windows branches must not be re-merged; GNU tar on `PATH` cannot read zip |
| `packages/core/src/ripgrep/binary.ts` | Modified (in tree) | Six-step resolution chain, trust rules, cache verify/install, typed errors | Largest single file (264+/105−); cache-permission edge case (T6) and failure classification/memoization (T6, T15) |
| `packages/core/src/ripgrep.ts` | Modified (in tree) | Map `UnavailableError` into a `Ripgrep.Error` that keeps the hint | Message-shape change is user-visible in search errors |
| `packages/core/src/ripgrep/licenses/{COPYING,LICENSE-MIT,UNLICENSE,NOTICE.md}` | New (in tree) | Verbatim upstream notices plus a bundled-binary NOTICE | Must travel with every redistribution (T13) |
| `packages/cli/script/ripgrep.ts` | New (in tree) | Resolve/verify/embed the executable for a build target; Bun plugin | Fetches from GitHub on a cold cache (T5) |
| `packages/cli/script/build.ts` | Modified (in tree) | Calls `resolveRipgrep` and registers the plugin for every CLI target | Warns instead of failing when a target has no asset (T3) |
| `packages/cli/script/build-node.ts` | Existing | **Outstanding:** decide whether the SEA path must embed ripgrep | Wrong call here means some artifact loses offline search (T2) |
| `packages/cli/script/node-assets.ts` | Existing | **Outstanding:** add the ripgrep asset to `collectNodeAssets` if T2 says yes | Asset-hash cache invalidation (`hashNodeAssets`) changes for every target |
| `packages/cli/package.json` | Modified (in tree) | Adds the `@openbots/core` workspace dependency so the build script can import `core/ripgrep/*`. **Since R01 it is a `devDependencies` entry** (Q6 applied before the commit), not a `dependencies` one | Only build scripts use it (no `cli/src` import); script-only deps are `devDependencies` elsewhere (`@opencode/script`, `@openbots/protocol`) |
| `bun.lock` | Modified (in tree) | Records the same `@openbots/core` dependency for `@openbots/cli` (one line) | Must be included in T1 or the dependency is undeclared; it is **not** unrelated work (R6) |
| `packages/desktop/electron-builder.config.ts` | Modified (in tree) | Ship ripgrep licences as `third-party/ripgrep` | Path coupling to core source layout |
| `packages/core/test/ripgrep-binary.test.ts` | New (in tree) | Resolution/trust/cache/opt-in tests with an injected cache+workspace layer | Uses real temp dirs; must not depend on machine state |
| `packages/core/test/ripgrep.test.ts` | Existing (unmodified) | Add cancellation and path-edge-case coverage (T8, T10) | Test flakiness if a timing-based abort is asserted too tightly |
| `packages/desktop/electron-builder.config.test.ts` | Existing | **Outstanding:** assert the packaged CLI carries a runnable embedded rg (T4) | Requires the built artifact, so it may need to live in a packaging smoke step |
| `docs/url-independence/WP-URL-01-SECURITY-VERIFICATION.md` | Existing | Reference that offline/network claims stay consistent with the URL-independence gates. That track already owns outbound-request auditing (`WP-URL-01-NETWORK-BASELINE.md`, `10-SECURITY-PERFORMANCE-RELEASE-GATES.md` §3), so R06/R12 must reuse its interceptor method rather than build a second offline harness | Cross-document drift; duplicate network assertions |
| `docs/ripgrep-offline.md` | **NEW** | Document `OPENCODE_RIPGREP_PATH` and `OPENCODE_RIPGREP_DOWNLOAD`, the resolution order, and the diagnostic reasons (T14) | None |

No file outside the WP-02 surface is touched.

---

## 6. Detailed implementation tasks

### T1 — Land the change set on the branch

* **State:** **COMPLETE (2026-10-27)** — landed as `ba76e99` (`fix(ripgrep): bundle verified offline search assets`): 18 paths, 1324 insertions / 108 deletions, no deletion staged, unrelated work untouched. Evidence: [WP-02-R01.md](../evidence/WP-02-R01.md). The bullets below are preserved as the original recommendation.
* **Objective:** Make the offline guarantee a property of `compact-sidebar` rather than of an unclean working tree.
* **Files affected:** all WP-02 paths listed in §5 (in-tree rows) — **including `bun.lock`** — plus the untracked `doc/fix/evidence/WP-02.md`.
* **Exact change required:** review the diff and commit as `feat: bundle a verified ripgrep for offline search` using only the WP-02 hunks. Review scope from `git diff --numstat`: `binary.ts` 264+/105−, `ripgrep.ts` 7+/3−, `build.ts` 5+/0−, `electron-builder.config.ts` 5+/0−, `cli/package.json` 1+/0−, `bun.lock` 1+/0−. **`bun.lock` belongs to this commit**: its single hunk is the CLI's new `@openbots/core` dependency (R6), and without it the dependency is undeclared. Do **not** include the unrelated tracked modifications already present on this branch (project sidebar, connect dialog, session list) or the 17 deleted `doc/*` screenshots.
* **Dependencies:** none. **This must be first** — T2–T14 all build on it.
* **Test cases:** root `bun run check` exit 0; `bun run typecheck:tsc` 34/34; `cd packages/core && bun test test/ripgrep-binary.test.ts`.
* **Acceptance criteria:** `git status` on the branch shows the WP-02 paths clean; the offline path still resolves from the embedded asset on Windows x64.
* **Outcome (recorded 2026-10-27):** both criteria are met. Two deltas from the text above: the commit message is `fix(ripgrep): bundle verified offline search assets` (not the `feat:` form suggested here), and the reviewed set is **18** paths — the 17 listed plus `packages/desktop/electron-builder.config.test.ts`, whose strict `extraResources` assertion the WP-02 licence resource invalidated.
* **Effort:** 0.5 day.

### T2 — Decide and implement ripgrep for the Node/SEA artifact path

* **State:** Decision, then Outstanding
* **Objective:** Establish whether any shipped artifact comes from `build-node.ts`, and guarantee offline search for it.
* **Files affected:** `packages/cli/script/build-node.ts`, `packages/cli/script/node-assets.ts`; possibly the SEA prelude that extracts assets to real paths.
* **Exact change required:** enumerate which published/consumed artifacts use the SEA builder. If any user-facing distribution does, add the ripgrep executable to `collectNodeAssets` under a stable key (the SEA prelude must extract it to a real path before the runtime can exec it) and extend the binding plugin equivalent. If none does, record that finding in the plan and close the task as no-op.
* **Dependencies:** T1. Decision owner: the product owner (see §12 Q1).
* **Test cases:** build the SEA artifact for win x64 and run a search with `PATH=""`; confirm the asset appears in the SEA asset map.
* **Acceptance criteria:** every distributed artifact either carries a verified `rg` or is documented as requiring `rg` on PATH; no artifact silently falls to PATH.
* **Effort:** 0.5 day to decide; 1–2 days if the SEA path is in scope.

### T3 — Fail a release build when a target has no ripgrep

* **State:** Outstanding
* **Objective:** Make "shipped without rg" impossible rather than a console warning.
* **Files affected:** `packages/cli/script/build.ts` (line 145).
* **Exact change required:** replace the `console.warn` with a hard failure for release channels, keeping a warning (or explicit opt-out) for development channels. Reuse the existing channel concept already used for `OPENCODE_CHANNEL`/`Script.channel`.
* **Dependencies:** T1.
* **Test cases:** run the CLI build for a target that resolves to `undefined` (simulate by pointing the cache at a corrupt archive) and confirm the build exits non-zero with an actionable message; run a dev build and confirm it warns only.
* **Acceptance criteria:** a release build cannot complete without a verified embedded binary for every requested target.
* **Effort:** 0.5 day.

### T4 — Guarantee the embedding at build time, verify it at packaging time

* **State:** Outstanding (revised by R5)
* **Objective:** Close the last silent gap: the build embeds ripgrep, but nothing checks the artifact actually contains it — and a packaged artifact cannot be executed on a cross-architecture packaging host.
* **Files affected:** `packages/cli/script/build.ts` and `packages/cli/script/verify-artifact.ts` (build-time guarantee), `packages/desktop/electron-builder.config.ts` (`afterPack`, inspection only).
* **Exact change required:** split the check in two, because the requirement is not the same in each place.
  1. **Build time:** this is where the embedding is guaranteed — T3 makes an unresolved target fatal, and the artifact verification step records what was embedded (for example a sibling `opencode-cli.ripgrep.json` with `version` + `sha256`, emitted next to the CLI).
  2. **Packaging time:** assert the *inspection* facts only — that the accompanying ripgrep manifest exists and matches the pinned table for the target architecture, and that the CLI still contains a native image for `arch` (`NativeArch.verify`, which reads PE/Mach-O/ELF headers and never executes the file). Do **not** put a smoke *invocation* in `afterPack`: `--arm64`/`--cpu=*` cross-packaging means the CLI may be foreign-architecture code the host cannot run.
  3. Reserve executable smoke runs for same-architecture CI and per-platform jobs (T7, and the existing `service-smoke.ts` surface).
* **Dependencies:** T1; requires T3.
* **Test cases:** point the plugin at `undefined` and confirm the build fails (T3) and that packaging fails on the missing manifest; confirm a correct build passes both; confirm cross-packaging an ARM64 Windows package from an x64 host succeeds using inspection only.
* **Acceptance criteria:** a desktop package cannot be produced whose bundled CLI lacks an embedded, pinned ripgrep; no packaging step requires executing foreign-architecture code.
* **Effort:** 1 day.

### T5 — Remove the network from the release build path

* **State:** Outstanding
* **Objective:** Reproducible, offline-capable release builds from a pinned artifact.
* **Files affected:** `packages/cli/script/ripgrep.ts` (fetch on cold cache), possibly a new pre-seed script.
* **Exact change required:** make the fetch conditional on an explicit development flag, and fail with a message naming the expected archive path and its pinned hash when the cache is cold in a release build. Keep `extractArchive` + both hash verifications exactly as they are.
* **Dependencies:** T1.
* **Test cases:** cold cache + release channel → failure naming the pinned hash; cold cache + dev flag → download, verify, embed; warm cache + release channel → success with zero network calls.
* **Acceptance criteria:** a release build with a cold cache performs no outbound request and fails with an actionable message; a warmed cache builds with the network disabled.
* **Effort:** 1 day.

### T6 — Do not let an unwritable cache disable search (revised by R2/R3)

* **State:** Outstanding
* **Objective:** With a bundled binary present, search must work even when the cache directory cannot be written — without weakening verification.
* **Files affected:** `packages/core/src/ripgrep/binary.ts` (`install()`, the order-2 branch, and the `resolve()` error mapping).
* **Exact change required:**
  1. **Fallback:** when installing the embedded copy into the cache fails for a *filesystem* reason, use the embedded path directly. This is only safe if the fallback performs its own content verification: the binding carries build-time metadata, and the file's bytes are hashed **inside `install()`**, so a direct path must run `sha256File(<embedded path>) === target.executable` before it is executed. Do not add a path that skips hashing.
  2. **Classification:** make the failure modes distinguishable instead of collapsing into `invalid_binary`. A content mismatch must surface as `checksum_mismatch` (it is a tampering signal); a filesystem failure must keep a relevant reason and a populated `searched` list. Today `install()` throws a plain `Error`, and `resolve()`'s catch turns any non-`UnavailableError` into `reason: "invalid_binary", searched: []` with a hint that tells the user to install ripgrep — misleading in both cases.
  3. Keep a content mismatch a **hard failure**; only filesystem errors may fall back.
* **Dependencies:** T1.
* **Test cases:** point `bin` at a path that cannot be created/written and assert resolution still returns a usable, hash-verified executable; keep the existing corrupt-cache test passing; add a case asserting a content-mismatched embedded copy reports `checksum_mismatch` with a non-empty `searched` list.
* **Acceptance criteria:** search resolves with a bundled binary and a read-only cache; a byte mismatch fails closed as `checksum_mismatch` and is never executed; a filesystem failure reports a filesystem-appropriate reason with the locations tried.
* **Effort:** 0.5 day.

### T7 — Execute the untested platform cells

* **State:** Outstanding (hardware-dependent)
* **Objective:** Convert "assets verified" into "runtime verified" where hardware exists.
* **Files affected:** none (test execution); update `doc/fix/evidence/WP-02.md`.
* **Exact change required:** run the packaged smoke on Windows ARM64, macOS ARM64, and macOS x64 (Linux only if it is a supported release target), with `PATH=""` and an empty cache.
* **Dependencies:** T1; access to the hardware.
* **Test cases:** per platform — search a repository with no `rg` on PATH and a cold cache.
* **Acceptance criteria:** each cell is either recorded as executed with results, or explicitly recorded as not executed. **Never report an unexecuted platform as passing.**
* **Effort:** 1 day per platform plus hardware availability.

### T8 — Automated cancellation test

* **State:** In tree (manual only — `WP-02.md` records a manual 20 ms abort settling in ~389 ms)
* **Objective:** Prevent a future change from silently removing the abort race.
* **Files affected:** `packages/core/test/ripgrep.test.ts`.
* **Exact change required:** add a test that starts a large/streaming search with an `AbortController`, aborts it, and asserts the effect completes (or interrupts) and the child process is released — asserting on the *outcome*, not on a brittle millisecond threshold.
* **Dependencies:** T1.
* **Test cases:** the new test itself; assert the spawned process is no longer running after abort when that is observable.
* **Acceptance criteria:** cancellation is covered automatically and the test is not timing-flaky.
* **Effort:** 0.5 day.

### T9 — Harden the offline assertion

* **State:** In tree (partial — the desktop refusal test exists)
* **Objective:** Make "no runtime download" a tested property of the *packaged* path rather than of the environment-variable guard alone.
* **Files affected:** `packages/core/test/ripgrep-binary.test.ts`.
* **Exact change required:** add a test proving that with a bound asset present, resolution never reaches the download branch (for example by asserting `searched` contains no `download:` entry and that resolution succeeds with the download flag unset), and keep the existing `OPENCODE_CLIENT=desktop` refusal test.
* **Dependencies:** T1.
* **Test cases:** as above; plus a negative control where the download flag is on and the client is desktop → `download_disabled`.
* **Acceptance criteria:** no code path can download during a packaged resolution without a test failing.
* **Effort:** 0.5 day.

### T10 — Path and codepage safety (revised by R1)

* **State:** **COMPLETE (2026-10-27)** as R02 (fix) + R03 (tests). The sketch below is preserved as historical: the implemented fix additionally **stages** the archive into the extraction directory, which this sketch did not require, because the build call site extracts somewhere other than where the archive lives.
* **Objective:** Restore codepage-safe extraction and survive real Windows filesystem shapes.
* **Files affected:** `packages/core/src/ripgrep/archive.ts`; `packages/core/test/ripgrep-binary.test.ts`, which already imports from that module, for the extraction tests (no new test file needed).
* **Exact change required:**
  1. **Fix the regression first.** Change Windows extraction to call `<SystemRoot>\System32\tar.exe` **by absolute path** with `cwd` set to the target directory and a **relative** archive name (for example `execFile(command, ["-xf", path.basename(archive)], { cwd: directory, windowsHide: true })`). This keeps the reason the rewrite preferred System32 bsdtar (GNU `tar` on `PATH` cannot read zip and misreads drive letters) while restoring the reason HEAD ran it inside the directory (bsdtar decodes arguments in the ANSI code page). Keep paths as separate argv entries — never a shell string.
  2. **Then test it.** Cover (a) a cache/workspace path containing spaces, (b) a **non-ASCII** path such as `C:\Users\用户\…`, (c) a long path, (d) a drive-letter archive path. Test `extractArchive` directly rather than through `RipgrepBinary`: the runtime download branch is opt-in and would otherwise reach the network, so a resolution-level test cannot exercise extraction deterministically.
* **Dependencies:** T1.
* **Test cases:** the four cases above against `extractArchive`; plus a resolution test with a space- and non-ASCII-containing cache path.
* **Acceptance criteria:** extraction succeeds for all four path shapes on Windows; no fix is implemented by shell-quoting.
* **Outcome (recorded 2026-10-27):** the codepage-safe invocation and the staging step are implemented and committed (`ba76e99`); seven tests cover ASCII, spaces, Chinese, mixed Unicode, archive-outside-directory, archive-inside-directory, and corrupt-archive cleanup. **Long-path and drive-letter shapes are not separately asserted** — the acceptance criterion above is therefore only partly evidenced (see the review document §4).
* **Effort:** 1 day (0.5 day fix, 0.5 day tests).

### T11 — Binding mismatch rejection

* **State:** In tree (partial — the pinned-table test exists, the mismatch branch does not)
* **Objective:** Prove that a bundled asset whose version or hash no longer matches the pinned release is refused rather than executed.
* **Files affected:** `packages/core/test/ripgrep-binary.test.ts`, possibly a small injection seam in `binary.ts` mirroring the existing `configured({ bin, workspace })` pattern.
* **Exact change required:** exercise the `checksum_mismatch` branch (currently only reachable when a build ships a stale embedding) with an injected binding, asserting `reason: "checksum_mismatch"` and a `searched` list that includes the bundled path.
* **Dependencies:** T1.
* **Test cases:** mismatched version; mismatched hash; matching pair (control).
* **Acceptance criteria:** a stale or substituted embedded binary fails closed with an actionable message.
* **Effort:** 0.5 day.

### T12 — Bound search-index memory on 4 GB hardware

* **State:** Outstanding (measure first, then decide)
* **Objective:** Keep repository search usable on the target machine without regressing results.
* **Files affected:** measurement first; then possibly `packages/core/src/filesystem/search.ts` (index caps/eviction) and `packages/gui-extensions/src/debug/metrics.ts`.
* **Exact change required:** measure peak RSS for `FileSystemSearch` over a large repository (the 100 000-file non-VCS path and the unlimited VCS path are both relevant) on a 4 GB-class configuration, record the numbers, and only then choose a cap. Do not change limits before the measurement exists.
* **Dependencies:** T1; ties into the memory-accounting work package (WP-04) — coordinate rather than duplicate.
* **Test cases:** index a large tree with a memory ceiling; confirm results for a representative query are unchanged.
* **Acceptance criteria:** measured peak memory recorded; any cap justified by that measurement; existing search tests unchanged and green.
* **Effort:** 1–2 days (measurement plus a bounded change, if any).

### T13 — Verify notices travel with every redistribution

* **State:** In tree (partial — desktop packaging copies licences; the CLI/npm path is unverified)
* **Objective:** Ensure the ripgrep licence obligations hold for non-desktop distributions too.
* **Files affected:** `packages/core/src/ripgrep/licenses/*`, `packages/cli/script/build.ts`, packaging file lists.
* **Exact change required:** confirm whether the licences are included in every artifact that embeds `rg` (desktop package: yes; published CLI/npm package: verify), and add the copy step where they are missing. Keep `NOTICE.md` accurate; it currently states the desktop behaviour only.
* **Dependencies:** T1, T2.
* **Test cases:** inspect built artifacts for `third-party/ripgrep` (desktop) and the equivalent notice location elsewhere.
* **Acceptance criteria:** every artifact containing an embedded `rg` also contains the verbatim notices.
* **Effort:** 0.5 day.

### T14 — Document the offline behaviour and operator overrides

* **State:** In tree (partial — `release.ts` and `NOTICE.md` explain the internals; no user-facing document exists)
* **Objective:** Give support and advanced users the resolution order, the overrides, and the diagnostic reasons.
* **Files affected:** **NEW** `docs/ripgrep-offline.md`.
* **Exact change required:** document the six-step order, `OPENCODE_RIPGREP_PATH`, the development-only `OPENCODE_RIPGREP_DOWNLOAD`, the `UnavailableError` reasons (`not_found`, `unsupported_platform`, `checksum_mismatch`, `download_disabled`, `invalid_binary`) with their hints, and the fact that packaged builds never download.
* **Dependencies:** T1 (message text is final).
* **Test cases:** not applicable.
* **Acceptance criteria:** each documented reason string exists verbatim in `binary.ts`.
* **Effort:** 0.5 day.

### T15 — Let a repaired environment recover without a restart

* **State:** Outstanding (added by R4)
* **Objective:** A resolution failure must not be permanent for the life of the process.
* **Files affected:** `packages/core/src/ripgrep/binary.ts` (the `Effect.cached(resolve(...))` calls in both `layer` and `configured`).
* **Exact change required:** stop memoizing failures. `Effect.cached` stores the whole `Exit`, so one transient failure (a locked cache directory, `rg` installed a moment later) is returned for every later call until the process restarts; only interruption is excluded from caching. Cache **success only** — for example re-resolve when the cached exit is a failure, or use `Effect.cachedWithTTL` with a short TTL so a user-facing "recheck" can succeed. Keep the success path cached so a search does not re-stat the filesystem on every call.
* **Dependencies:** T1; complements T6 and T14.
* **Test cases:** resolve with a failing environment, then repair it (make the path valid) and assert a later resolution succeeds without rebuilding the layer; assert a successful resolution is still served from cache.
* **Acceptance criteria:** a failed resolution is retried after the environment changes; a successful one is memoized.
* **Effort:** 0.5 day.

---

## 7. Test plan

### 7.1 Runnable on the current machine (Windows 11 x64)

| # | Scenario | Method | Status |
| --- | --- | --- | --- |
| 1 | Windows x64 offline search | Packaged/embedded asset, `PATH=""`, cold cache | Passed (recorded) |
| 2 | No ripgrep on `PATH` | `PATH=""` resolution | Passed (recorded) |
| 3 | Empty binary cache | Fresh cache directory | Passed (recorded) |
| 4 | Corrupt binary | Corrupt cache entry → skipped and repaired | Passed (recorded) |
| 5 | Missing binary (no bundle, no PATH, no cache) | Typed `not_found` with `searched[]` | Passed (recorded) |
| 6 | Valid packaged resource | Install + hash check + `rg --version` | Passed (recorded) |
| 7 | No outbound network request | Proxy pointed at a closed port, cold cache | Passed (recorded; not a packet capture — see T9) |
| 8 | Large repository search | 815 `find` entries in 92 ms; 88 `grep` matches in 66 ms | Passed (recorded) |
| 9 | Existing search results unchanged | `ripgrep.test.ts` (11), `tool-search.test.ts` (16) | Passed (recorded) |
| 10 | TypeScript / lint regression | root `typecheck:tsc` (34/34) and `bun run check` | Passed (recorded) |
| 11 | Packaging verification | `afterPack` assertions + `NativeArch.verify` | Passed (recorded) |
| 12 | Paths with spaces / long / drive-letter | New direct `extractArchive` tests | **Partly met (R03)** — spaces, Chinese, mixed Unicode and both archive placements are asserted; **long-path and drive-letter shapes remain unasserted** |
| 13 | Non-ASCII path (`C:\Users\用户\…`) | Direct `extractArchive` test | **Passed (R02 fix + R03 test, mutation-checked)** — the historical failure is §2.7 |
| 14 | Search cancellation | New automated test | **To add (T8)** |
| 15 | Binding version/hash mismatch refused | New injected test | **To add (T11)** |
| 16 | Unwritable cache with a bundled copy | New test | **To add (T6)** |
| 17 | Content-mismatched embedded copy is never executed | New test | **To add (T6)** |
| 18 | Resolution recovers after the environment is repaired | New test | **To add (T15)** |
| 19 | Packaging inspection for a stale/absent embedding | New packaging check | **To add (T4)** |
| 20 | Release build with a cold cache performs no fetch | New build test | **To add (T5)** |

Gate for WP-02 completion on this machine: `cd packages/core && bun test test/ripgrep-binary.test.ts test/ripgrep.test.ts test/tool-search.test.ts`, plus root `bun run check` and `bun run typecheck:tsc`, all green.

### 7.2 Cannot run on this machine

| # | Scenario | Blocker | Handling |
| --- | --- | --- | --- |
| 21 | Windows ARM64 offline search | No ARM64 Windows host | Archive + executable hashes verified only; runtime unexecuted |
| 22 | macOS ARM64 offline search | No macOS host | Same |
| 23 | macOS x64 offline search | No macOS host | Same |
| 24 | Linux offline search | No supported Linux host here | Same |
| 25 | Packaging a signed installer per platform | Requires platform signing identities | Out of scope; record as unexecuted |
| 26 | 4 GB-class hardware measurement | This machine is not the target profile | Use an available low-RAM configuration; otherwise report as estimated, never as measured |

**Rule:** no platform-specific test may be reported as passing unless it was executed on that platform.

---

## 8. Acceptance criteria

| # | Criterion | Verified by |
| --- | --- | --- |
| 1 | Packaged Windows build searches with no network and no `rg` on PATH | §7.1 #1, #2; T4 |
| 2 | Version pinned (15.1.0) with a SHA-256 per target, archive and executable | `release.ts` table test (in tree) |
| 3 | A binary runs only if its bytes match the pinned hash | §7.1 #4, #14 |
| 4 | Packaged runtime performs no outbound request | §7.1 #7; T5, T9 |
| 5 | Missing binary yields a typed diagnostic with remediation | §7.1 #5 |
| 6 | A missing binary never crashes the application | `UnavailableError` mapping in `ripgrep.ts` (in tree) |
| 7 | Corruption is detected and repaired or refused, never executed | §7.1 #4, #14 |
| 8 | Cancellation still works | §7.1 #13 |
| 9 | Large-repository search remains correct and bounded | §7.1 #8; T12 |
| 10 | Existing search results unchanged | §7.1 #9 |
| 11 | TypeScript and lint gates green | §7.1 #10 |
| 12 | Licence notices travel with every artifact embedding `rg` | T13 |
| 13 | No shell string is constructed for extraction or execution | Existing argv-only code + `ast-grep` gate |
| 14 | Every platform cell is reported as executed or explicitly unexecuted | §7.2 |
| 15 | Extraction succeeds when the archive path is non-ASCII | §7.1 #13 — **met 2026-10-27 (R02/R03)**; the historical failure is §2.7 |
| 16 | A filesystem failure does not become a permanent search outage | §7.1 #16, #18 |
| 17 | A content mismatch is reported as a mismatch, never executed | §7.1 #17 |

---

## 9. Risks

**Security**
* Path/env overrides (`OPENCODE_RIPGREP_PATH`) are a legitimate trust seam but remain the only user-controlled location; they are gated by `trustedExecutable()`. Removing that gate — even as a "fix" for a false negative — must be refused.
* Cache tampering is guarded by hash + symlink + ownership checks; T6's fallback must keep the mismatch case fatal.
* Multi-user/shared caches rely on the `uid` check, which is unavailable on Windows; on Windows the protection is the hash plus the private directory mode.
* Extraction uses `System32\tar.exe` explicitly because `tar` on `PATH` (GNU tar from a Git install) misreads drive-letter paths and cannot read zip — a supply-chain-adjacent correctness issue worth keeping a comment on.

**Packaging**
* The bundling depends on a compiler plugin rewriting `binding.ts`; a build that misses the filter produces `undefined` and silently degrades to PATH-only search. T3 and T4 exist to make that loud.
* `afterPack` currently validates the CLI but not its ripgrep payload (T4).
* Licence placement depends on the core source layout (`../core/src/ripgrep/licenses`), which couples packaging to repo structure.

**Compatibility**
* `build-node.ts` (SEA) has no ripgrep (T2). If any shipped artifact uses it and is expected to search offline, that is a user-visible regression relative to the desktop app.
* Windows ARM64 and macOS remain runtime-unverified; a wrong-architecture binary would fail at exec time, not at build time (the hash pin protects integrity, not architecture — `NativeArch.verify` covers the CLI, not `rg`).
* Windows extraction is path-shape sensitive (R1, §2.7): a non-ASCII repository path breaks the *build*, and a non-ASCII profile breaks the development download. Neither affects a packaged end-user install, which runs no `tar`.

**Reliability**
* A filesystem or environment failure during resolution is memoized for the layer's lifetime (R4), so "install ripgrep and retry" does not work without restarting the process. Any future "recheck" affordance in the UI depends on T15.
* The embedded file's bytes are verified only inside `install()`; every fallback path added later must verify content itself rather than trust the binding metadata (R2).

**Performance (4 GB target)**
* The fuzzy index holds prepared entries for up to 100 000 files, and unlimited when the directory is a VCS checkout. Memory is unmeasured (T12).
* `--smol` is already passed to the CLI runtime, which lowers heap headroom; index growth competes with it.
* The verified cache doubles disk usage for one binary (~5 MB); negligible, but note it is a copy rather than a link by design.

**Rollback**
* Reverting the WP-02 commit restores HEAD behaviour (runtime download allowed), which is why committing as one identically-scoped change matters (T1).
* `OPENCODE_RIPGREP_PATH` remains an escape hatch for a user-visible failure: point it at any trusted `rg` and search works without touching code.

---

## 10. Rollback

1. **Preferred:** revert the single WP-02 commit (`git revert <sha>`). Search then resolves via PATH/cache, and the dev-only download path returns.
2. **Without a commit (historical — R01 landed on 2026-10-27, so this path no longer applies):** do **not** start with `git checkout --`. Stash the WP-02 paths first so the work stays recoverable (`git stash push -m wp-02 -- packages/core/src/ripgrep.ts packages/core/src/ripgrep packages/cli/script packages/cli/package.json packages/desktop/electron-builder.config.ts bun.lock`), or make a throwaway commit on a scratch branch, and only then restore HEAD versions. The untracked files to remove are `packages/core/src/ripgrep/{release,archive,binding}.ts`, `packages/core/src/ripgrep/licenses/`, `packages/cli/script/ripgrep.ts`, and `packages/core/test/ripgrep-binary.test.ts`. **Do this only for the WP-02 paths** — the same working tree holds unrelated feature work. Skip this step entirely once T1 has landed.
3. **Runtime mitigation (no code change):** set `OPENCODE_RIPGREP_PATH` to a trusted ripgrep executable; this bypasses the bundled resource entirely.
4. **Partial rollback:** if only the build-time fetch (T5) is problematic, keep the runtime chain and restore the fetch condition.

---

## 11. Dependencies

**Upstream (WP-02 depends on these)**
* Bun's `with { type: "file" }` asset embedding and the plugin load filter on `ripgrep/binding.ts`.
* The ripgrep 15.1.0 release archives and their published checksums.
* A working extractor per platform: `System32\tar.exe` on Windows (no `PATH` dependency), `tar` on macOS/Linux, `unzip` for zips.
* `Global.Service` for the cache root; `Environment.spawner` as the execution seam.

**Downstream (depend on WP-02)**
* `packages/core/src/filesystem/search.ts` and the search tool — both consume `Ripgrep`.
* The desktop packaging pipeline (`electron-builder.config.ts`, `afterPack`).
* The 4 GB validation work (WP-04/WP-05) and the resource governor (WP-07): T12's measurement feeds them.
* WP-16 (macOS runtime verification) inherits T7's unexecuted cells.

**Coordination**
* R01 has landed, so T1 no longer blocks anything; **R04 is the next eligible task** and unblocks R05, R06 and R07. T12 must coordinate with WP-04 rather than duplicate its accounting.
* **URL-independence track — do not duplicate.** The parallel track in `docs/url-independence/` already specifies outbound-request auditing: `WP-URL-01` records every outbound attempt during cold boot and idle, and `WP-URL-06` / `10-SECURITY-PERFORMANCE-RELEASE-GATES.md` §3 require zero outbound connections at release, captured with a network monitor or HTTP interceptor. WP-02's R06 (offline assertion) and R12 (no network in the release build) must reuse that method and reference it, not introduce a second, weaker one. WP-02's own recorded evidence for "no outbound request" is a closed-port proxy run, which the evidence document itself labels as **not a packet capture**.
* The unrelated working-tree changes (project sidebar, connect dialog, session list, deleted `doc/*` screenshots) are **out of scope** and must not be swept into the WP-02 commit. `bun.lock` is **in** scope (R6): its only hunk is WP-02's own dependency line.
* **Ordering hazard:** T3 makes an unresolved target fatal and T5 removes the cold-cache fetch, so landing both before the archive source is pinned breaks release builds on a clean machine. Answer Q3 and pre-seed the pinned archive **before** enabling either, or land T5 with a transitional warning.

---

## 12. Effort estimate

| Task | State | Effort |
| --- | --- | --- |
| T1 Land the change set | **COMPLETE** (R01, commit `ba76e99`) | 0.5 d |
| T2 SEA/Node path decision (+ implementation) | Decision | 0.5 d (decision) + 1–2 d if in scope |
| T3 Fail builds with no ripgrep for a release target | Outstanding | 0.5 d |
| T4 Build-time guarantee + packaging inspection for the embedded rg | Outstanding | 1 d |
| T5 Offline release build (no fetch on a cold cache) | Outstanding | 1 d |
| T6 Unwritable-cache fallback, with content verification and failure classification | Outstanding | 0.5 d |
| T7 Windows ARM64 / macOS runtime verification | Outstanding (hardware) | 1 d per platform |
| T8 Automated cancellation test | In tree (partial) | 0.5 d |
| T9 Offline assertion hardening | In tree (partial) | 0.5 d |
| T10 Codepage-safe extraction fix + path-shape tests | **COMPLETE** (R02 fix, R03 tests) | 1 d |
| T11 Binding mismatch rejection test | In tree (partial) | 0.5 d |
| T12 Search-index memory bound (measure, then decide) | Outstanding | 1–2 d |
| T13 Licence coverage for non-desktop distributions | In tree (partial) | 0.5 d |
| T14 Document offline behaviour and overrides | New doc | 0.5 d |
| T15 Cache success only, so a repaired environment recovers | Outstanding | 0.5 d |

**Total:** ~9–11.5 days of work on this machine, excluding platform hardware. The already-shipped implementation (in-tree portion) accounts for roughly 2.5–3.5 days of that total, of which one known defect (R1) still has to be fixed.

### Questions requiring decisions

* **Q1 (blocks T2):** do any distributed artifacts come from the Node/SEA build, and must they search offline? A "yes" adds 1–2 days; a "no" closes T2 as a no-op but should be recorded so the gap is not rediscovered later.
* **Q2 (shapes T3/T4):** should a release build be *hard-failed* when a target has no ripgrep (recommended), or remain a warning with a runtime PATH fallback?
* **Q3 (shapes T5):** where does the build-time archive come from in CI — a warmed `packages/cli/.cache/ripgrep`, or an artifact store keyed by the pinned hash?
* **Q4 (shapes T6):** if the cache cannot be written, is executing the verified embedded copy directly acceptable, or must every run first be installed into the cache for auditability?
* **Q5 (scopes T12):** is the 100 000-file non-VCS index cap acceptable on 4 GB hardware, or must it be configurable before the 4 GB gate runs?
* **Q6 (shapes T1/§5):** does `@openbots/cli` need `@openbots/core` at runtime, or only for `script/`? Every `cli/src` file avoids it today and the repo keeps script-only dependencies in `devDependencies` (`@opencode/script`, `@openbots/protocol`), so the recommended correction is to move it — leaving it in `dependencies` adds a runtime edge the CLI does not use.

### Recommendation for implementation readiness

**Ready to continue, with R04 first.** The core design is implemented, committed (`ba76e99`) and has recorded Windows x64 evidence; the resolution order, hash pinning, trust rules, argv-only execution, non-ASCII extraction and offline behaviour are all in place and match this plan. Landing (T1/R01) and the Windows extraction defect (T10/R02+R03) are done, so the work that remains is not redesign: the **injection seam** (R04), the **loudness gap** (R10, R11), the **artifact-parity and build-reproducibility gap** (R13, R12), the **robustness and coverage holes** (R05–R09), the **licence and documentation work** (R14, R15), and **measuring memory** before touching limits (R16).

Two answer-dependent conditions replace the earlier blanket "do not begin implementation until Q1 is answered": **Q1 gates only R13** (the Node/SEA artifact), and **Q3 gates only R12** (no network in the release build). R04–R11 and R14–R16 are safe to start now. Every implementation task still needs its own explicit authorization; this plan authorises nothing by itself.
