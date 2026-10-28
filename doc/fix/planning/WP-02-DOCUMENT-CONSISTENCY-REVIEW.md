# WP-02 — Documentation Consistency Review

**Repository:** `D:\app\proj\opencode-dev`
**Branch:** `compact-sidebar` · **HEAD verified during this review:** `ba76e99c4681cff333685d5d7b92be51fda63e8c` (`fix(ripgrep): bundle verified offline search assets`)
**Working tree during this review:** dirty — **68 entries** at the start (29 modified + 17 deleted tracked paths, 22 untracked, **nothing staged**), **70** after the two evidence-document edits in §3.5–§3.6; the count immediately after R01 was 66, so nothing changed in the tree except documentation
**Environment:** Windows 11 x64
**Date:** 2026-10-27
**Mode:** Documentation review and correction only. **No production source file and no test source file was changed, nothing was staged, and no commit was created.**

This document reconciles the WP-02 planning record with the current repository state. It is the
canonical current status for WP-02; the plan and evidence documents keep their historical text and
point here.

---

## 0. Verified current state

Everything in this section was re-checked in the working tree during this review, not copied from an
earlier report.

| Fact | Value | How verified |
| --- | --- | --- |
| HEAD | `ba76e99c4681cff333685d5d7b92be51fda63e8c` | `git rev-parse HEAD` |
| `ba76e99` contents | 18 paths, 1324 insertions / 108 deletions, no deletion staged | `git show --stat ba76e99` |
| WP-02 paths dirty | **none** — every landed WP-02 path is clean | `git status --porcelain -- <WP-02 paths>` → empty |
| Index | empty — nothing staged | `git diff --cached --name-only` → 0 |
| Working tree | 68 entries: 29 modified, 17 deleted tracked, 22 untracked | `git status --porcelain` |
| Deleted tracked paths | exactly the 17 `doc/*.png`/`.jpg` screenshots | `git status --porcelain \| grep '^ D'` |
| WP-02 suites | **42 pass, 0 fail** (15 + 11 + 16), 135 `expect()` calls | `cd packages/core && bun test test/ripgrep-binary.test.ts test/ripgrep.test.ts test/tool-search.test.ts` |
| `@openbots/core` in the CLI | **`devDependencies`** (line 58), `workspace:*` | `packages/cli/package.json` |
| Cache key | `ripgrep/<VERSION>-<first 16 hex of the executable hash>` | `packages/core/src/ripgrep/release.ts` → `cacheKey` |
| Windows extraction | stages the archive under an ASCII name, directory passed as `cwd`, no `-C` | `packages/core/src/ripgrep/archive.ts` → `extractWindows`, `stageArchive` |
| R04 seam | **absent** — `configured` still takes only `{ bin, workspace }` | `packages/core/src/ripgrep/binary.ts` |
| R10 gate | **absent** — line 145 is still `if (!ripgrep) console.warn(...)` | `packages/cli/script/build.ts` |
| R13 asset | **absent** — `node-assets.ts` collects no ripgrep | grep for `ripgrep` in `packages/cli/script/node-assets.ts` |
| R15 document | **absent** — `docs/ripgrep-offline.md` does not exist | `ls` |
| R12 fetch | **present** — unconditional fetch on a cold cache | `packages/cli/script/ripgrep.ts` → `resolveRipgrep` |

**WP-02 status: PARTIAL / IN PROGRESS.** R01, R02 and R03 are complete; R04–R16 are not started;
T7 (platform runtime cells) is hardware-blocked.

---

## 1. Documents reviewed

Read in the order requested, plus four supporting documents reached from them.

