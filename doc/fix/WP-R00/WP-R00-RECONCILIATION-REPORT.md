# WP-R00 — Repository Reconciliation and Baseline Stabilization

Windows 11 x64 · Bun 1.4.4 · 2026-11-25
Scope: reconciliation, recovery, verification, documentation. No new product features.

---

## 1. Authoritative repository

| Item | Value | Evidence |
|---|---|---|
| Repository root | `D:/app/proj/openbots-dev` | `git rev-parse --show-toplevel` |
| Alternative copy | `D:/app/proj/openbots` — **does not exist** | `ls -d` returned nothing |
| Remote | `https://github.com/b20vineeth/openBots.git` | `git remote -v` |
| Sibling working copy | `D:/app/proj/openbots-marketplace` (separate repository, catalog only) | directory listing |
| Registered worktrees | 96 (`git worktree list`) | see §2 |
| Branch before reconciliation | `fix/OB-knowledge-document-visualization-closure` | `git branch --show-current` |
| HEAD before reconciliation | `0a4befa416b0d594a8083e7affd955d243edfae6` | `git rev-parse HEAD` |
| `origin/main` at fetch | `22f00cecee39cfde0a437b2bbf540bd4135f8cd8` | `git rev-parse origin/main` |
| Relationship | HEAD **is an ancestor** of `origin/main`, 0 ahead / 9 behind | `git merge-base --is-ancestor`, `git rev-list --left-right --count` |

`D:/app/proj/openbots-dev` is the authoritative development repository. There is no second checkout to
reconcile against, and no repository-selection error to undo: the previously audited branch had already been
merged into `main` as PR #195 before this package started.

### 1.1 The baseline the previous audit described is stale, not wrong

The audit recorded HEAD `0a4befa4` and 34/34 root verification. Both still hold, but `origin/main` now carries
nine further commits that the audit did not see:

```
22f00cec Merge pull request #195 (knowledge/document visualization closure)
b4ee66a6 Merge pull request #193 (autonomous verification correction)
bfe33694 merge: origin/fix/OB-autonomous-verification-correction
9db1861f chore(docs): resolve tracker conflict after main merge
f45b8dbb Merge pull request #194 (docs: marketplace readiness audit)
1a08dd32 docs(marketplace): record the evidence-based marketplace readiness audit
e46f5102 docs(verification): record WP-FIX-09F acceptance evidence
826e8b40 test(verification): add production autonomous correction regression
ca6db891 feat(verification): complete autonomous error investigation and correction
```

Those nine commits add `core/src/session/correction.ts`, `core/src/session/review.ts`, schema contracts for both,
three new core suites and one JVM build fixture — i.e. the WP-FIX-09F work the previous audit classified as
"planned". **The audit's WP-FIX-09F gap is closed on current main**; its "autonomous correction not implemented"
finding is superseded, not wrong at the time.

---

## 2. Working tree protection

Nothing was reset, cleaned, stashed, deleted or force-pushed. The state found at the start was:

| Path | State | Disposition |
|---|---|---|
| `doc/fix/drive-lifecycle/test-evidence.json` | modified, mtime 2026-11-24 23:02 (outside this session) | **preserved untouched, not staged** |
| `.w/` | untracked container holding 14 registered worktrees (`.w/r07`, `.w/r08`, `.w/sched`, …) | preserved; these are live worktrees, not generated junk |
| `appprojopenbots-dev.tmpsnk/` | untracked stray directory (a mis-joined path name) | inspected, left in place; recorded for storage cleanup |
| `doc/audit/OPENBOTS-*.md` | untracked audit reports from the previous pass | adopted into this package and updated |
| `doc/audit/screenshots/settings/*` | untracked settings-run evidence | preserved as verification evidence |
| `doc/fix/security/*` | untracked security evidence directories | preserved as verification evidence |

The branch switch to `fix/OB-repository-baseline-reconciliation` was safe because the audited branch was fully
contained in `origin/main` (fast-forward ancestry, zero unique commits) and the modified file is identical in
both trees, so no local change was overwritten.

---

## 3. Historical pull request reconciliation

