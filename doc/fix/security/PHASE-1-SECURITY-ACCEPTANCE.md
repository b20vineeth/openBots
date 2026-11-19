# Phase 1 security acceptance — OpenBots

Status: **NOT READY — release blockers open** (GitHub Actions cannot start jobs; macOS and Linux have not run).

- Reported: 2026-11-19
- Base: `origin/main` @ `6d5fef12cb1baedf1db72c7af14c47bca8e5d5af`
- Evidence of the Windows run: `doc/fix/security/e14dc07d1fe1/security-report.{md,json}` (clean tree) and
  `doc/fix/security/6d5fef12cb1a/` (the pre-fix run recorded by #80)

Every result below was produced by executing the command named beside it. Nothing is reported as verified on
a platform where it did not run.

## 1. Repository state

| Item | Value |
| --- | --- |
| `origin/main` | `6d5fef12cb1baedf1db72c7af14c47bca8e5d5af` (2026-11-19T03:06:13Z) |
| Local `main` | `481cb32d3951cec662a18b20c8b7cf46312456ce` (behind, not moved during this work) |
| Active checkout | `fix/OB-stale-owner-recovery` @ `495fc99a`, 21 commits behind `main`, left untouched |
| Uncommitted in active checkout | `?? .audit/`, `?? doc/fix/security/46b1f620c424/`, `?? packages/server/test/project-scope-lifecycle.test.ts` |
| `.audit/` | ignored by `main`'s `.gitignore` (line 52); 0 tracked paths |

### Verified pull requests

All merge commits are ancestors of `origin/main`.

| PR | Branch | Merge commit |
| --- | --- | --- |
| #68 | `feature/OB-security-provenance` | `59efd625` |
| #69 | `fix/OB-audit-ignore` | `b1e0da11` |
| #70 | `ci/OB-security-gate` | `64f2a80c` |
| #71 | `ci/OB-evidence-secret-scan` | `e4069a3b` |
| #72 | `feature/OB-session-isolation-gate` | `eaf5e34e` |
| #73 | `feature/OB-credential-gate` | `8d439556` |
| #74 | `ci/OB-security-launcher` | `ab893521` |
| #75 | `fix/OB-scope-test-timeouts` | `76a13af2` |
| #76 | `fix/OB-startup-performance` | `6d5fef12` |

### Open and unmerged branches

| Branch | State |
| --- | --- |
| `feature/OB-project-lifecycle-gate` | merged as PR #79 (`6708f57c`) while checks were failing |
| `docs/OB-phase1-security-acceptance` | merged as PR #80 (`e091acd3`) while checks were failing |
| `fix/OB-child-session-project-scope` | PR #81, open, carries the fix #79 merged without |
| `fix/OB-stale-owner-recovery` | 1 commit ahead of `main`, no PR |
| `fix/OB-sdk-workerd-bundle` | unmerged, no PR |
| `origin/fix/OB-macos-launcher` | unmerged, no PR |
| `integration/verify-phase1` | local only, unmerged |

## 2. Implementation status

| Requirement | Implemented | Tested | Windows | macOS | Linux |
| --- | --- | --- | --- | --- | --- |
| Evidence provenance (#68) | yes | yes | verified | blocked | blocked |
| `.audit/` Git protection (#69) | yes | inspected | verified | n/a | n/a |
| Cross-platform security matrix (#70) | yes | configured | verified | blocked | blocked |
| Evidence credential scan (#71) | yes | yes | verified | blocked | blocked |
| Session-to-project isolation (#72) | yes | yes | verified | blocked | blocked |
| Credential-at-rest gate (#73) | yes | yes | verified (DPAPI) | blocked | blocked |
| Windows launcher provisioning (#74) | yes | yes | verified | n/a | n/a |
| Scope-test timeouts (#75) | yes | yes | verified | blocked | blocked |
| Channel registration (#76) | yes | yes | inspected | blocked | blocked |
| Project lifecycle isolation (#79) | yes | yes | verified | blocked | blocked |
| Child-session project scope (#81) | yes | yes | verified | blocked | blocked |
| CI signing of the launcher | no | no | **blocked** | n/a | n/a |
| Electron packaged-app security | partial | no | blocked | blocked | blocked |
| Live OAuth / credential-store exchanges | no | no | unsupported | unsupported | unsupported |

`blocked` means the environment required by the requirement did not execute. It is not a pass and not a failure.

## 3. Evidence

### Commands and environment

| Item | Value |
| --- | --- |
| Command | `bun run test:security -- --out <dir>` |
| Host | `win32 10.0.26300 x64`, Bun `1.4.4`, Node `26.3.0`, `ci: false` |
| Prerequisite | `bun run --cwd packages/core build:sandbox-launcher` |
| Source | `e14dc07d` on `feature/OB-project-lifecycle-gate`, `dirty: 0` |
| Run | `14a1809f-96a3-4d10-9164-b8f60ba04e64`, 2026-11-19T04:12:37Z → 04:18:24Z (346.2 s) |
| Suite definition | `SUITE_VERSION = 3` |
| Guard | nothing blocked, nothing overridden |
| Result | **PASS**, exit 0, 486 cases / 420 pass / 0 fail / 66 skip |

This is a clean-tree run: the fix and its test are committed, so nothing outside the commit is being measured.

### Suites

| Suite | Status | Cases | Pass | Fail | Skip | Skip budget | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- |
| credentials | pass | 33 | 33 | 0 | 0 | 0 | 18 s |
| isolation | pass | 30 | 30 | 0 | 0 | 0 | 71 s |
| mcp | pass | 86 | 85 | 0 | 1 | 1 | 19 s |
| permissions | pass | 140 | 140 | 0 | 0 | 0 | 17 s |
| sandbox | pass | 172 | 107 | 0 | 65 | 65 | 218 s |
| secrets-ipc | pass | 25 | 25 | 0 | 0 | 0 | 4 s |

### Platform matrix

| Platform | Total | Passed | Failed | Skipped | Blocked | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| Windows | 486 | 420 | 0 | 66 | 0 | PASS |
| macOS | — | — | — | — | all | BLOCKED |
| Linux | — | — | — | — | all | BLOCKED |

### Skipped cases

66 skips, exactly the three documented budgets. None is counted as a pass.

| File | Skips | Budget | Reason |
| --- | --- | --- | --- |
| `test/tool-shell.test.ts` | 63 | 63 | POSIX shell cases (`sh`/`zsh`) unavailable on Windows |
| `test/file-access-escape.test.ts` | 2 | 2 | POSIX-only permission-mode cases |
| `test/mcp.test.ts` | 1 | 1 | pre-existing skip (WP-17.04) |

### Failures

None in the gate. One failure was found outside it and is **pre-existing on `main`**, not a regression from this
work: `packages/server/test/session-create.test.ts` "creates a child at its parent's location" expects 200 and
receives 400 `InvalidRequestError: A conversation outside a project needs an explicit location`, because its
first create names neither a project nor a location. It fails identically with the parent-scope fix stashed at
`6d5fef12`, and the file is not one of the gate's registered targets, so the gate has never covered it.

Two earlier runs of the same tree reported failures that did **not** reproduce and are recorded here rather
than suppressed:

1. **Missing launcher.** Before `build:sandbox-launcher`, `tool-shell` reported 40 fail / 80 skip. The shell
   tool correctly refuses to run an agent command without a verified AppContainer driver. After the build:
   64 pass / 63 skip / 0 fail. This is the security control working, and it is why PR #74 provisions the
   launcher in the CI security job.
2. **Contention timeouts.** A run started while a previously timed-out run's processes were still alive took
   440.7 s (versus 236.0 s) and reported three `test timed out` failures at the 20 s bound:
   `permission-saved.test.ts:14`, `project-scope.test.ts:95`, `project-scope-location.test.ts:89`. Re-run alone
   on an idle host: 1.7 s, 14.3 s, 12.0 s, all passing. No assertion or timeout was changed.

### Other checks

| Check | Result |
| --- | --- |
| `bun run check` | 34 of 34 tasks successful |
| `bun run scan:evidence` | `no credential shape in doc/fix/security` |
| `git check-ignore` / `.gitignore` on `main` | `.audit/` ignored at line 52, 0 tracked paths |

## 4. Security risks

**Critical — none found.** No cross-project read succeeded, no credential shape reached committed evidence, and
no other authorization boundary failed.

**High — confirmed and fixed in the patch under review**

The Phase D rule escalates a confirmed project-isolation vulnerability to P0.

*Cross-project child-session creation.* `session.create` compared only the `projectV2ID` the request named.
A request that names a `parentID` instead skipped that comparison entirely, and the child inherits its
parent's project, so a credential scoped to Alpha created a session inside Beta: **HTTP 200**, reproduced by
`project-scope-lifecycle.test.ts` before the fix and by nothing else in the gate. It is a cross-tenant write
(session creation in another project), not a demonstrated read. Fixed in PR #81 by resolving the parent and
comparing its project with the caller's scope, refusing with the same `SessionNotFoundError` an unknown
parent produces. After the fix the case returns 404 and a child under its own project's parent still returns
200. `main` at `8fc31f46` still carries the flaw: #79 was merged at 03:56:52Z carrying only its test/gate
commit, and the fix was pushed afterwards, so it is carried by PR #81 instead. That merge, like #80 at
03:58:35Z, was performed by `b20vineeth` while every required check was failing.

**High — open**

1. *CI does not execute.* Every job on `main` head `6d5fef12` failed with zero executed steps and the
   annotation "The job was not started because recent account payments have failed or your spending limit
   needs to be increased" (runs `44449043850`, `44449043800`; all 22 check runs `failure`; job logs 404). No
   green check on this repository currently means anything. Impact: the security gate is unenforced.
2. *No required checks are enforceable.* `GET /branches/main/protection` returns 403 "Upgrade to GitHub Pro or
   make this repository public to enable this feature", so branch protection and required status checks are
   not configured. Impact: a merge cannot be gated on the security job.
3. *macOS and Linux are unverified.* Keychain and file-driver credential storage, POSIX shell confinement and
   Linux service behaviour have no native evidence. Impact: no cross-platform security claim can be made.

**Medium**

4. *The CI Windows security leg runs an unsigned launcher.* `build-windows-sandbox.ts` treats `GITHUB_ACTIONS`
   as a request to sign, but the `security` job supplies no `AZURE_*` credentials and
   `script/sign-windows.ps1` then prints "Skipping Windows signing because Azure Artifact Signing is not
   configured" and exits 0. `publish.yml`'s `sign-cli-windows` additionally requires
   `github.repository == 'anomalyco/openbots'` and `github.ref_name == 'dev'`, so it never runs here.
   Impact: a host enforcing code integrity fails the driver self-test (fail-closed) instead of running
   unconfined; on the standard runner the unsigned launcher passed, so this is a signing-evidence gap, not a
   confinement gap.
5. *Cross-project subagent execution is not directly asserted.* `SessionLocationMiddleware` is the single
   boundary for every session-scoped route, including agent/tool execution, and the group surface under
   `/api/agent` is management-only. The refusal is therefore structural and covered for sessions, but no test
   drives a subagent through a foreign session. Impact: an indirect regression inside the session runner would
   be caught by other suites, not by an explicit case.
6. *Skip budgets are platform-shaped.* 66 cases did not run on Windows. They are reported, bounded and
   unchanged, but they are not evidence.

**Low**

7. *Timeouts are close to the wire under load.* Three cases failed at 20 s only while an orphaned run held the
   CPU. No deadlock was observed and no timeout was raised to hide one; a 4-vCPU CI runner under parallel jobs
   is the remaining risk.
8. *`service-smoke.ts` accepts any `service-*.json`.* The channel-aware naming added by #76 is consistent
   across CLI options, desktop startup, reconnect and the early probe, but the compiled-service smoke test
   matches any registration file by prefix rather than the expected channel name. Impact: a wrong-channel
   registration would still satisfy that smoke check.

**Informational**

9. The Windows security leg depends on an explicit launcher build. A developer running `bun run test:security`
   without it sees 40 fail-closed failures that look like regressions.

## 5. Release decision

**Not ready due to release blockers.**

Unresolved P0 items:

1. GitHub Actions must start jobs (account billing / spending limit — an owner action; billing settings were
   not touched, checks were not bypassed, and no run is reported as passed).
2. The macOS security job must execute on `macos-26` and retain its artifact.
3. The Linux security job must execute on `ubuntu-24.04` and retain its artifact.
4. Required checks must be enforceable, which needs branch protection on a plan that offers it.

Windows Phase 1 security verification is complete for the suite the gate claims: 486 cases, 0 failures, 66
documented skips, DPAPI-backed credential round-trip, and AppContainer confinement. It also covers the one
confirmed isolation defect, which stays open on `main` until PR #81 is merged. That is one platform, and
it is not a Phase 1 security acceptance on its own.