| # | Document | Role | State found |
| --- | --- | --- | --- |
| 1 | [WP-02.md](../evidence/WP-02.md) | Evidence: the initial implementation, Windows x64 runtime matrix, packaging verification | Committed. Historical results intact; two self-descriptions stale (8 tests; dependency classification) and its rollback section obsolete |
| 2 | [WP-02-R02.md](../evidence/WP-02-R02.md) | Evidence: the Windows Unicode extraction defect, fix, 7 tests, mutation check | Committed. §8 risk 8 ("still uncommitted") and §9/§10 superseded |
| 3 | [WP-02-R01.md](../evidence/WP-02-R01.md) | Evidence: the scoped commit itself | Untracked. Accurate; carries the doc-staleness warning that this review acts on |
| 4 | [WP-02-PLAN.md](./WP-02-PLAN.md) | The design-level implementation plan, T1–T15 + Q1–Q6 | Stale in its status framing, T1/T10 states, test counts, cache-key width and readiness recommendation |
| 5 | [WP-02-REMAINING-TASKS.md](./WP-02-REMAINING-TASKS.md) | The execution decomposition, R01–R16 + T-by-T review | Stale in §1, T1, Q6, the acceptance figures; R04–R16 carried no status and T7 was not labelled hardware-blocked |
| 6 | [PLANNING-QUEUE.md](./PLANNING-QUEUE.md) | The cross-work-package queue | Partly updated already (WP-02 row); stale HEAD/tree counts, phase A, §5.1, §6 and the WP-03 readiness wording |
| — | [01-REPOSITORY-INSPECTION.md](./01-REPOSITORY-INSPECTION.md) | Repository inspection feeding the queue | Contained current-tense "WP-02 is not committed" statements and inspection-time counts |
| — | [WP-01.md](../evidence/WP-01.md) | Prior work package evidence | Historical only; not corrected (its 63-entry preflight describes its own session) |
| — | [../OpenBots_Implementation_Plan.md](../OpenBots_Implementation_Plan.md), [../OpenBots_Detailed_Issue_Fix_Plan.md](../OpenBots_Detailed_Issue_Fix_Plan.md) | Master queue and issue register | Out of scope for this pass; their WP-02 references are pointers, not WP-02 status records |
| — | [docs/url-independence/](../../../docs/url-independence/) | Parallel track (`WP-URL-01`…`WP-URL-06`) | Contains **no** ripgrep content; overlaps WP-02 only on outbound-request auditing |

---

## 2. Contradictions found

Numbering follows the ten classes the review was asked to check. "Where" lists the document that
carried the statement; every item was resolved in §3.

