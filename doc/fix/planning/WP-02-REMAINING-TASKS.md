# WP-02 — Remaining Tasks (code review and hand-off)

**Repository:** `D:\app\proj\opencode-dev`
**Branch:** `compact-sidebar`
**HEAD when written:** `64d1b8999771a42a9472e8bd4a45f56a15bb4a32` · **HEAD now (verified 2026-10-27):** `ba76e99c4681cff333685d5d7b92be51fda63e8c`
**Environment:** Windows 11 x64 · Bun · Effect 4.0.1
**Mode:** Review and planning only. No production code was changed, nothing was staged, stashed, committed or reverted.
**Date:** 2026-10-27

This document reviews the ripgrep work that already exists in the working tree. It does not re-plan
WP-02 from scratch. It records what is done, what is broken, and the smallest set of tasks that can be
verified one at a time.

---

## 1. Current status

### Status as of 2026-10-27 (after R01–R06 and R08)

**PARTIAL / IN PROGRESS.** The review below is the historical record as written; two of its three blockers
have since been cleared, and the execution plan below it (`R01`–`R16`) is canonical.

| Item | Status | Evidence |
| --- | --- | --- |
| R01 Land the change set | **COMPLETE** | commit `ba76e99`, 18 paths — [WP-02-R01.md](../evidence/WP-02-R01.md) |
| R02 Windows Unicode extraction fix | **COMPLETE** | [WP-02-R02.md](../evidence/WP-02-R02.md) |
| R03 Extraction path-shape tests | **COMPLETE** (7 tests, mutation-checked) | [WP-02-R02.md](../evidence/WP-02-R02.md) §6 |
| R04 Injectable binding (test seam) | **COMPLETE** (5 tests, mutation-checked) | [WP-02-R04.md](../evidence/WP-02-R04.md) |
| R05 Binding mismatch rejection | **COMPLETE** (6 tests, mutation-checked) | [WP-02-R05.md](../evidence/WP-02-R05.md) |
| R06 Offline assertion hardening | **COMPLETE** (5 tests, mutation-checked) | [WP-02-R06.md](../evidence/WP-02-R06.md) |
| R07 Read-only cache fallback | **NOT COMPLETE** — needs Q4 approved first | §6 R07 |
| R08 Cache success only | **COMPLETE** (9 tests, mutation-checked) | [WP-02-R08.md](../evidence/WP-02-R08.md) |
| R09 Cancellation tests | **COMPLETE** (9 tests, two mutants caught; no production change) | [WP-02-R09.md](../evidence/WP-02-R09.md) |
| R16 Search-index memory | **COMPLETE** (measurement only; 48 runs, both index paths) | [WP-02-R16.md](../evidence/WP-02-R16.md) |
| R10–R15 | **NOT COMPLETE** — no evidence of implementation exists; each task carries a verification note below | this review, §4/§6 |
| T7 Platform runtime cells | **HARDWARE BLOCKED** | §4 T7, §7 |
| Q1–Q4 | **NOT APPROVED** — no authorization recorded | §5 |
| Q5 | Open, not blocking | §5 |
| Q6 | **APPROVED and APPLIED** by R01 | [WP-02-R01.md](../evidence/WP-02-R01.md) §3 |
| WP-02 overall | **PARTIAL** | this document |

**R16 is complete (measurement only, 2026-10-27). Next eligible task: R10, which waits on Q2; R07
waits on Q4, and R08, R09 and R16 are complete.**

### Historical review status (as written, before R01)

**PARTIAL.** The feature worked on the packaged Windows x64 path and was backed by recorded runtime
evidence. Three things stopped it from being complete:

1. ~~**It is not committed.**~~ **Resolved by R01** (`ba76e99`). The whole change used to live in an
   unclean tree that also holds unrelated feature work.
2. ~~**One real Windows defect.**~~ **Resolved by R02** and locked in by R03. Archive extraction used
   to pass an absolute path to `bsdtar`, which decodes arguments in the ANSI code page, so any
   non-ASCII path failed. Proven below, not inferred; the finding is kept as the historical record.
3. **The artifact surface is uneven.** The desktop app embeds ripgrep; the Node/SEA CLI that the
   release workflow also publishes does not, and no build fails when an artifact ships without it.

Current evidence, re-run during this review rather than copied forward:

| Command | Result |
| --- | --- |
| `cd packages/core && bun test test/ripgrep-binary.test.ts test/ripgrep.test.ts` | **19 pass, 0 fail** (8 + 11) — historical; **now 42 pass, 0 fail** across the three suites (15 + 11 + 16), re-run 2026-10-27 |
| `git status --short` | 50 listed entries, unchanged before and after this review — historical; **now 68 entries** (29 modified + 17 deleted tracked paths, 22 untracked), none of them WP-02 |
| Non-ASCII extraction probe (§3, W1) | **current code fails, proposed fix succeeds** |

---

## 2. Confirmed completed work

These items are implemented and verified. Do not rebuild them.

| # | Item | Evidence |
| --- | --- | --- |
| 1 | Pinned release table, version `15.1.0`, archive **and** executable SHA-256 per target | `packages/core/src/ripgrep/release.ts`; tests assert every target and both hashes |
| 2 | Six-step resolution chain: explicit path → bundled resource → PATH → verified cache → dev-only download → typed error | `locate()` in `packages/core/src/ripgrep/binary.ts` |
| 3 | Bundled resource wins over PATH, so packaged behaviour does not depend on the machine | same function, order 2 before order 3 |
| 4 | Cache entries accepted only when the bytes match the pinned executable; symlinks rejected | `verifiedCache()`, `matches()` |
| 5 | Atomic install (temp file → `fsync` → `chmod` → rename) with post-install validation | `writeExecutable()` |
| 6 | Workspace-planted binary refused, even when it is first on PATH | `trustedExecutable()` + `inside()`; covered by a test |
| 7 | Packaged runtime never downloads | order 5 refuses when `OPENCODE_CLIENT=desktop`; covered by a test |
| 8 | argv-only execution; no shell string is ever assembled | `Ripgrep.run()` and `extractArchive()` |
| 9 | Cancellation by `AbortSignal` raced against the program | `Effect.raceFirst(waitForAbort(...))` in `packages/core/src/ripgrep.ts` |
| 10 | Missing binary becomes a tool-level error carrying the remediation hint; the server stays up | `Ripgrep.run()` maps `UnavailableError` into a `Ripgrep.Error` |
| 11 | Desktop packaging ships the licences as `third-party/ripgrep` | `electron-builder.config.ts`, `extraResources` block |
| 12 | Existing search semantics unchanged | `ripgrep.test.ts` 11/11, `tool-search.test.ts` 16/16 |

