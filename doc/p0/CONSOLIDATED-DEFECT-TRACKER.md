# P0 consolidated defect tracker — Gate 0 audit

Status values: **NOT STARTED**, **IN PROGRESS**, **IMPLEMENTED**, **VERIFIED**, **FAILED**, **BLOCKED**.
`IMPLEMENTED` is never read as `VERIFIED`; a claim needs a command and its output in this repository.

Base for every measurement below: `origin/main` at `9c61d890` (2026-11-21), worktree
`.worktrees/OB-p0-consolidation`, branch `fix/OB-p0-consolidation`, host Windows 11 / Bun 1.4.4.
macOS was not available on this host; nothing is claimed for it.

## 1. Repository audit (Gate 0)

| Fact | Evidence |
| --- | --- |
| `origin/main` = `9c61d890`, 32 commits ahead of the pre-existing checkout | `git fetch origin main`, `git rev-list --left-right --count origin/main...HEAD` = `32 0` |
| The pre-existing checkout was on `fix/OB-project-folder-icons` with unrelated untracked files (`appprojopenbots-dev.tmpsnk/`, `doc/fix/security/46b1f620c424/`) and 40 other worktrees | `git status`, `git worktree list` — left untouched; work continues in a separate worktree |
| PR #114 (`feature/OB-build-execution`) is merged | `git log --all --grep="#114"` → `51733042` |
| PRs #119 and #120 (`fix/OB-p0-runtime-stabilization`) are merged | merge commits `904f6f5d`, `d68b72d0`; they carry the sandbox scratch-path and drive-mapping fixes |
| PRs #121, #122 and #123 are **audit documents only** | their merge commits point at `27a9e3b6`, `9f296935`, `a116be7a`, each `docs: add the … gate A audit`; `git ls-tree` on `origin/main` finds no `script_execute`, Java-analysis or SQL-analysis source |
| `build_verify` is a real registered tool | `packages/core/src/tool/plugin/build.ts`, registered by `packages/core/src/plugin/internal.ts`, exercised by `packages/core/test/tool-build-integration.test.ts` |

Classification: `doc/audit/*/GATE-A-AUDIT.md` describes architecture, not shipped features. Workstreams
E, F and G are therefore **NOT STARTED** in implementation terms regardless of the merged PR numbers.

## 2. Workstream status

| ID | Item | Priority | Status | Evidence / blocker |
| --- | --- | --- | --- | --- |
| A1 | npm/Node execution, `NODE_OPTIONS`, scratch path | P0 | **VERIFIED (Windows, this pass)** | Re-executed rather than trusted: launcher rebuilt (sha256 `eba44f5d…b151cc`) and all 7 npm cases pass through `build_verify` (§5) |
| A2 | Windows sandbox drive allocation and recovery | P0 | **IMPLEMENTED this pass** | `Entry.pid` was recorded and never read, so a mapping whose owner died was kept whenever its directory survived. Recovery now consults the recorded owner; 3 new cases in `test/sandbox-drive.test.ts`. Real crash/kill and two-instance concurrency still have unit coverage only. Residual environment state in §7. |
| A3 | Launcher provenance and integrity | P0 | IN PROGRESS | Development path records `sourceDigest`; packaged path unverified |
| A4 | Java and Maven execution | P0 | BLOCKED | Machine-wide JDK is not grantable to an AppContainer; a per-user JDK install needs user approval |
| A5 | macOS confinement and execution | P0 | BLOCKED | No macOS host; `runtime.ts` correctly refuses every plan on Darwin |
| B | `build_verify` execution evidence | P0 | IMPLEMENTED; duplicate-evidence defect open | Tool + production-interface tests exist; D-06 (duplicate blocked-command evidence) not started |
| C | Context budget, compaction, security | P0 | PARTIALLY VERIFIED | See C-01…C-04 |
| C-01 | Legacy `opencode` identifiers in outbound headers | P0 | **VERIFIED FIXED** | `bun test test/session-compaction.test.ts` → 26 pass / 0 fail on `9c61d890`; `App.make()`/`App.useragent()` are OpenBots (`packages/core/src/app.ts`). The Gate A audit's failure no longer reproduces. |
| C-02 | Desktop compaction action, usage indicator, status | P1 | NOT STARTED | TUI-only today |
| C-03 | Model-aware token estimation and pre-dispatch overflow check | P1 | NOT STARTED | `util/token.ts` is `length / 4`; overflow is detected after provider rejection |
| C-04 | Compaction security: summaries untrusted, redaction, retention | P0 | IN PROGRESS | Additive compaction and `tool-output.ts` redaction/truncation exist; no regression test proves a summary cannot override instructions |
| D1 | Database agent references nonexistent tools | P0 | **IMPLEMENTED this pass** | Fixed in `packages/core/src/builtin-agent.ts`; catalogue held `sql`, `schema-inspection`, `query-plan`, `migrations`, none registered. Gate: `test/builtin-agent-tools.test.ts` |
| D2 | Remaining legacy `opencode` identifiers (paths, temp dirs, watchers) | P0 | IN PROGRESS | Confirmed live: skill watcher subscribes to `~/.config/opencode/skills`; test temp roots are `opencode-core-test-*`; `packages/core/src/plugin/skill/opencode.md` |
| D3 | Agent configuration consistency | P0 | **IMPLEMENTED this pass** | The same gate validates tool references, delegation targets and duplicate declarations. Provider/model availability and skill/plugin enablement remain open. |
| E | `script_execute` | P1 | NOT STARTED | Architecture only (`doc/audit/script-execution/GATE-A-AUDIT.md`) |
| F | Java codebase analysis | P0 | NOT STARTED | Architecture only; the existing parser extractor (`parser/extract/java.ts`) is syntax-only |
| G1 | Offline SQL analysis | P0 | NOT STARTED | Architecture only |
| G2 | Live database connectivity | P0 | BLOCKED | Depends on G1 and the database security acceptance requirements; unrestricted SQL execution stays disabled by design |