| # | Class | Where | What it said | Current fact |
| --- | --- | --- | --- | --- |
| C1 | WP-02 described as not committed | `WP-02-PLAN.md` §0 and §3.2 item 1; `WP-02-REMAINING-TASKS.md` §1 item 1; `WP-02-R02.md` §8.8; `01-REPOSITORY-INSPECTION.md` (search §, capability row, §14 item 1) | "already exists in the working tree and is not committed… a branch switch, stash, or reset loses it"; "The work is still uncommitted. This is now the largest risk in WP-02." | Committed as `ba76e99`, 18 paths; no WP-02 path is dirty |
| C2 | Unicode extraction described as still broken | `WP-02-PLAN.md` §2.7, §3.2 item 9, §7.1 row 13, §8 criterion 15, T10 state, compatibility risk; `WP-02-REMAINING-TASKS.md` §1 item 2, §3 W1/W2, T10 | "Any non-ASCII path fails"; "Currently fails — R1, fix in T10"; "Implementation required: yes — highest priority code change" | Fixed by R02 (ASCII staging + `cwd`), proven by R03's mutation-checked tests, committed in `ba76e99` |
| C3 | Old HEAD and dirty-tree counts presented as current | `WP-02-PLAN.md`, `WP-02-REMAINING-TASKS.md` headers (`64d1b89`, "50 listed entries"); `PLANNING-QUEUE.md` header and §5.1 ("75 entries"); `01-REPOSITORY-INSPECTION.md` §1 | `64d1b8999771a42a9472e8bd4a45f56a15bb4a32`; 75 / 63 / 50 / 39 entries | HEAD `ba76e99`; working tree **68** entries (29 modified + 17 deleted + 22 untracked). 75 was the pre-R01 count, 50 and 39 were sub-counts of it |
| C4 | Outdated test counts | `WP-02.md` §1 and §7; `WP-02-PLAN.md` §2.6; `WP-02-REMAINING-TASKS.md` §1, R01/R02 acceptance | `ripgrep-binary.test.ts` = 8 tests / 8 pass / 143 lines; suites = 19 pass | **15** tests / 291 lines; the three WP-02 suites = **42 pass, 0 fail** (re-run this review) |
| C5 | Dependency vs devDependency description | `WP-02-PLAN.md` §5 row and T1 text; `WP-02-REMAINING-TASKS.md` Q6; `WP-02.md` §1 | "Placed in `dependencies`"; "the current in-tree change adds it to `dependencies`"; "a build-time dependency" | R01 applied Q6 first: `@openbots/core` is in **`devDependencies`** (verified on disk) |
| C6 | Outdated R01/R02/R03 execution instructions | `WP-02-PLAN.md` T1 (commit message, 17 paths, "Outstanding"); T10 ("Outstanding… contains a known defect"); `WP-02-REMAINING-TASKS.md` R01/R02 acceptance ("19 pass") | Instructions to perform work already performed | R01–R03 complete; outcomes recorded (message `fix(ripgrep): …`, **18** paths, 42 pass) |
| C7 | WP-03 readiness ambiguity | `PLANNING-QUEUE.md` §0 ("may be scheduled for a detailed plan and implementation"), WP-03 row and block ("ready to be planned and run"), §6 | READY implies it may be implemented | WP-03 is **planning-ready but not authorized for implementation**; the queue's status vocabulary now says so explicitly |
| C8 | T1–T15 vs R01–R16 numbering | `WP-02-PLAN.md` (T-numbers) vs `WP-02-REMAINING-TASKS.md` (R-numbers) | Two task lists that overlap without stating their relationship; the plan's §12 recommends "T1 first" while the review's §11 recommends "R01 first" | One mapping table added to the plan; **R01–R16 is canonical for execution**, T10→R02+R03, R04 is the seam three others need, T7 stays T7 |
| C9 | Conflicting sequence recommendations | `WP-02-PLAN.md` §12 final paragraph ("Do not begin implementation until Q1 is answered") vs `WP-02-REMAINING-TASKS.md` §11 (R01 → R02/R03 → R04 → R05/R06…) vs `WP-02-R01.md` §7 ("Next: R04") | A blanket Q1 gate on starting anything | Q1 gates **only R13**; Q2 gates R10/R11; Q3 gates R12; R04 is next and gates R05–R07; R08, R09, R16 run in parallel with R05–R07 |
| C10 | Duplicated work with the URL-independence track | `WP-02-PLAN.md` §5 (one reference row), §11; `PLANNING-QUEUE.md` | WP-02's offline/network assertions appear independent of the URL track's outbound-request auditing | The URL track already specifies cold-boot/idle outbound auditing (`WP-URL-01-NETWORK-BASELINE.md`) and zero-connection release verification (`WP-URL-06`, `10-SECURITY-PERFORMANCE-RELEASE-GATES.md` §3) via a network monitor or HTTP interceptor. R06/R12 must reuse that method; WP-02's own "no outbound request" evidence is a closed-port proxy run that its own document labels **not a packet capture** |
| C11 | Committed set described inconsistently | `WP-02-R02.md` §10 ("17 paths"), `WP-02-R01.md` §2 ("18 paths") | 17 vs 18 paths for the same commit | 18: the 17 recorded plus `packages/desktop/electron-builder.config.test.ts`, whose strict `extraResources` assertion the licence resource invalidated |
| C12 | Cache-key width | `WP-02-PLAN.md` §2.1 order 4 | `<version>-<hash12>` | `cacheKey` uses the **first 16** hex characters (`release.ts`) |
| C13 | "Two resolution implementations live in the tree" | `01-REPOSITORY-INSPECTION.md`, ripgrep risks | The HEAD downloader and the working-tree resolver coexist | After `ba76e99` only one resolver exists on the branch; that risk applies only to a revert |

---

## 3. Corrections applied

Six documents were edited. No document's **recorded** test result, measurement or platform cell was
altered, and no evidence finding was deleted: superseded statements are marked, resolved, or answered
by a dated status block.

### 3.1 [WP-02-PLAN.md](./WP-02-PLAN.md)

1. Header split into **HEAD when written** (`64d1b89`) and **HEAD now** (`ba76e99`).
2. A dated revision callout added to §0 stating that the change set is landed, that §2.7's defect is
   fixed, and that where statements below are historical they are marked.
3. §0's "already exists in the working tree and is **not committed**" corrected to "exists and is
   committed as `ba76e99`".