---

## 3. Windows-specific defects

### W1 — Non-ASCII paths break extraction (confirmed by measurement)

`extractArchive()` calls `System32\tar.exe` as `["-xf", <absolute archive>, "-C", <absolute directory>]`
with no `cwd`. bsdtar decodes its arguments in the ANSI code page, so every non-ASCII character in
either argument becomes `?`.

HEAD did this differently on purpose (`git show HEAD:packages/core/src/ripgrep/binary.ts`): it ran
bsdtar **inside** the temporary directory with only the **ASCII archive name** in argv, with the
comment *"a profile path such as `C:\Users\用户` would otherwise reach it as `C:\Users\??`"*. The
rewrite kept the System32 `tar.exe` (correct — `tar` on `PATH` is GNU tar on Git installs and cannot
read zip) but dropped the codepage workaround.

Measured on this machine (`%TEMP%`, scratch files removed afterwards, no repository file touched):

| Case | Invocation | Result |
| --- | --- | --- |
| ASCII, current | `tar.exe -xf <abs>\payload.zip -C <abs>\out` | **OK** |
| Non-ASCII, current | same shape under `...\wp02-review-用户-测试` | **FAIL** — `Failed to open 'C:\Users\Vineeth\AppData\Local\Temp\wp02-review-??-??\payload.zip'` |
| Non-ASCII, proposed | `cwd = <dir>`, `tar.exe -xf payload.zip` | **OK** |

The failure happens even when *only* the archive path is non-ASCII, and `-C <dir>` has the same
problem, so both arguments must leave argv.