## 3. D1/D3 root cause and correction

**Confirmed defect.** `BuiltinAgent.definitions` is product data consumed twice: it is rendered into the
agent's system prompt as `Recommended tools: …` (`packages/core/src/plugin/agent.ts#withGuidance`) and it
feeds `AgentSelection` phrase scoring. Every specialist advertised tools that no plugin registers:
`git`, `sql`, `schema-inspection`, `query-plan`, `migrations`, `selenium`, `postman`, `kibana`, `grafana`,
`datadog`, `cloudwatch`, `dependency-scanner`, `secret-scanner`, `zap`, `browser`, `documents`, `pdf`,
`office365`, `sharepoint`, `google-drive`, `jenkins`, `github`, `azure-devops`, `docker`, `kubernetes`,
`aws`, `jira`, `confluence`. The registry's real surface is `read`, `edit`, `write`, `patch`, `grep`,
`glob`, `shell`, `todowrite`, `question`, `build_verify`, `skill`, `knowledge-base`, `spreadsheet`,
`subagent`, `webfetch`, `websearch`, the `code_*` symbol tools, the `playwright_*` browser-automation
tools and the `openbots`/`browser` Code Mode namespaces.

The Database specialist was the worst case: it was told to use four SQL tools that do not exist while its
permissions deny `edit`/`write`, so it could only fall back to reading files and shelling out.

**Correction.** Each catalogue now lists only registered tools, chosen for the specialist's role
(`code_*` symbol tools replace the imaginary `sql`/`migrations` tools, `playwright_*` replaces
`browser`/`selenium`). No tool was created, stubbed or made to report success.

**Validation gate.** `packages/core/test/builtin-agent-tools.test.ts` boots the production instance
graph, awaits plugin activation, reads `Tool.Service.list()` and asserts that every recommended name is
registered (`missing` must be empty) plus that delegation targets are declared specialists and no
catalogue repeats a tool. It is a real registry comparison, not a copy of the catalogue.

## 4. Acceptance criteria for this pass

1. No built-in agent references an unregistered tool — asserted against the live registry.
2. The assertion fails when a bad name is reintroduced (verified by temporarily restoring `sql`).
3. Existing agent profile, selection and delegation behaviour is unchanged.
4. `bun run check` passes from the repository root.
5. Unrelated working trees and uncommitted user files are untouched.

## 5. Verification ledger

| Check | Command | Result |
| --- | --- | --- |
| Compaction suite (C-01) | `bun test test/session-compaction.test.ts` in `packages/core` | 26 pass, 0 fail |
| Agent catalogue gate | `bun test test/builtin-agent-tools.test.ts test/builtin-agent.test.ts` | 13 pass, 0 fail |
| Gate negative control | same gate with `sql` restored temporarily | fails as intended (§4.2) |
| A1 npm production integration (re-run) | `bun run --cwd packages/core build:sandbox-launcher`; `bun test test/tool-build-integration.test.ts -t "npm"` | launcher built; **7 pass, 0 fail**, 47.5 s total, 3.2–12.5 s per case |
| Drive lifecycle after the npm runs | `bun test test/sandbox-drive.test.ts test/builtin-agent-tools.test.ts` | 14 pass, 0 fail |
| A2 residue after those runs | `subst`; `ls "$TEMP" | grep -E "^ob-sbx-|^openbots-tool-"` | no `ob-sbx-*` scratch tree from this run; **residual pre-existing state in §7** |
| Full lint/typecheck | `bun run check` | **34/34 tasks successful**, exit 0 (`check` = `lint` + `typecheck`) |

## 6. Residual findings on this host (not caused by this pass)

Measured before and after the verification runs:

- `subst` reports ten mappings `M:`–`V:` → `D:\`, while the ledger `%TEMP%\openbots-sandbox-drives.json`
  is `[]`. `M:` resolves, so these consume ten of the fourteen allocator letters. Because no ledger
  entry exists, `reconcile` cannot attribute them, and they are indistinguishable from a user's own
  mapping, so they were **not** removed. Effect while present: four letters remain for concurrent
  sandboxed executions.
- Twenty `%TEMP%\openbots-tool-*` trees remain, all dated before this pass. They survived the earlier
  builds' cleanup, which is why the owner-based recovery above matters: each such tree kept its
  letter until its directory disappeared.
- The skill watcher still subscribes to `~/.config/opencode/skills` (D2), and test temp roots are named
  `opencode-core-test-*`. Both are application-owned legacy identifiers.

Classification: the stale `M:`–`V:` mappings are **suspected** OpenBots leftovers with **no** attached
ledger evidence. They are reported, not guessed at; clearing them is a user decision
(`subst <drive>: /d`).

## 7. Next actions

1. A2: integration test for real-process crash and two-instance concurrent drive allocation.
2. A3: packaged-launcher provenance comparison.
3. C-02/C-03: desktop compaction action and a pre-dispatch budget check.
4. D2: move application-owned paths, watchers and temp roots to the OpenBots namespace, with an explicit
   legacy-read migration.
5. B: unique execution IDs and duplicate-evidence suppression with retry preserved.
6. E/F/G: implement from their Gate A audits; G2 stays blocked until G1 and its security gates pass.
7. A4/A5: blocked on user approval for a per-user JDK and on macOS infrastructure.