4. **New subsection "Task numbering — T1–T15 versus R01–R16"** with the full mapping and the current
   state of each pair (C8).
5. §2.1 cache-key width corrected to 16 hex characters (C12).
6. §2.6 test table updated to 291 lines / 15 tests with the historical figures preserved; the
   recorded-results paragraph now separates the historical figures from the **current 42 pass, 0
   fail** re-run (C4).
7. §2.7 retitled "(R1, **historical — fixed by R02**)" with a current-status paragraph; the finding is
   preserved as the historical record (C2).
8. §3.2 item 1 (uncommitted) and item 9 (extraction regression) struck through and resolved (C1, C2).
9. T1 marked **COMPLETE (2026-10-27)** with an "Outcome" bullet recording the actual message, the
   18-path set and the file that the licence resource invalidated.
10. T10 marked **COMPLETE** as R02 + R03, with an Outcome bullet that records which path shapes are
    asserted and which are **not** (long path, drive letter).
11. §7.1 rows 12 and 13 corrected — non-ASCII now **Passed (mutation-checked)**, spaces/mixed
    Unicode **partly met**, long-path and drive-letter explicitly flagged as unasserted.
12. §8 criterion 15 marked met (R02/R03).
13. §5 rows for `archive.ts` (staging + `cwd`, POSIX branch intentionally different) and
    `packages/cli/package.json` (now `devDependencies`) corrected (C2, C5).
14. §5's URL-track row and §11 gained the "URL-independence track — do not duplicate" rule (C10).
15. §10 rollback step 2 marked historical (it only applied while T1 was outstanding).
16. §12 table: T1 and T10 states corrected; the readiness paragraph replaced so that Q1 gates only
    R13, Q3 gates only R12, and **R04 is named as next** (C6, C9).

### 3.2 [WP-02-REMAINING-TASKS.md](./WP-02-REMAINING-TASKS.md)

1. Header split into HEAD when written / HEAD now; a **"Current status (2026-10-27, after R01/R02/R03)"**
   table added above the historical §1 text (R01–R03 complete, R04–R16 not complete, T7 hardware
   blocked, Q1–Q4 not approved, Q5 open, Q6 applied, WP-02 PARTIAL).
2. §1's three blockers corrected in place: items 1 and 2 struck through and resolved, item 3 kept
   (the artifact surface is genuinely still uneven) (C1, C2).
3. §1's evidence table: the 19-pass and 50-entry rows kept as historical with the current figures (42
   pass; 68 entries) beside them (C3, C4).
4. T1 marked **COMPLETE (2026-10-27)** as R01, with the "Missing: the commit" bullet labelled
   historical.
5. T7 marked **HARDWARE BLOCKED (confirmed 2026-10-27)**; §7's "Not scheduled" note says the same.
6. Q1, Q2, Q3, Q4: an explicit **"Status: NOT APPROVED — no authorization recorded"** line, with the
   tasks each one gates. Q5 marked open and not an approval gate. **Q6 marked APPROVED and APPLIED**
   by R01 (C5, C7-adjacent).
7. **R04–R16 each gained a `Status: NOT COMPLETE (2026-10-27)` line with the concrete check that
   established it** (seam absent; `checksum_mismatch` unreachable in tests; plain `Error` from
   `install()`; `Effect.cached` still memoizing failures; no `AbortController` in the test file; the
   `console.warn` at build.ts:145; no ripgrep manifest; the unconditional fetch; no node asset; `files:
   ["bin"]`; no `docs/ripgrep-offline.md`; no RSS figure).
8. R01/R02 acceptance figures annotated as historical (42 pass today).
9. §7 dependency map: R01–R03 marked consumed, R04 named next.
10. §11 execution order: steps 1 and 2 marked **DONE**, step 3 marked **NEXT**, with R08/R09/R16 noted
    as parallelisable and the sequence-conflict resolution stated (C9).
11. §12 flagged as describing the pre-R01 review pass.

### 3.3 [PLANNING-QUEUE.md](./PLANNING-QUEUE.md)

1. Header now records both HEADs and the **current 68-entry** working tree (C3).
2. §0's **READY** definition now states that planning readiness is not an implementation grant; the
   "exactly one READY" line says "planning-ready, not yet authorized" (C7).