195 pull requests have been used on this repository. **194 are merged; one (#134) was closed unmerged** and was
an integration branch, not a deliverable. There is no open PR carrying approved-but-unmerged work.

The packages named in the WP-R00 brief map to these PRs:

| Brief | PRs | Head → base | Status |
|---|---|---|---|
| #171 secure extension runtime | #171 `fix/OB-extension-isolation` | `343eac37` → `main` | merged `9c1add58` |
| #172 browser automation / screenshots | #172 `feature/OB-browser-p0` | `db5daa24` → `main` | merged `b1aeab0f` |
| #173 multi-agent routing | #173 `feature/OB-multi-agent` | `207072e4` → `main` | merged `da3be1ca` |
| #174 task lifecycle / rollback | #174 `feature/OB-task-lifecycle` | `3559cf89` → `main` | merged `c1666cec` |
| #175 skills management | #175 `feature/OB-skill-export` | `1a6bf937` → `main` | merged `a07053c4` |
| #176 scheduler | #176 `feature/OB-background-scheduler` | `14ae17a2` → `main` | merged `8ce346a5` |
| #177 log analysis / RCA | #177 `feature/OB-log-diagnostics` | `e4769eca` → `main` | merged `b8b6223a` |
| #178 code intelligence | #178 `feature/OB-code-impact` | `eb3e71b7` → `main` | merged `cace05dc` |
| #179 knowledge retrieval | #179 `feature/OB-knowledge-context` | `7e54f02b` → `main` | merged `e76776e4` |
| #180 document generation | #180 `feature/OB-document-intelligence` | `ae77079d` → `main` | merged `c4bebc1b` |
| #181 integration regression | #181 `feature/OB-r11-integration` | `48c7bde3` → `main` | merged `75f02cc7` |
| #182 release engineering | #182 `feature/OB-13-release-engineering` | `4e579b1d` → `main` | merged `c75c702b` |
| #183 corrective runtime/security | #183 `fix/OB-fix-03-extension-runtime` | `a2024cca` → `main` | merged `91c817f2` |
| #184 scheduler background execution | #184 `fix/OB-scheduler-background-execution` | `f26c2f0f` → **#183 branch** | merged `594bb263` |
| #185 unified capability discovery | #185 `fix/OB-unified-tool-discovery` | `30b4b6ca` → **#184 branch** | merged `2d90d1e1` |
| #186 code intelligence and documents | #186 `fix/OB-code-intelligence-knowledge-documents` | `550a19e3` → **#185 branch** | merged `a0724705` |

Newer related PRs forming the current main line:

| PR | Head | Merge | Note |
|---|---|---|---|
| #187 token optimization | `22905a54` | `b29a97a8` | off `main` |
| #188 unified capability discovery closure | `4bb68872` | `daadcf62` | **re-lands #185 content** |
| #189 extension runtime closure | `bf0a72de` | `e27db63a` | **re-lands #183/#184 content** |
| #190 phase-1 P0 defects | `e55a350b` | `4bbd2ef3` | |
| #191 scheduler/workflow closure | `213fa92b` | `152e3d2f` | **re-lands #184 scheduler content** |
| #192 multi-agent task recovery | `167c156b` | `fe43117c` | |
| #193 autonomous verification correction | `bfe33694` | `b4ee66a6` | |
| #194 marketplace readiness docs | `1a08dd32` | `f45b8dbb` | |
| #195 knowledge/document visualization closure | `0a4befa4` | `22f00cec` | current main line |

---

## 4. Root cause of the "missing implementation" reports

**The defects were real, and the cause was merge topology, not lost work.**

#183–#186 were pushed as a **four-deep stacked chain**: each PR targeted the branch below it in the stack
instead of `main`. GitHub records each merge as successful, and each PR shows "Merged", so every report that
read PR state concluded the work had landed. Only the bottom of the stack (#183, `91c817f2`) ever touched
`main`:

```
main ──● 91c817f2 (#183)
         └─● 594bb263 (#184 merged into fix/OB-fix-03-extension-runtime)
             └─● 2d90d1e1 (#185 merged into fix/OB-scheduler-background-execution)
                 └─● a0724705 (#186 merged into fix/OB-unified-tool-discovery)   ← never merged to main
```

Ancestry check on those merge commits:

| Commit | In `origin/main`? |
|---|---|
| `91c817f2` (#183) | **YES** |
| `594bb263` (#184) | NO |
| `2d90d1e1` (#185) | NO |
| `a0724705` (#186) | NO |

So three of the four "merged" PRs delivered nothing to `main`. The content was later re-landed — correctly this
time, as single PRs off `main` — by #188, #189, #191 and the WP-FIX-09 series. That re-landing is why the
feature surface looks complete while the original commits are absent: the implementations were **superseded by
equivalent, differently-SHA'd commits**, not lost.

This is also why no squash-vs-merge confusion applies: `main` never received these commits at all, so there is
nothing to find by patch-id.

---

## 5. Commit ancestry verification

Twelve historical corrective commits named in the brief:

| Commit | Subject | In `origin/main` |
|---|---|---|
| `a0309950` | fix(core): restore the tool cancellation contract and current capability context | **YES** |
| `97d00a9b` | docs(r11): record WP-FIX-01 and WP-FIX-02 results | **YES** |
| `ee85b9d1` | fix(desktop): bound extension mailbox frames and refuse Windows device paths | **YES** |
| `bda66972` | test(desktop): verify sandbox enforcement in the production app | **YES** |
| `e9a2ebef` | test(desktop): repair the production queue suite | **YES** |
| `a2024cca` | docs(r11): record WP-FIX-05 multi-agent and queue verification | **YES** |
| `8372ee45` | test(scheduler): verify scheduled execution in the production app | **NO** |
| `f26c2f0f` | docs(scheduler): record WP-FIX-06 verification and closed-desktop blocker | **NO** |
| `30b4b6ca` | docs(integrations): record WP-FIX-07 capability audit | **NO** |
| `550a19e3` | docs(intelligence): record WP-FIX-08 code intelligence audit | **NO** |
| `a6392b8b` | feat(knowledge): index Excel and CSV documents and refuse duplicate uploads | **YES** |
| `0a4befa4` | fix(app): clean knowledge UI lint debt and record WP-FIX-09H evidence | **YES** |

Branch-completeness sweep: every closure branch that was expected to be integrated has **zero** commits outside
`main`:

```
fix/OB-fix-03-extension-runtime                      0
fix/OB-extension-runtime-closure                     0
fix/OB-scheduler-workflow-closure                    0
fix/OB-unified-capability-discovery-closure          0
fix/OB-multi-agent-task-recovery                     0
fix/OB-autonomous-verification-correction            0
```

Only the abandoned stack carries work outside `main`:

```
fix/OB-scheduler-background-execution                2  (8372ee45, f26c2f0f)
fix/OB-unified-tool-discovery                        3  (+30b4b6ca)
fix/OB-code-intelligence-knowledge-documents         4  (+550a19e3)
```

**Conclusion: exactly four commits were ever approved-but-unmerged, and they are bounded to that stack.**

---

## 6. Missing implementation recovery

### 6.1 Recovered — scheduler production E2E (`8372ee45` → `d7952652`)

| Item | Value |
|---|---|
| Files | `packages/desktop/e2e/scheduler/schedule.spec.ts` (165 lines), `playwright.config.ts` (15 lines) |
| Why it is genuinely missing | `git ls-tree origin/main -- packages/desktop/e2e` has no `scheduler/` directory; no equivalent spec exists under any other path |
| Why it is safe to recover | it adds two new files, touches no product source, weakens nothing, and duplicates no existing service |
| Compatibility | its harness dependencies all exist on current `main`: `../quote/harness` (`createProjectAt`, `client()`, `capture`), `../support/quote-provider`, `../support/evidence-{reporter,global-setup}.ts` |
| Integration correction applied | the lost commit shipped no `test:e2e:scheduler` script, so the recovered suite would have been unrunnable; the script was added to `packages/desktop/package.json` for parity with the other 19 suites |

What the suite proves that no other suite does: a schedule created through the server API is claimed and
executed by the **server-side ticker**, not by a renderer — the one property a closed window cannot fake — plus
pause semantics and `pending` accounting.

### 6.2 Superseded — the three report commits

`f26c2f0f` (WP-FIX-06), `30b4b6ca` (WP-FIX-07) and `550a19e3` (WP-FIX-08) are documentation. Their subjects are
covered on current `main` by reports that were written afterwards against a newer baseline:

| Lost report | Superseding document on `main` |
|---|---|
| `WP-FIX-06-REPORT.md` (scheduler execution + closed-desktop blocker) | `doc/fix/WP-R11/WP-FIX-09C-REPORT.md` (scheduler architecture, `D-09C-01` bounded catch-up) |
| `WP-FIX-07-REPORT.md` (capabilities, skills, MCP, UTCP) | `doc/fix/WP-R11/WP-FIX-09D-REPORT.md` (capability discovery, Context7) |
| `WP-FIX-08-REPORT.md` (code intelligence, knowledge, documents) | `doc/fix/intelligence/R10-REPORT.md` + `WP-FIX-09H-REPORT.md` |

Re-adding them would create the duplicate architecture documentation §37 forbids, and would assert a baseline
(`origin/main@75f02cc7`) that is no longer current. They are recorded here instead, with their unique claims:

- WP-FIX-06's only unique artefact is the E2E spec, which **is** recovered in §6.1.
- WP-FIX-07's finding — "no defect in the audited surface; what is missing is production evidence" — is
  reproduced verbatim in WP-FIX-09D.
- WP-FIX-08's finding — Tree-sitter covers Bash/PowerShell here, no Eclipse JDT LS, no embeddings — is carried
  into `R10-REPORT.md` and into this package's defect tracker as `D-WP-R00-04`.

### 6.3 Nothing else to recover

No unreviewed or unrelated change was integrated. No historical branch was blindly merged. The 96 registered
worktrees were read for ancestry only; none was checked out into, modified or removed.

---

## 7. Duplicate architecture review

Each overlap below was traced to its consumers before being classified.

| Overlap | Verdict | Basis |
|---|---|---|
| `browser.*` (Electron `WebContentsView`) vs `playwright.*` (project-local Playwright) | **Intentional platform separation** | `browser.*` drives the shipped embedded browser through `gui-extensions`; `playwright.*` drives an external browser resolved from the *target project's* `node_modules` (`core/src/playwright/driver.ts`, `createRequire`). Different substrates, different artifacts (`.openbots/screenshots` vs `.openbots/playwright`). |
| `core/src/marketplace/*` (MCP registries) vs `core/src/plugin-marketplace/*` (npm/git) | **Intentional separation, both unreachable** | Two catalog kinds behind two `create*` factories. Neither has a protocol route or a product caller — see `D-WP-R00-02`. |
| `core/src/schedule.ts` + `server/src/schedule-ticker.ts` + `app/src/scheduler/*` | **Intentional layering** | Domain logic / execution host / presentation. The ticker lives in the detached service, so it survives a closed window — verified by the recovered suite. |
| `session/verification.ts` vs `session/review.ts` vs `session/correction.ts` | **Intentional, complementary** | Verification derives check status; review derives graded findings; correction derives the attempt ledger and stop reason. `verification` can only be *downgraded* by the other two, never upgraded — no second source of truth. |
| `plugin.install` (npm/git, in-process) vs `desktop/src/main/extension` (AppContainer) | **Genuine architectural asymmetry — security gap** | Two different trust models for two install paths. This is `D-WP-R00-01`, the P0 release blocker. |
| `packages/plugin` host vs `packages/gui-extensions` | **Compatibility adapter** | SOLID UI contribution surface layered over the plugin contract; not a second runtime. |

No legacy service was removed: every one listed above has live consumers, and removal is out of scope for a
reconciliation package.

---

## 8. Confirmed defects carried into the tracker

Re-verified against `origin/main@22f00cec` in this pass, not copied from a prior report:

| ID | Defect | Evidence on current main | Class |
|---|---|---|---|
| `D-WP-R00-01` | `plugin.install` authorizes with a client-asserted flag | `server/src/handlers/plugin.ts` passes `ctx.payload` straight to `management.install`; `core/src/plugin/management.ts` gates only on `input.approve`; line 44 states there is no per-plugin permission manifest | **confirmed security defect (P0)** |
| `D-WP-R00-02` | Marketplace unreachable | `createMarketplace` / `createPluginMarketplace` have no caller outside their own module and tests; no protocol route; no marketplace UI component | integration gap (P0) |
| `D-WP-R00-03` | Screenshots never satisfy verification | `core/src/tool/plugin/screenshot.ts` declares `verificationStatus: Schema.Literal("not_run")`, so a capture can never report anything else | integration gap (P0) |
| `D-WP-R00-04` | No Java semantic analysis | `R10-REPORT.md` audit; no JDT LS, no embeddings; syntax/symbol level only | missing capability (P0, WP-R10A) |
| `D-WP-R00-05` | Workflow automation absent | no workflow service, store or UI; only single scheduled runs exist | missing feature (P0) |
| `D-WP-R00-06` | Production Electron verification incomplete | see §9; several smoke scenarios could not be driven on this host | verification gap |
| `D-WP-R00-07` | CI cannot run at all | every job on `main@22f00cec` carries the annotation *"The job was not started because recent account payments have failed or your spending limit needs to be increased"* | infrastructure blocker (owner action) |

`D-WP-R00-01` is the highest-severity finding in this package and is **not** fixed by WP-R00: routing
installation through `ExtensionSecurity.decide()` is WP-R08A scope. Until then, third-party plugin installation
remains disabled-by-policy for marketplace use, and this is recorded as a release blocker rather than a
deferral.

---

## 9. Verification summary

Full commands, logs and verdicts: `doc/fix/WP-R00/WP-R00-VERIFICATION.md`.

Re-measured by the 2026-11-25 stability closure on `origin/main@8e73db49`; full detail in
`doc/fix/WP-R00/WP-R00-VERIFICATION.md`.

| Check | Verdict |
|---|---|
| `bun run check` (root) | **PASSED** — exit 0, 34/34 tasks |
| `bun run doctor` | **FAILED** — 12 pass / 4 warn / 2 fail (`pwsh`, `rg` missing on PATH) |
| `bun run verify:local --all --concurrency=1` | **FAILED, 8 stages red** — all environmental or pre-existing; see the verification report §8 for the stage table |
| Desktop production build (`electron-vite build`) | **PASSED** |
| Desktop unit suite | 365 pass / 2 unique failures (1 environmental, 1 stale assertion now fixed) |
| Compiled service smoke | **PASSED** after fixing `D-WP-R00-12`: the plugin now lands in a discovery root, and the teardown retries the Windows handle release |
| Production Electron suites (scheduler, lifecycle, queue, plan, sandbox, browser-app) | **PASSED — 29/29**, re-confirmed on the WP-R00A branch |
| Scheduler production E2E (`packages/desktop/e2e/scheduler/`) | **PASSED — 2/2 in 32.9 s**, `stopped=true portReleased=true` |
| App E2E stage | **FAILED — stale `e2e/utils/serve.ts` held port 3000**; re-run after freeing the port, result recorded in the verification report §9 |
| Application E2E after WP-R00A | **314 passed / 235 failed of 549, 0 unmocked requests** — D-WP-R00-18 is closed; the remainder is D-WP-R00-20 spec drift |
| Component suites after WP-R00A | **session-ui 153 passed / 1 failed**, **app 148 passed / 24 failed** once D-WP-R00-21 capped the preview workers; the remainder is D-WP-R00-22 spec drift |
| `lint:changed` on the WP-R00A files | **PASSED** — 0 problems in 7 changed files |
| `bun run check` on the WP-R00A branch | **PASSED** — exit 0, 34/34 tasks including the app and desktop typechecks |
| Packaged CLI artifact | **FAILED** — `D-WP-R00-15`, a Drive-only rendering input in the CLI build graph |
| Packaged desktop | **BLOCKED** — no `win-unpacked` build on this host |
| `lint:changed` on the touched files | **PASSED** — 0 problems |
| macOS | **NOT TESTED — BLOCKED** (no host) |
| GitHub Actions | **BLOCKED** — account billing; no job starts |

The two results that changed materially are the scheduler suite, which now passes end to end, and the compiled
service smoke, whose failure was a test-path defect rather than a product fault.

## 10. Revised execution sequence

| Order | Package | Scope | Blocked by |
|---|---|---|---|
| 0 | **WP-R00** | repository reconciliation, recovery, baseline stabilization, this report | — |
| 1 | **WP-R08A** | extension security: declared per-plugin manifest, host enforcement, server-side install authorization (`D-WP-R00-01`) | — |
| 2 | **WP-R08B** | Discover surface: protocol route, generated client, catalog UI, install → permission review → update → uninstall (`D-WP-R00-02`) | WP-R08A (a catalog without an install gate is unsafe) |
| 3 | **WP-R09A** | unified browser automation and screenshot verification (`D-WP-R00-03`) | — |
| 4 | **WP-R09B** | scheduler background execution, notifications, workflow automation (`D-WP-R00-05`) | — |
| 5 | **WP-R09C** | unified skills, MCP, UTCP, Context7 runtime reachability | — |
| 6 | **WP-R10A** | Java semantic analysis, RCA depth, autonomous-correction surfacing (`D-WP-R00-04`) | — |
| 7 | **WP-R10B** | knowledge, documents, artifacts end to end | — |
| 8 | **WP-R10C** | performance, tokens, memory, storage | WP-R10A/B measurements |
| 9 | **WP-R11** | full integration and Windows/macOS regression | CI billing; macOS host |
| 10 | **WP-13** | release engineering, signing, notarization | paid certificates, macOS host |

WP-FIX package mapping: WP-FIX-01/02/04/05/09A/09B/09D/09F/09G/09H are **delivered and verified on main** and
should be closed rather than repeated. WP-FIX-03 and WP-FIX-09C are delivered but leave the residuals listed
above. WP-FIX-06/07/08 were superseded (§6.2). No package is duplicated between rows.

## 11. Remaining blockers and owner actions

| Blocker | Owner action | Impact |
|---|---|---|
| GitHub Actions cannot start any job (billing/spending limit) | settle the payment or raise the limit in GitHub **Billing & plans**, then re-run the failed jobs on `main` | no CI signal for any package until resolved |
| `pwsh` and `rg` absent from PATH | install PowerShell 7 and ripgrep | doctor fails; PowerShell oracle and installer tests skip/fail locally |
| macOS verification | provide an authorized macOS host | macOS stays NOT TESTED; no macOS claim is made |
| Signed packaging / notarization | certificates and an Apple developer identity | WP-13 |
| App E2E stage needs a clean host | re-run `verify:local --all` with ≥8 GiB free | the stage verdict is currently inconclusive |
| 20 residual Chromium/Electron processes and 400 stale OpenBots temp directories | review and stop only the identified processes; remove only failed-run temp dirs | contaminates later local runs |

### Storage

Disk: **251.5 GiB free** of the repository drive before this package and after it; no large artifact was created.
Committed source changed by ~200 net lines. No cleanup was performed, because the only confirmed-disposable
items were the stale temp directories the doctor reports (outside the repository, owned by failed runs) and the
529 KB `appprojopenbots-dev.tmpsnk/` scratch directory, and neither was needed to unblock the baseline. The 97
registered worktrees are live development state and were left untouched. Nothing was deleted.

## 12. Delivery

| Item | Value |
|---|---|
| Reconciliation branch (merged) | `fix/OB-repository-baseline-reconciliation` → PR #196, merged in `8e73db49` |
| Reconciliation base | `origin/main@22f00cec` |
| Recovered implementation commit | `d7952652` — `test(scheduler): verify scheduled execution in the production app` |
| Stability-closure branch | `fix/OB-wp-r00-stability-closure`, based on `origin/main@8e73db49` |
| Application-regression branch | `fix/OB-wp-r00a-app-e2e-closure`, based on `origin/main@8e73db49`; pushed with its PR URL recorded in the final WP-R00A report |
| No force-push, no reset, no clean, no worktree removal, no branch deletion | confirmed |
| Untouched | `doc/fix/drive-lifecycle/test-evidence.json` (pre-existing modification), all 97 worktrees, all audit evidence |