**Blast radius.** A packaged end-user install runs no `tar` at all (Bun extracts the embedded asset
and the cache install is a file copy), so shipped search is unaffected. It breaks:
- the development download whenever the cache root is under a profile with non-ASCII characters
  (`Global` puts `bin` under the user's cache directory), and
- the Windows build whenever the repository is cloned under such a path
  (`packages/cli/script/ripgrep.ts` extracts into `packages/cli/.cache/ripgrep/...`).

### W2 — The obvious fix does not cover the build call site

`cwd` + relative name only works when the archive is already in the target directory. That is true for
the development download (`download()` writes the archive into its own scratch directory) but **not**
for the build path, where the archive sits in `root` and extraction goes to `root/extracted`.

So `extractArchive()` needs to stage the archive into the extraction directory itself (Node copy — the
path never reaches argv), then run `tar -xf <basename>` with `cwd` set to that directory, then remove
the copy. That is what the successful probe above did.

### W3 — Cache "privacy" is Unix-only (document, do not fix)

`privateDirectory()` and `validate()` rely on mode `0o700` and a `uid` comparison. On Windows `chmod`
only toggles the read-only bit and `process.getuid` does not exist, so both checks are inert. Windows
protection is the user-profile ACL plus the pinned hash. This is acceptable, but it must be stated in
the documentation rather than implied by the code.

### W4 — A workspace at a drive root trusts anything on that drive

`inside()` returns `false` when the workspace is a filesystem root (`D:\`), because a root cannot
exclude anything. Consequence: opening `D:\` as a workspace trusts `D:\rg.exe`. Rare, and the
alternative (refusing all candidates) is worse. Worth one comment; no change.

### W5 — A cache file that lost its executable bit is resolved but cannot run (POSIX only)

Neither `verifiedCache()` nor the early return in `writeExecutable()` checks or restores the
executable bit; they return as soon as the hash matches. After a restore or archive round-trip on
macOS/Linux, resolution succeeds and the spawn fails with a bare `EACCES`. Irrelevant on Windows.
Natural to fold into R07 rather than schedule separately.

### W6 — Three tasks need a test seam that does not exist

> **RESOLVED by R04 (2026-10-27)** — `configured` now accepts an optional `binding`, defaulting to the
> compile-time constant. The text below is the record of the problem, not of the current code.

`configured({ bin, workspace })` is the only injection point, and it cannot supply a binding. The
binding is a compile-time constant that is `undefined` in a source checkout, so today **no test can
reach** the bundled-resource branch, the `checksum_mismatch` branch, or the unwritable-cache fallback.
R04 adds the optional parameter; R05, R06 and R07 depend on it.

---

## 4. Task-by-task review (T1–T15)

### T1 — Land the change set

* **Status: COMPLETE (2026-10-27)** as R01 — committed `ba76e99`, 18 paths (not 13), unrelated work untouched.
* **Already implemented:** the code itself. Six tracked files modified and seven new paths, all
  present and working.
* **Missing (historical):** the commit. Nothing was staged or committed at the time of this review.
* **Files:** `packages/core/src/ripgrep/{binary,archive,release,binding}.ts`, `licenses/`,
  `packages/core/src/ripgrep.ts`, `packages/cli/script/{ripgrep,build}.ts`, `packages/cli/package.json`,
  `packages/desktop/electron-builder.config.ts`, `bun.lock`, `packages/core/test/ripgrep-binary.test.ts`,
  `doc/fix/evidence/WP-02.md`.
* **Implementation required:** no code — one scoped commit.
* **Dependencies:** none. Everything else builds on it.
* **Risk:** high while unlanded. A stash or branch switch loses roughly three days of work. The tree
  also holds unrelated work, so a broad commit would mix it in.
* **Acceptance test:** `git status --short` no longer lists the WP-02 paths; the focused tests still
  pass; `git diff --numstat` for the commit matches `binary.ts` 264+/105−, `ripgrep.ts` 7+/3−,
  `build.ts` 5+/0−, `electron-builder.config.ts` 5+/0−, `cli/package.json` 1+/0−, `bun.lock` 1+/0−.

### T2 — Ripgrep for the Node/SEA artifact path

* **Already implemented:** nothing. `collectNodeAssets()` lists OpenTUI, node-pty, parcel-watcher, fff,
  photon, shell-parser and sounds — no ripgrep.
* **Missing:** the asset, or an explicit decision that it is out of scope. **Q1 is now partly
  answerable from evidence:** `.github/workflows/publish.yml` builds `opencode-node-cli-*` for
  `linux-arm64`, `linux-x64`, `darwin-arm64`, `windows-arm64`, `windows-x64` and the publish job
  downloads them. Those artifacts are distributed and they ship without ripgrep.
* **Files:** `packages/cli/script/build-node.ts`, `packages/cli/script/node-assets.ts`, and the SEA
  prelude that extracts assets to real paths.
* **Implementation required:** only if Q1 says the Node CLI must search offline.
* **Dependencies:** T1; Q1.
* **Risk:** adding an asset changes `hashNodeAssets()` for every target, which invalidates cached
  builds; the SEA prelude must materialise the file before it can be executed.
* **Acceptance test:** build the Node artifact for win x64, run it with `PATH=""` and an empty cache,
  and observe a successful search; or record a written decision that PATH is required.

### T3 — Fail a release build that has no ripgrep

* **Already implemented:** resolution is attempted per target
  (`const ripgrep = await resolveRipgrep(...)` in `packages/cli/script/build.ts`).
* **Missing:** the guarantee. Line 145 is `if (!ripgrep) console.warn("no bundled ripgrep for …")` and
  the build continues with `ripgrepPlugin(undefined)`, embedding nothing.
* **Files:** `packages/cli/script/build.ts`.
* **Implementation required:** yes.
* **Dependencies:** T1; Q2.
* **Risk:** a hard failure changes CI behaviour; a mis-set channel could block releases. Needs the
  existing channel concept rather than a new one.
* **Acceptance test:** a release build for an unresolvable target exits non-zero with an actionable
  message; a dev build warns and continues.

### T4 — Guarantee the embedding at build time, inspect it at packaging time

* **Already implemented:** `afterPack` validates that the CLI is non-empty, matches the target
  architecture via `NativeArch.verify`, that `opencode-cli.version` is non-empty, and (Windows) that
  the node-pty addon and prebuilds are valid.
* **Missing:** any assertion about ripgrep inside the CLI. Nothing fails if the plugin silently
  embedded nothing.
* **Files:** `packages/cli/script/build.ts` (emit a small manifest), `packages/desktop/electron-builder.config.ts`
  (`afterPack`), `packages/cli/script/verify-artifact.ts` (hook point).
* **Implementation required:** yes.
* **Dependencies:** T1, T3.
* **Risk:** do **not** execute the packaged CLI in `afterPack` — cross-architecture packaging produces
  foreign-architecture code the host cannot run. Inspection only.
* **Acceptance test:** packaging fails when the ripgrep manifest is absent or does not match the
  pinned table; a correct package passes; an ARM64 Windows package builds from an x64 host.

### T5 — Remove the network from the release build

* **Already implemented:** archive and executable are both hashed before use, and a mismatched archive
  is deleted.
* **Missing:** the fetch is unconditional when the cache is cold —
  `if (!(await Bun.file(archive).exists())) { … fetch(url) … }` in `resolveRipgrep`.
* **Files:** `packages/cli/script/ripgrep.ts`; possibly a pre-seed script.
* **Implementation required:** yes.
* **Dependencies:** T1; **Q3 must be answered first** (see the ordering hazard below).
* **Risk:** landing this before the pinned archive has a deterministic source breaks every release
  build on a clean machine.
* **Acceptance test:** cold cache + release channel → non-zero exit naming the expected path and hash,
  zero outbound requests; warm cache + release channel → success with the network disabled.

### T6 — Unwritable cache must not disable search

* **Already implemented:** install is atomic and verified; a corrupt cache entry is skipped and
  repaired from the bundled copy.
* **Missing:** (a) no fallback when the cache cannot be written, (b) install failures lose their
  diagnosis. `install()` throws a plain `Error`, and `resolve()`'s catch turns any non-`UnavailableError`
  into `reason: "invalid_binary"`, `searched: []`, with a hint telling the user to install ripgrep on
  PATH — the wrong advice for a read-only profile, and it omits every location that was tried.
* **Files:** `packages/core/src/ripgrep/binary.ts` (`install()`, the bundled-resource branch, the
  `resolve()` mapping).
* **Implementation required:** yes.
* **Dependencies:** T1, R04 (seam) for its tests.
* **Risk:** a fallback that executes the embedded file without hashing it would break the integrity
  guarantee. The binding carries only build-time metadata; the bytes are hashed inside `install()`, so
  the fallback must run `sha256File(embedded) === target.executable` itself.
* **Acceptance test:** point `bin` at an unwritable directory → resolution still returns a usable,
  hash-verified executable; a byte mismatch reports `checksum_mismatch` with a non-empty `searched`
  list; a filesystem failure reports a filesystem-appropriate reason.

### T7 — Execute the untested platform cells

* **Status: HARDWARE BLOCKED (confirmed 2026-10-27)** — no Windows ARM64, macOS or Linux host is
  available here, so no cell may be reported as passing. This is the one task untouched by R01–R16.
* **Already implemented:** archive and executable hashes verified for all seven table entries;
  `NativeArch.verify` confirmed each extracted executable's architecture.
* **Missing:** execution on Windows ARM64, macOS ARM64, macOS x64, Linux.
* **Files:** none; update `doc/fix/evidence/WP-02.md`.
* **Implementation required:** no — hardware.
* **Dependencies:** T1; hardware.
* **Risk:** reporting an unexecuted cell as passing. Forbidden by the plan and by this document.
* **Acceptance test:** per platform, packaged search with `PATH=""` and a cold cache, or an explicit
  "not executed".

### T8 — Automated cancellation test

* **Already implemented:** the abort race in `Ripgrep.run()`; a manual measurement (20 ms abort, settled
  in ~389 ms).
* **Missing:** any automated coverage. `packages/core/test/ripgrep.test.ts` contains no reference to
  `AbortController`, `abort` or `signal`.
* **Files:** `packages/core/test/ripgrep.test.ts`.
* **Implementation required:** tests only.
* **Dependencies:** T1.
* **Risk:** a timing-based assertion turns into a flaky test; assert on the outcome, not milliseconds.
* **Acceptance test:** a large search is aborted and the effect settles promptly; a real search with no
  abort is unaffected.

### T9 — Harden the offline assertion

* **Already implemented:** "never downloads without an explicit opt-in" and "refuses the download for
  the desktop client".
* **Missing:** a positive control proving that when a bundled asset is present, resolution never
  reaches the download branch. Today that branch is untestable because the binding cannot be injected.
* **Files:** `packages/core/test/ripgrep-binary.test.ts` (+ the R04 seam).
* **Implementation required:** tests only, after R04.
* **Dependencies:** T1, R04.
* **Risk:** a test that passes because the download flag is unset proves little; it needs the flag set
  and the desktop client unset.
* **Acceptance test:** with a bound asset and `OPENCODE_RIPGREP_DOWNLOAD=1`, resolution succeeds and
  `searched` contains no `download:` entry.

### T10 — Path and codepage safety

* **Already implemented:** nothing for this task. **It contains a defect, not only a test gap** (W1),
  and the fix sketched in the plan is incomplete for the build call site (W2).
* **Missing:** the codepage-safe invocation, the archive staging step, and the path-shape tests.
* **Files:** `packages/core/src/ripgrep/archive.ts`; callers in `packages/core/src/ripgrep/binary.ts`
  and `packages/cli/script/ripgrep.ts`; tests in `packages/core/test/ripgrep-binary.test.ts` (which
  already imports from that module).
* **Implementation required:** yes — highest priority code change in this package.
* **Dependencies:** T1.
* **Risk:** a "fix" that quotes paths into a shell string would reintroduce the injection class the
  code deliberately avoids. Keep argv arrays.
* **Acceptance test:** `extractArchive` succeeds for an ASCII path, a path with spaces, a non-ASCII
  path, and a long path; the failure case above no longer reproduces.

### T11 — Binding mismatch rejection

* **Already implemented:** the version/hash comparison in `locate()` and the `checksum_mismatch`
  reason.
* **Missing:** any test. `grep checksum_mismatch` finds it only in `binary.ts`.
* **Files:** `packages/core/test/ripgrep-binary.test.ts` (+ R04).
* **Implementation required:** tests only.
* **Dependencies:** T1, R04.
* **Risk:** none material; the branch fails closed already.
* **Acceptance test:** stale version → `checksum_mismatch`; stale hash → `checksum_mismatch`; matching
  pair → success.

### T12 — Bound search-index memory on 4 GB hardware

* **Already implemented:** an explicit cap of 100 000 entries for non-VCS directories and no cap for
  VCS checkouts; a 10-second refresh.
* **Missing:** any measurement on the target profile.
* **Files:** measurement first; possibly `packages/core/src/filesystem/search.ts` and
  `packages/gui-extensions/src/debug/metrics.ts`.
* **Implementation required:** measurement, then a decision. Do not change limits first.
* **Dependencies:** T1; coordinate with WP-04 (memory accounting) rather than duplicating it.
* **Risk:** measuring on this machine and presenting it as 4 GB evidence. It is not.
* **Acceptance test:** peak RSS recorded for a large repository, with the machine profile stated; a
  representative query returns the same results before and after any change.

### T13 — Licence notices for every redistribution

* **Already implemented:** the desktop package copies `packages/core/src/ripgrep/licenses` to
  `third-party/ripgrep`.
* **Missing:** the published CLI. `packages/cli/package.json` ships `"files": ["bin"]`, and
  `script/publish-aur.ts` installs only the project `LICENSE`. Any artifact embedding `rg` must carry
  ripgrep's MIT/Unlicense notices.
* **Files:** `packages/cli/script/build.ts` or `packages/cli/package.json`; `script/publish-aur.ts`.
* **Implementation required:** yes, once T2's scope is settled.
* **Dependencies:** T1, T2.
* **Risk:** a licence obligation missed on a public artifact.
* **Acceptance test:** inspect each built artifact for the notice files.

### T14 — Document offline behaviour and overrides

* **Already implemented:** `release.ts` comments, `NOTICE.md`, `doc/fix/evidence/WP-02.md`.
* **Missing:** `docs/ripgrep-offline.md` does not exist.
* **Files:** **NEW** `docs/ripgrep-offline.md`.
* **Implementation required:** yes (documentation).
* **Dependencies:** T1 (message text final), R07 (final reason strings).
* **Risk:** documenting a reason string that the code does not emit.
* **Acceptance test:** every documented reason string exists verbatim in `binary.ts`.

### T15 — Let a repaired environment recover

* **Already implemented:** nothing; resolution is memoized with `Effect.cached(resolve(...))`.
* **Missing:** failure retry. Verified in `effect@4.0.1`
  (`packages/core/node_modules/effect/dist/internal/effect.js`, `makeCachedUnsafe`): the cached
  `exit` is returned whenever it exists, and only *interrupted* exits are excluded from caching. So a
  transient failure — a locked cache directory, or `rg` installed a moment later — is returned for the
  life of the process.
* **Files:** `packages/core/src/ripgrep/binary.ts` (`layer` and `configured`).
* **Implementation required:** yes.
* **Dependencies:** T1.
* **Risk:** re-resolving on every search call re-stats the filesystem; keep success cached.
* **Acceptance test:** resolve against a broken environment, repair it, and resolve again in the same
  layer — the second call succeeds; a successful resolution is still served from cache.

---

## 5. Decisions Q1–Q6

### Q1 — Does the Node/SEA CLI need bundled ripgrep?

* **Status (2026-10-27): NOT APPROVED.** No authorization for this scope expansion is recorded
  anywhere in `doc/fix/`. Gates R13 only; nothing else waits on it.
* **What it means:** whether the CLI artifacts produced by `build-node.ts` must search offline, or may
  depend on `rg` being on `PATH`.
* **Recommended:** **in scope** — embed the executable for the distributed Node targets.
* **Why:** those artifacts are published (`publish.yml` builds and hands `opencode-node-cli-*` to the
  publish job), and a user without `rg` on `PATH` gets no repository search at all, with no signal that
  something is missing. The desktop app would behave differently from the npm/SEA CLI for the same
  feature.
* **Approval needed:** **yes** — scope and cost (1–2 days, plus asset-hash churn for every target).
  The cheaper alternative is to keep PATH-only behaviour and document it.

### Q2 — Should a release build hard-fail without ripgrep?

* **What it means:** `console.warn` (today) versus a non-zero exit for release channels.
* **Status (2026-10-27): NOT APPROVED.** Gates R10 (and R11 behind it).
* **Recommended:** **hard-fail for release, warn for development.**
* **Why:** silent degradation is the exact failure mode WP-02 exists to remove; a build that embeds
  nothing is indistinguishable at runtime from one that works.
* **Approval needed:** **yes** — it changes when CI fails.

### Q3 — Where does the build-time archive come from?

* **What it means:** once T5 removes the fetch, a clean machine needs the archive from somewhere
  deterministic.
* **Status (2026-10-27): NOT APPROVED.** Gates R12; answer it together with the archive pre-seed or
  release builds on a clean machine break.
* **Recommended:** **a pinned artifact store keyed by the pinned hash**, with the warmed
  `packages/cli/.cache/ripgrep` as the local fallback.
* **Why:** reproducible builds; the hash is already the identity of the artifact; no network at build
  time.
* **Approval needed:** **yes** — infrastructure choice.

### Q4 — Is executing the verified embedded copy directly acceptable?

* **What it means:** when the cache cannot be written, run the embedded file in place instead of
  copying it in.
* **Status (2026-10-27): NOT APPROVED.** Gates R07.
* **Recommended:** **allow it, but only after hashing the embedded file at execution time**, and never
  for the cache or PATH branches.
* **Why:** search should not go dark because a profile is read-only; a byte comparison preserves the
  same integrity guarantee the cache install provides. The one thing that must not change is that a
  mismatch stays fatal.
* **Approval needed:** **yes** — security-relevant policy, even though the guarantee is preserved.

### Q5 — Is the 100 000-file index cap acceptable on 4 GB?

* **What it means:** whether the non-VCS cap stays fixed or becomes configurable.
* **Status (2026-10-27): open, not an approval gate.** The recommendation stands; it depends on R16's
  measurement, which does not exist yet.
* **Recommended:** **keep it, and decide only after T12 measures.** Do not change a limit to fix an
  unmeasured problem.
* **Why:** the cap already bounds the worst case; changing it without numbers trades a known bound for
  an unknown one.
* **Approval needed:** no — technical, unless a different default is wanted.

### Q6 — Is `@openbots/core` a runtime dependency of the CLI?

* **Status (2026-10-27): APPROVED and APPLIED.** R01 moved it before committing, so
  `packages/cli/package.json` carries `@openbots/core` under `devDependencies` and `bun.lock` records
  the same single line. Verified again during this review.
* **What it meant:** the in-tree change added it to `packages/cli/package.json`
  `dependencies`, and `bun.lock` records it.
* **Recommended:** **move it to `devDependencies`.**
* **Why:** verified — **zero** files under `packages/cli/src` import `@openbots/core`; only
  `script/ripgrep.ts` does, and the repository keeps script-only dependencies in `devDependencies`
  (`@opencode/script`, `@openbots/protocol`). Leaving it in `dependencies` publishes a runtime edge
  the CLI does not use.
* **Approval needed:** no — mechanical, and it is corrected before the T1 commit so `bun.lock` stays
  consistent.

---

## 6. Remaining execution tasks

Each task fixes one issue and is verifiable on its own. They are deliberately not merged: git
operations, packaging, runtime resolution, search performance, tests and documentation stay separate.

### R01 — Land the WP-02 change set (git only)

* **Status: COMPLETE (2026-10-27)** — evidence: [WP-02-R01.md](../evidence/WP-02-R01.md). Committed as `ba76e99` on `compact-sidebar`: 18 paths (the 17 recorded here plus the stale `electron-builder.config.test.ts` assertion the config change invalidated), 1324 insertions / 108 deletions, no deletion staged, unrelated work untouched. Q6 was applied first, so `@openbots/core` is a `devDependencies` entry.

* **Objective:** make the offline guarantee a property of the branch, not of the working tree.
* **Files:** the six modified and seven new WP-02 paths, including `bun.lock`.
* **Work:** answer Q6, then commit with a scoped message. Include `build.ts`,
  `electron-builder.config.ts`, `cli/package.json`, `bun.lock`, `ripgrep.ts`, `ripgrep/binary.ts` and
  the seven new paths. **Exclude** the unrelated sidebar, connect-dialog and session-list changes and
  the 17 deleted `doc/*.png` files.
* **Depends on:** nothing. **Do this first** so the work cannot be lost.
* **Acceptance:** `git status --short` no longer lists WP-02 paths; `cd packages/core && bun test test/ripgrep-binary.test.ts test/ripgrep.test.ts` = 19 pass (reads **42 pass** today across the three WP-02 suites; the acceptance figure is historical).
* **Effort:** 0.5 d.

### R02 — Codepage-safe extraction (fix only)

* **Status: COMPLETE (2026-10-27)** — evidence: [WP-02-R02.md](../evidence/WP-02-R02.md). Windows now stages the archive under an ASCII name and passes the extraction directory as `cwd`, with `-C` and absolute argv paths removed; the staged copy is deleted in `finally`.

* **Objective:** make `extractArchive` work when any path is non-ASCII.
* **Files:** `packages/core/src/ripgrep/archive.ts`; callers in `binary.ts` and `cli/script/ripgrep.ts`.
* **Work:** on Windows, stage the archive into the extraction directory (Node `copyFile`), then
  `execFile(<SystemRoot>\System32\tar.exe, ["-xf", <basename>], { cwd: directory, windowsHide: true })`,
  removing the copy in `finally`. Drop `-C` entirely — it is an argv argument and mangles the same way.
  Keep paths out of any shell string. Apply the same shape to the POSIX branches where it is free.
* **Depends on:** R01.
* **Acceptance:** the W1 probe passes; the existing 19 tests stay green (15 + 11 today, with the 7 R03 extraction tests added).
* **Effort:** 0.5 d.

### R03 — Extraction path-shape tests

* **Status: COMPLETE (2026-10-27)** — seven tests added in `packages/core/test/ripgrep-binary.test.ts`: ASCII, spaces, Chinese, mixed Unicode, archive outside the extraction directory, archive already inside it, corrupt archive with cleanup. Mutation-checked: the two Unicode tests fail on the pre-fix code.

* **Objective:** prove R02 and keep it from regressing.
* **Files:** `packages/core/test/ripgrep-binary.test.ts` (it already imports from `archive.ts`).
* **Work:** test `extractArchive` **directly** against a real archive fixture with (a) an ASCII
  directory, (b) a directory with spaces, (c) a non-ASCII directory (`wp02-用户-测试`), (d) a long
  path. Build the fixture with `System32\tar.exe -a -c` in an ASCII location, then copy it — creating
  the archive itself under a non-ASCII path fails for the same reason. Do not assert a millisecond
  budget.
* **Depends on:** R02.
* **Acceptance:** four tests pass; removing the R02 staging step makes case (c) fail.
* **Effort:** 0.5 d.

### R04 — Make the binding injectable (test seam)

* **Status: COMPLETE (2026-10-27)** — evidence: [WP-02-R04.md](../evidence/WP-02-R04.md). `configured` takes an exported `Options` with an optional `binding`, resolution reads `input.binding ?? binding`, and five tests cover injected, absent, default and cross-instance independence. 20 pass in `ripgrep-binary.test.ts`, 47 pass across the WP-02 gate, repository `typecheck` and `check` green, and the production `ripgrepPlugin` bundle path re-verified.
* **Objective:** let tests reach the bundled-resource branch.
* **Files:** `packages/core/src/ripgrep/binary.ts` (`configured`).
* **Work:** accept an optional `binding` in `configured({ bin, workspace, binding? })`, defaulting to
  the compile-time binding. No behaviour change when it is omitted.
* **Depends on:** R01.
* **Acceptance:** existing tests unchanged and green; a trivial case resolves through an injected
  binding.
* **Effort:** 0.25 d.

### R05 — Binding mismatch rejection test

* **Status: COMPLETE (2026-10-27)** — evidence: [WP-02-R05.md](../evidence/WP-02-R05.md). Six tests cover a matching binding, a wrong version, a wrong hash, both wrong, metadata-before-read/no-execution, and cross-instance isolation; the matching case runs against the audited executable and is conditional on the build cache holding it. One diagnostic defect was corrected: the bundled branch never recorded its candidate, so `searched` was empty on a mismatch — it now pushes `bundled: <path> (<version>)` before validating. No validation rule changed.
* **Objective:** prove a stale or substituted embedded binary is refused.
* **Files:** `packages/core/test/ripgrep-binary.test.ts`.
* **Work:** with an injected binding, assert `checksum_mismatch` for a wrong version and for a wrong
  hash, and success for a matching pair whose bytes are the file on disk.
* **Depends on:** R04.
* **Acceptance:** the mismatch cases fail closed with a non-empty `searched` list.
* **Effort:** 0.25 d.

### R06 — Offline assertion hardening

* **Status: COMPLETE (2026-10-27)** — evidence: [WP-02-R06.md](../evidence/WP-02-R06.md). Five tests cover a valid embedded binding resolving **and searching** with `OPENCODE_RIPGREP_DOWNLOAD=1` and every outbound request refused, repeated resolution, an offline control probe, an invalid binding that must not reach the fallback, and cross-instance isolation with a positive download probe. Zero download attempts were observed on the embedded path; a mutant that lets the download flag bypass the bundled branch fails all five. No production change was needed.
* **Objective:** prove the download branch is unreachable when a bundled asset exists.
* **Files:** `packages/core/test/ripgrep-binary.test.ts`.
* **Work:** injected binding + `OPENCODE_RIPGREP_DOWNLOAD=1` + no `OPENCODE_CLIENT` → success, and
  `searched` contains no `download:` entry.
* **Depends on:** R04.
* **Acceptance:** the test fails if the bundled branch is moved after the download branch.
* **Effort:** 0.25 d.

### R07 — Read-only cache fallback and failure classification

* **Status: NOT COMPLETE (2026-10-27)** — verified: `install()` still throws a plain `Error`, and `resolve()` still maps any non-`UnavailableError` to `reason: "invalid_binary"` with `searched: []`.
* **Objective:** a filesystem failure must not become a permanent search outage or a misleading hint.
* **Files:** `packages/core/src/ripgrep/binary.ts` (`install()`, bundled branch, `resolve()` mapping).
* **Work:** (a) on a filesystem failure, verify the embedded file's bytes with `sha256File` and use it
  directly; (b) report a content mismatch as `checksum_mismatch` and a filesystem failure with a
  populated `searched` list and a hint that matches the cause; (c) keep the mismatch fatal; (d) while
  here, restore the executable bit on a hash-matching cache entry before returning it (W5).
* **Depends on:** R01, R04.
* **Acceptance:** unwritable cache → usable verified executable; mismatch → `checksum_mismatch`, never
  executed; filesystem failure → reason and `searched` reflect what was tried.
* **Effort:** 0.5 d.

### R08 — Cache success only

* **Status: COMPLETE (2026-10-27)** — evidence: [WP-02-R08.md](../evidence/WP-02-R08.md). `cachedSuccess` now memoizes a success for `Duration.infinity` and expires a failure immediately, so `layer` and `configured` recover after a repair while concurrent callers still join one in-flight attempt. 9 tests cover A–I, and two mutants (failure caching restored; no caching at all) each fail 3 of them.
* **Objective:** a repaired environment recovers without restarting the process.
* **Files:** `packages/core/src/ripgrep/binary.ts` (`layer`, `configured`); `packages/core/test/ripgrep-binary.test.ts`.
* **Work:** cache only successful resolution; on a cached failure, re-resolve. Keep success memoized.
* **Depends on:** R01. **Not** R07, and no decision gate.
* **Acceptance:** fail → repair → succeed in one layer; a success is not re-resolved on the next call. **Verified.**
* **Effort:** 0.5 d.

### R09 — Cancellation test

* **Status: COMPLETE (2026-10-27)** — evidence: [WP-02-R09.md](../evidence/WP-02-R09.md). Nine tests in
  `packages/core/test/ripgrep.test.ts` read the real child pids off the spawner seam and drive the abort
  from an observed stream position, so nothing depends on a sleep. They show a cancelled search settles
  as a typed failure that preserves the caller's reason, no child outlives the settle, an already-aborted
  signal spawns nothing, a sibling search is unaffected, the instance recovers, and normal completion is
  unchanged. Removing the abort race fails 8 of 9; removing the scoped acquisition fails 3. No production
  defect was found and no production code changed. **Verified.**
* **Objective:** keep the abort race from being removed silently.
* **Files:** `packages/core/test/ripgrep.test.ts`.
* **Work:** start a large search with an `AbortController`, abort it, assert the effect settles and no
  child remains. Assert the outcome, not a duration.
* **Depends on:** R01.
* **Acceptance:** the new test passes repeatedly (run it three times) and fails if the race is removed.
* **Effort:** 0.5 d.

### R10 — Release build fails without ripgrep

* **Status: NOT COMPLETE (2026-10-27)** — verified: `packages/cli/script/build.ts` line 145 is still `if (!ripgrep) console.warn(...)` and the build continues with an empty embedding.
* **Objective:** make "shipped without `rg`" impossible.
* **Files:** `packages/cli/script/build.ts`.
* **Work:** replace the `console.warn` at line 145 with a hard failure for release channels; keep the
  warning for development. Use the existing channel concept.
* **Depends on:** R01, Q2.
* **Acceptance:** release build with an unresolvable target exits non-zero with an actionable message;
  dev build warns.
* **Effort:** 0.5 d.

### R11 — Embedding manifest and packaging inspection

* **Status: NOT COMPLETE (2026-10-27)** — verified: no `opencode-cli.ripgrep.json` and no reference to a ripgrep manifest exists anywhere in `packages/**`.
* **Objective:** a desktop package cannot be produced without an embedded, pinned ripgrep.
* **Files:** `packages/cli/script/build.ts` (emit `opencode-cli.ripgrep.json`), `packages/cli/script/verify-artifact.ts`,
  `packages/desktop/electron-builder.config.ts` (`afterPack`).
* **Work:** assert the manifest exists and matches the pinned table for the target architecture, plus
  the existing `NativeArch.verify` on the CLI. Inspection only — never execute a foreign-architecture
  artifact.
* **Depends on:** R10.
* **Acceptance:** missing/stale manifest fails packaging; a correct package passes; cross-packaging
  ARM64 from x64 works.
* **Effort:** 1 d.

### R12 — No network in the release build

* **Status: NOT COMPLETE (2026-10-27)** — verified: `resolveRipgrep` still fetches from GitHub unconditionally when `packages/cli/.cache/ripgrep` is cold; the fetch is not gated on a development flag.
* **Objective:** reproducible, offline release builds.
* **Files:** `packages/cli/script/ripgrep.ts`.
* **Work:** make the fetch conditional on an explicit development flag; otherwise fail naming the
  expected archive path and pinned hash. Keep both hash verifications untouched.
* **Depends on:** R10, **Q3 answered and the archive pre-seeded**.
* **Acceptance:** cold cache + release → no outbound request, actionable failure; warm cache + release
  → success with the network disabled.
* **Effort:** 1 d.

### R13 — Ripgrep for the Node/SEA artifact

* **Status: NOT COMPLETE (2026-10-27)** — verified: `packages/cli/script/node-assets.ts` still collects no ripgrep asset; waits on Q1.
* **Objective:** the published Node CLI either searches offline or says it cannot.
* **Files:** `packages/cli/script/node-assets.ts`, `packages/cli/script/build-node.ts`, SEA prelude.
* **Work:** per Q1 — add the executable to `collectNodeAssets` under a stable key and materialise it
  to a real path before execution; or record the decision and document the PATH requirement.
* **Depends on:** R01, Q1.
* **Acceptance:** the Node artifact searches with `PATH=""` and a cold cache, or the decision is
  recorded and the limitation documented.
* **Effort:** 1–2 d if in scope.

### R14 — Licence notices for CLI artifacts

* **Status: NOT COMPLETE (2026-10-27)** — verified: `packages/cli/package.json` still ships `"files": ["bin"]`, so a published CLI artifact would carry no ripgrep notices.
* **Objective:** every artifact embedding `rg` carries its notices.
* **Files:** `packages/cli/script/build.ts` or `packages/cli/package.json`; `script/publish-aur.ts`.
* **Work:** copy the licence directory next to the binary for each distribution that embeds it.
* **Depends on:** R13 (scope).
* **Acceptance:** each built artifact contains the verbatim notices.
* **Effort:** 0.5 d.

### R15 — Document offline behaviour

* **Status: NOT COMPLETE (2026-10-27)** — verified: `docs/ripgrep-offline.md` does not exist.
* **Objective:** support and advanced users can act on a search failure.
* **Files:** **NEW** `docs/ripgrep-offline.md`.
* **Work:** the six-step order, `OPENCODE_RIPGREP_PATH`, the development-only
  `OPENCODE_RIPGREP_DOWNLOAD`, each `UnavailableError` reason with its hint, the fact that packaged
  builds never download, and the Windows limits (W3, W4).
* **Depends on:** R07 (final reason strings).
* **Acceptance:** every documented reason string exists verbatim in `binary.ts`.
* **Effort:** 0.5 d.

### R16 — Measure search-index memory (no change yet)

* **Status: COMPLETE (2026-10-27)** — evidence: [WP-02-R16.md](../evidence/WP-02-R16.md). 48 runs, 100 000-entry cap path peak RSS **391.0 MiB** (max 400.2) and VCS path (10 000 files) **203.5 MiB**; post-release retention checked with a labelled forced-GC diagnostic; 4 GB hardware explicitly reported unverified. No production file changed; raw data in [WP-02-R16-raw.json](../evidence/WP-02-R16-raw.json).
* **Objective:** numbers before limits.
* **Files:** none to change; record in `doc/fix/evidence/WP-02.md`.
* **Work:** measure peak RSS for `FileSystemSearch` over a large repository on the 100 000-entry path
  and the VCS path, and state the machine profile.
* **Depends on:** R01; coordinate with WP-04.
* **Acceptance:** figures recorded, or explicitly reported as not measured on 4 GB hardware.
* **Effort:** 1–2 d.

---

## 7. Task dependencies

```
R01 (land)  ──┬── R02 (extraction fix) ── R03 (extraction tests)
              ├── R04 (seam) ──┬── R05 (mismatch test)
              │                ├── R06 (offline test)
              │                └── R07 (cache fallback) ── R15 (docs)
              ├── R08 (cache success only)
              ├── R09 (cancellation test)
              ├── R10 (build gate) ── R11 (packaging inspection)
              │                     └── R12 (no network)   [needs Q3 + pre-seed]
              ├── R13 (SEA asset)  [needs Q1] ── R14 (licences)
              └── R16 (memory measure)
```

**Ordering hazard (unchanged but now sharper):** R10 makes an unresolved target fatal and R12 removes
the cold-cache fetch. Landing both before the archive has a deterministic source breaks release builds
on a clean machine. Answer Q3 and pre-seed the archive before either lands, or land R12 last.

**Not scheduled:** T7 (platform runtime cells) needs Windows ARM64 and macOS hardware. It stays
blocked — **status: HARDWARE BLOCKED (confirmed 2026-10-27)** — and no cell may be reported as passing
until it runs there.

**Consumed:** R01–R06 and R08 are complete. R07 remains the next node on the robustness branch but is
gated on Q4; R09 and R16 are not gated.

---

## 8. Exact test commands

Run from the stated directory. Do not run tests from the repository root (guarded).

| Purpose | Command |
| --- | --- |
| Resolution, trust, offline, pinned table | `cd packages/core && bun test test/ripgrep-binary.test.ts` |
| Search execution and parsing | `cd packages/core && bun test test/ripgrep.test.ts` |
| Search tool integration | `cd packages/core && bun test test/tool-search.test.ts` |
| Fuzzy index | `cd packages/core && bun test test/filesystem/search.test.ts` |
| WP-02 document gate | `cd packages/core && bun test test/ripgrep-binary.test.ts test/ripgrep.test.ts test/tool-search.test.ts` |
| Packaging configuration | `cd packages/desktop && bun test electron-builder.config.test.ts` |
| Focused typecheck | `cd packages/core && bun typecheck` |
| Focused typecheck (official compiler) | `cd packages/core && bun run typecheck:tsc` |
| Repository gates | `bun run typecheck:tsc` then `bun run check` (from the repository root) |
| CLI build smoke | `cd packages/cli && bun run script/build.ts --single --skip-install --skip-web-ui` |

For the W1 probe, the failing shape is
`tar.exe -xf <absolute-non-ASCII>\payload.zip -C <directory>` and the working shape is
`cwd = <directory>` with `tar.exe -xf payload.zip`.

---

## 9. Acceptance criteria for WP-02 completion

WP-02 is complete only when all of these hold:

1. The change is committed in one scoped commit; unrelated work is untouched (R01).
2. Non-ASCII and spaced paths extract correctly on Windows (R02, R03).
3. A stale or substituted embedded binary fails as `checksum_mismatch` and is never executed
   (R05, R07).
4. A filesystem failure does not become a permanent outage; a repaired environment recovers in the
   same process (R07, R08).
5. A packaged resolution never reaches the download branch (R06).
6. A release build cannot ship an artifact without a pinned ripgrep (R10, R11).
7. A release build performs no outbound request (R12).
8. Cancellation is covered by an automated test (R09).
9. Every distributed artifact either embeds a verified `rg` or is documented as requiring it
   (R13, R15).
10. Licence notices travel with every artifact embedding `rg` (R14).
11. `bun run typecheck:tsc` and `bun run check` pass (verified after the last code change, not before).
12. Memory is measured or explicitly reported as unmeasured (R16).
13. Every platform cell is recorded as executed or not executed (T7).

---

## 10. Risks

* **Loss of unlanded work** — the single largest risk today. R01 is cheap and removes it.
* **Regression by "fixing" extraction** — a shell-quoted path or an unquoted `-C` would look fixed on
  this machine (ASCII path) and fail on a user's. The tests must use a real non-ASCII directory.
* **Integrity erosion** — any fallback that skips hashing, or any change that makes `checksum_mismatch`
  non-fatal, silently converts the guarantee into a best-effort check.
* **Packaging coupling** — the licence copy depends on the core source layout; the SEAM prelude must
  materialise the binary before exec.
* **CI breakage** — R10 and R12 together can block all releases; sequence them with Q3 and a
  pre-seeded archive.
* **False platform claims** — the matrix tempts a "verified" row for an unexecuted cell. Don't.
* **Dirty tree collisions** — 39 unrelated modified paths share this working tree; keep R01 scoped.

---

## 11. Recommended execution order

> **Revised 2026-10-27:** steps 1 and 2 are complete, and R04–R06 (the seam, its first assertions and
the offline proof) plus R08 (success-only caching) and R09 (cancellation coverage) are done. The order
below is preserved as the plan, with the consumed steps marked. **The next eligible task is R16**;
R10/R11 wait on Q2 and R07 stays blocked on Q4. Excluded from the revision: the
literal sequence was reconciled against the review document and does not conflict with it — the only
sequence correction is that step 3 can run R08, R09 and R16 in parallel with R05–R07 rather than
strictly after them.

1. **R01** — land the change (after Q6). Protects three days of work for half an hour of cost. **DONE** — `ba76e99`.
2. **R02 → R03** — fix the one proven Windows defect, then pin it with tests. **DONE.**
3. **R04 → R05, R06** — the seam plus the two cheap assertions it unblocks. **R04–R06 DONE**
   (evidence: [WP-02-R04.md](../evidence/WP-02-R04.md), [WP-02-R05.md](../evidence/WP-02-R05.md),
   [WP-02-R06.md](../evidence/WP-02-R06.md)). R08, R09 and R16 do not depend on the seam and may run in
   parallel with step 4.
4. **R07 → R08** — robustness: read-only cache and recovery. **R08 DONE** (evidence:
   [WP-02-R08.md](../evidence/WP-02-R08.md)); R07 stays blocked on Q4. R15 can follow once strings are final.
5. **R09** — cancellation coverage, so it cannot be lost later. **DONE** (evidence:
   [WP-02-R09.md](../evidence/WP-02-R09.md)); step 6 is next and waits on Q2.
6. **R10 → R11** — make a missing embedding loud, then inspect it at packaging time.
7. **R12** — only after Q3 and a pre-seeded archive.
8. **R13 → R14** — the artifact-parity and licence work, once Q1 is settled.
9. **R15** — documentation, after the reason strings stop changing.
10. **R16** — measurement; it feeds WP-04/WP-05 and should not block them. **DONE** (evidence:
    [WP-02-R16.md](../evidence/WP-02-R16.md)); the VCS path's missing entry cap is the risk it hands to
    WP-04/WP-05.

R02 remains the only task that fixes a search-behaviour defect; R05 also corrected a diagnostic gap
(a mismatch reported an empty `searched` list). Everything before R02 in this list is safety, and
everything after it is hardening.

---

## 12. Review limitations

> **Note (2026-10-27):** this section describes the review pass that produced this document, before
> R01. The tree has since changed — the WP-02 paths are committed, and unrelated work now stands at
> 68 entries (29 modified + 17 deleted tracked, 22 untracked) with nothing staged.

* No production code was modified, staged, stashed or committed. `git status --short` is unchanged.
* Platform evidence beyond Windows x64 was not produced; the archive/executable hashes and
  architectures were not re-verified in this pass.
* The W1 probe used `%TEMP%` scratch directories outside the repository and removed them; it exercised
  `System32\tar.exe` directly, not the TypeScript entry point (which takes the same arguments).
* Memory was not measured (R16).
* The Node/SEA artifact was not built in this pass; Q1's "it is distributed" conclusion comes from
  reading `publish.yml`, not from running the workflow.