3. WP-03's row and block: **planning-ready only**, with an explicit go-ahead required before the
   runner and report are built; its dependency text no longer waits on all of WP-02 (C7).
4. WP-02 block: the pre-commit review condition marked **done** (R01), R1 blocker marked **RESOLVED**,
   Q6 marked applied, and Q1/Q2/Q3 mapped to R13/R10-R11/R12 with "not approved" stated (C1, C2, C5, C9).
5. A **URL track** note added to WP-02 (C10).
6. Phase A row marked **COMPLETE** with both exit gates met; ordering rule 1 replaced with the
   discharged condition plus a new rule that WP-02 continues in parallel (C1, C9).
7. §5.1 working-tree caution corrected to 68 entries, with the offline-ripgrep stream recorded as
   committed and none of the remaining entries a WP-02 path (C1, C3).
8. §6 rewritten into two separate answers: WP-03 is the next eligible **work package** and is
   planning-ready only; **WP-02 R04** is the next eligible **task**, with WP-02 still PARTIAL (C7, C9).

### 3.4 [01-REPOSITORY-INSPECTION.md](./01-REPOSITORY-INSPECTION.md)

1. §1 state table keeps the inspection-time HEAD and 75 entries and adds the current HEAD and 68
   entries, plus a dated callout (C1, C3).
2. The ripgrep work stream in the three-group list is labelled **now committed as `ba76e99`**.
3. The ripgrep "What is missing" bullet ("it is **not committed**") struck through and resolved (C1).
4. The "two resolution implementations" risk resolved, with the revert caveat kept.
5. The documentation-subsystem risk about uncommitted WP-02 work corrected: the assumption now holds
   for the landed portion, WP-02 as a whole is still PARTIAL, and the tree still carries 68 entries.
6. Capability row 6 updated: offline bundling committed; macOS/Linux/Windows-ARM64 cells unexecuted.
7. §14 item 1 updated: the ripgrep stream is committed; the CLI-connection and project-sidebar streams
   remain uncommitted (C1, C3).

### 3.5 [WP-02.md](../evidence/WP-02.md) — dated note only

A **"Current status"** block added under the header. It lists the four superseded self-descriptions
(8 tests; 8 pass; the dependency classification; the `git checkout --` rollback) against their current
facts and points here. §1's "8 tests", §7's "8 pass, 0 fail" and every recorded matrix cell are
**unchanged** — they were correct for the revision the document records. §11's rollback line gained
an inline historical marker only.

### 3.6 [WP-02-R02.md](../evidence/WP-02-R02.md) — appended section only

A new **§11 Status update** records: §8 risk 8 (uncommitted) is resolved by `ba76e99`; R04 is the next
task; the commit message and the 18-path set differ from §10's proposal (C11); and §6's 15-pass result
re-verified. Sections 1–10 are untouched.

### 3.7 Not corrected, by design

* **WP-01.md** — its 63-entry preflight is that document's own historical state.
* **Master plan and issue register** — they reference WP-02 but do not hold WP-02 status.
* **Any recorded test result, platform cell, hash, size or timing figure.** Where a figure is
  outdated it is labelled historical and the current value is given beside it.

---

## 4. Technical guarantees — what is actually established

Step 4 asks whether the documents distinguish these nine dimensions. They partly do; the table below
is the reconciliation, with **unverified** meaning no evidence in the record supports the claim as
stated. No security issue is claimed fixed here: the only defect in scope (C2) was fixed and tested
earlier, in R02/R03, and this review changed no code.

| Dimension | What is established | Status |
| --- | --- | --- |
| **Hash-verified bundled binary** | Two-part guarantee: `locate()` compares the binding's `version`/`sha256` with the pinned table for the running platform, and `install()` hashes the embedded file's bytes against `target.executable` before installing. Covered by the pinned-table test and the corrupt-cache test | **Verified in code and tests.** Caveat: a byte mismatch raised inside `install()` currently surfaces as `invalid_binary` with an empty `searched` list, not `checksum_mismatch` (R07) — the hash check is real, the *classification* is not yet correct |
| **System-PATH binary trust** | Structural checks only: absolute, `.exe` on Windows, `realpath`, regular file, executable bit on POSIX, and **never inside the workspace** (`inside()`). No hash comparison is possible | **Verified in code.** Documented as a trust boundary; the "workspace-planted `rg` refused" case has a test. The same holds for `OPENCODE_RIPGREP_PATH` |
| **Development download** | Opt-in only (`OPENCODE_RIPGREP_DOWNLOAD=1`), refused when `OPENCODE_CLIENT=desktop`, archive hashed before extraction, `tar`-free on the packaged path. Refusal cases have tests | **Partly verified.** The refusals are tested; the **successful** download path is not covered by an automated test (it needs the network), and its only Windows evidence is manual (WP-02.md §8) |
| **Packaged runtime download** | The download branch sits after the bundled-resource branch and refuses the desktop client; package builds embed the asset so the branch is unreachable in practice | **Verified in code (branch order + env guard), not enforced by construction.** The guard is a process environment variable, which the plan itself calls the only barrier. R06 exists to test the packaged claim positively |
| **Build-time download** | `resolveRipgrep` fetches from GitHub when `packages/cli/.cache/ripgrep` is cold, then verifies archive and executable hashes before embedding | **Verified to still happen (R12 open).** Hash verification is verified in code; the fetch being unconditional is a known gap, not a documented guarantee |
| **Windows ACL protections** | None of the POSIX protections are active on Windows: `privateDirectory()`/`validate()` use mode `0o700` and a `process.getuid()` comparison that only runs when the platform reports a uid, and `chmod` on Windows toggles the read-only bit | **Verified in code that the checks are conditional.** The replacement protection claimed in W3 — "the user-profile ACL plus the pinned hash" — is a **design argument with no test or measurement**: mark the ACL half **UNVERIFIED**. The pinned-hash half is verified |
| **Non-ASCII extraction behaviour** | Windows stages the archive under an ASCII name and passes the directory as `cwd`; the staged copy is removed in `finally`. Seven tests cover ASCII, spaces, Chinese, mixed Unicode, both archive placements and corrupt-archive cleanup; the mutation check fails on the pre-fix code | **Verified (R02/R03).** Scope limits: only Windows is fixed; POSIX intentionally keeps an absolute path in argv; and **long-path and drive-letter shapes remain UNVERIFIED** even though the plan's T10 acceptance criterion asks for all four shapes |
| **Node/SEA artifact coverage** | `collectNodeAssets` collects no ripgrep and `build-node.ts` never embeds one, so any SEA artifact resolves through explicit path, PATH or a verified cache and otherwise reports the typed error | **Verified absent by inspection (R13 open).** The supporting claim that `publish.yml` distributes `opencode-node-cli-*` comes from reading the workflow, not from running it — treat the *distribution* half as **unverified**, the *no embedded ripgrep* half as verified |
| **Untested platforms** | Windows ARM64, macOS x64/ARM64 and Linux archives were checksum- and architecture-verified but never executed; the table says so per cell | **Verified as unexecuted.** T7 is hardware-blocked and no cell is reported as passing anywhere in the record |

Additional claims carried by the documents that this review could not confirm from the repository:

1. **"No outbound network request" for the packaged path** — evidenced by pointing `HTTP(S)_PROXY`/
   `ALL_PROXY` at a closed port with an empty cache, which the evidence document itself labels "not a
   packet capture". **UNVERIFIED as a network claim**; the proxy run supports it only weakly. The URL
   track's interceptor/network-monitor method would settle it (C10).
2. **musl ARM64 embeds a glibc-linked `rg`, and this "matches the previous downloader's mapping, so it
   is not a regression"** — the current mapping is verified in `release.ts`; the claim about the
   previous downloader was **not re-verified** in this pass.
3. **"Tool-level hint concatenation is type-checked, not separately asserted"** — the mapping is
   verified in `ripgrep.ts`; the behaviour is not covered by a test, so any claim that a user sees the
   hint end-to-end remains **UNVERIFIED**.
4. **4 GB memory behaviour** — no measurement exists; R16 is open. Any memory statement about the
   100 000-entry index is **UNVERIFIED**.
5. **`effect@4.0.1` memoization of failures** — the pattern `Effect.cached(resolve(...))` is verified in
   `binary.ts`, and the library claim is recorded in `WP-02-REMAINING-TASKS.md` T15 with a file
   reference. Not re-derived in this pass: treat the *code shape* as verified and the *library
   internals* as reported-but-not-re-checked.

**Nothing in this review claims a security issue is fixed.** No production code was changed; the only
security-relevant changes in the record are R02's extraction fix (tested, mutation-checked) and R01's
commit, both from earlier tasks.

---

## 5. Decision register — Q1–Q6

Approval statuses reflect what is recorded in the repository. **No authorization for Q1–Q4 exists in
any document reviewed, so they are not marked approved.**

| Q | Question | Recommended answer | Approval status | Dependent tasks | Risk if unresolved |
| --- | --- | --- | --- | --- | --- |
| **Q1** | Must the Node/SEA CLI (which publishes slice into `opencode-node-cli-*`) search offline, or may it require `rg` on PATH? | **In scope** — embed the executable for distributed Node targets; otherwise document the PATH requirement | **NOT APPROVED** — no authorization recorded | **R13** directly; **R14** (licence scope) behind it | Released npm/SEA artifacts keep shipping without ripgrep and without a signal; the desktop app and CLI behave differently for the same feature |
| **Q2** | Should a release build **hard-fail** when a target has no ripgrep, or keep warning? | **Hard-fail for release channels, warn for development** | **NOT APPROVED** — changes when CI fails | **R10**, and **R11** behind it | Silent degradation survives, which is the exact failure mode WP-02 exists to remove: a build that embedded nothing is indistinguishable at runtime from one that works |
| **Q3** | Where does the build-time archive come from once the fetch is conditional? | **A pinned artifact store keyed by the pinned hash**, with the warmed `packages/cli/.cache/ripgrep` as the local fallback | **NOT APPROVED** — infrastructure choice | **R12** (and the ordering hazard with **R10**) | R10+R12 landed without a deterministic source break every release build on a clean machine; the archive must be pre-seeded first |
| **Q4** | When the cache cannot be written, may the verified embedded copy be executed in place? | **Allow it, but only after hashing the embedded file at execution time**, never for the cache or PATH branches; a mismatch stays fatal | **NOT APPROVED** — security-relevant policy | **R07** | A read-only profile leaves search dark even though a verified bundled binary exists (the current behaviour); the alternative — a fallback that skips hashing — would break the integrity guarantee |
| **Q5** | Is the 100 000-file index cap acceptable on 4 GB hardware? | **Keep it; revisit only after R16 measures** | **Open — not an approval gate.** No measurement exists yet | **R16**; feeds WP-04/WP-05 | Low: the cap already bounds the worst case. Changing it without numbers would trade a known bound for an unknown one |
| **Q6** | Is `@openbots/core` a runtime dependency of the CLI? | **Move it to `devDependencies`** | **APPROVED and APPLIED** — R01 moved it before committing; verified in `packages/cli/package.json` (line 58) | **R01** (closed) | Closed. Leaving it in `dependencies` would have published a runtime edge no `cli/src` file uses |

---

## 6. Remaining implementation tasks

WP-02 is **PARTIAL**: 3 of 16 R-tasks are complete. None of the following may be started without its
own explicit authorization.

| Task | Objective | Depends on | Status |
| --- | --- | --- | --- |
| **R04** | Make the binding injectable (`configured({ bin, workspace, binding? })`) | R01 ✅ | **NOT COMPLETE — next** |
| R05 | Binding mismatch rejection test (`checksum_mismatch` for stale version/hash) | R04 | NOT COMPLETE |
| R06 | Offline assertion hardening (a bound asset never reaches the download branch) | R04 | NOT COMPLETE |
| R07 | Read-only cache fallback, failure classification, executable-bit restore (W5) | R04, Q4 | NOT COMPLETE |
| R08 | Cache success only, so a repaired environment recovers | R01 ✅ | NOT COMPLETE |
| R09 | Automated cancellation test | R01 ✅ | NOT COMPLETE |
| R10 | A release build fails without ripgrep | R01 ✅, Q2 | NOT COMPLETE |
| R11 | Embedding manifest and packaging inspection | R10 | NOT COMPLETE |
| R12 | No network in the release build | R10, Q3 + a pre-seeded archive | NOT COMPLETE |
| R13 | Ripgrep for the Node/SEA artifact (or a recorded decision) | R01 ✅, Q1 | NOT COMPLETE |
| R14 | Licence notices for CLI artifacts | R13 | NOT COMPLETE |
| R15 | Document offline behaviour (`docs/ripgrep-offline.md`) | R07 | NOT COMPLETE |
| R16 | Measure search-index memory (no change yet) | — (parallel) | NOT COMPLETE |
| T7 | Platform runtime cells (Windows ARM64, macOS, Linux) | hardware | **HARDWARE BLOCKED** |

**Execution notes:** R05–R07 wait on R04; R08, R09 and R16 depend on nothing but authorization and can
run in parallel with R05–R07. R10 must precede R11, and both R10 and R12 must wait for Q2/Q3 and the
pre-seeded archive.

**WP-02 completion gate** (from `WP-02-REMAINING-TASKS.md` §9): all thirteen criteria, including the
two documentation items (R15) and the memory figure (R16); `bun run typecheck:tsc` and `bun run check`
must be re-run after the last code change of each task.

---

## 7. Recommended next task

**R04 — Injectable ripgrep Binding.**

* **Why:** it is the smallest remaining task (0.25 d) and the only one that unblocks three others
  (R05, R06, R07). It touches one function signature — `configured` in
  `packages/core/src/ripgrep/binary.ts` gains an optional `binding` defaulting to the compile-time
  binding — and changes no behaviour when the parameter is omitted. Without it, no test can reach the
  bundled-resource branch, the `checksum_mismatch` branch, or the unwritable-cache fallback, which is
  why R05–R07 are currently untestable rather than merely unwritten.
* **Acceptance:** existing tests unchanged and green (**42 pass, 0 fail** today); a trivial case
  resolves through an injected binding; `cd packages/core && bun typecheck` and `bun run
  typecheck:tsc` stay green.
* **Constraints:** no production behaviour change when `binding` is omitted; keep the compile-time
  default so a packaged build is unaffected; do not fold R05/R06/R07 into this task.
* **Not authorized here.** This review recommends R04; it does not permit it. Implementation starts
  only on an explicit instruction.

The other dependencies worth surfacing soon: **Q2** and **Q3** are prerequisites for R10/R12 and should
be answered together with the archive pre-seed decision, and **Q1** is the only thing standing between
R13 and a decision.

---

## 8. Scope verification

| Requirement | Result |
| --- | --- |
| No production source file changed | **Confirmed** — the only files written are the seven Markdown documents listed in §3, all under `doc/fix/`. `git status --porcelain` still shows the same modified/deleted tracked set (29 modified, 17 deleted, all `doc/*` screenshots) and none is a source file |
| No test source file changed | **Confirmed** — `packages/core/test/ripgrep-binary.test.ts` and every other test path are clean (`git status --porcelain -- packages/core/test ...` → empty) |
| No Git staging occurred | **Confirmed** — `git diff --cached --name-only` → 0 entries |
| No commit created | **Confirmed** — HEAD is still `ba76e99c4681cff333685d5d7b92be51fda63e8c`, the R01 commit |
| Unrelated working-tree changes intact | **Confirmed** — the 17 screenshot deletions, the modified provider/sidebar/session/protocol/client paths and the untracked CLI-connection feature are all still present and untouched. The entry count moved 68 → 70 during this review, and both additions are the evidence documents edited in §3.5/§3.6. Against the 66 entries recorded immediately after R01, the drift is 2 entries and neither is a source file |
| No production claim manufactured | **Confirmed** — §4 marks six claims unverified and does not assert any security fix |

**Limitations of this review.** It verified facts by reading the working tree, running the three
existing test suites once, and inspecting Git. It did not re-run the full repository gates
(`bun run check`, `bun run typecheck:tsc`), the CLI build, or any packaging step, because no code
changed; the gate results quoted here are R01's, taken from `WP-02-R01.md` §5. It did not re-verify
the pinned hashes against upstream, re-derive the `effect@4.0.1` memoization behaviour, or run any
platform cell. Where the documents disagree with the tree, the tree wins and the document is
corrected in §3.
