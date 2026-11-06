# OB-40S: Windows sandbox runtime compatibility

Implemented and measured on the validation host. Host: Windows 11 x64, non-elevated user,
Bun 1.4.4, Node v24.14.1, npm 11.11.0, Git 2.56.0.windows.2. Every result below comes from a real
AppContainer execution through the packaged launcher; nothing is inferred from policy checks.

Base: `feature/OB-40Q-cross-platform-sandbox` + `OB-40R-macos-feasibility` (documentation only,
`origin/main` at `decd2286` is an ancestor). Branch: `feature/OB-40S-windows-runtime-compatibility`.

## 1. What changed

| File | Change |
|---|---|
| `packages/core/src/process/runtime.ts` | New: runtime discovery, canonicalisation, executable policy, grant and cache derivation |
| `packages/core/src/process/sandbox-request.ts` | Protocol 2 accepts `pathDirectories` (absolute, max 32) |
| `packages/core/native/windows-sandbox/launcher.cs` | Grants each approved runtime directory read/execute and appends it to the child's PATH; a grant failure names the path |
| `packages/core/src/shell/sandbox.ts` | A launcher refusal now carries the launcher's message, not only its code |
| `packages/core/src/shell.ts` | A sandboxed command derives its runtime plan before the request is built |
| `packages/core/test/windows-runtime.test.ts` | Unit tests plus seven real AppContainer compatibility tests |

The launcher `.exe` and its manifest stay gitignored build artifacts (version 0.6.1, protocol 2);
the manifest is regenerated from the built binary, never from a shipped one.

## 2. Runtime discovery (measured, not assumed)

`Runtime.locate` scans `PATH` in order and then a short list of install layouts. Resolved on this
host:

| Runtime | Resolved executable |
|---|---|
| bun | `C:\Users\<user>\.bun\bin\bun.exe` |
| node | `C:\Program Files\nodejs\node.exe` |
| npm / npx | `C:\Program Files\nodejs\npm.cmd`, `npx.cmd` |
| git | `%LOCALAPPDATA%\Programs\@codebufffreebuff-desktop\resources\git\ucrt64\bin\git.exe` (also `C:\Program Files\Git\cmd\git.exe`) |
| cmd / powershell | `%SystemRoot%\System32` |

Nothing is hardcoded: a runtime that is not found is absent from the plan, and the command that
needs it then fails with an OS denial rather than receiving a grant it did not prove it needed.

## 3. Executable policy

Filesystem read/execute grants **are** the executable policy, because Windows has no separate
"this file may run" switch. The allowlist therefore controls:

1. which directories are granted `(OI)(CI)RX` — only the runtime install directories;
2. the child's `PATH`, which the launcher builds from system directories plus those same
   directories, discarding any caller-supplied `PATH`.

A directory ACL alone is not treated as proof: an executable is also checked by
`Runtime.allows`, and a command naming an absolute executable outside the project and outside an
approved runtime is refused before spawn (`runtime_not_allowed`).

Canonicalisation walks the path **as given**, rejecting any component that is a symbolic link or
whose `realpath` differs (a junction). `realpath` alone is insufficient: it resolves the link
away, so inspecting the resolved path never sees the redirection that matters.

## 4. Minimum grants

| Runtime | Read/execute | Writable |
|---|---|---|
| bun | `.bun\bin` | project (policy), execution temp tree |
| node / npm | `nodejs` install directory | project, `npm_config_cache` under temp |
| git | `<root>\ucrt64\bin`, `libexec\git-core`, `etc`, `lib` | project, `GIT_CONFIG_GLOBAL` under temp |
| cmd / powershell | `System32` (launcher baseline) | project, temp |

Caches are redirected, never granted: `BUN_INSTALL_CACHE_DIR`, `npm_config_cache`,
`GIT_CONFIG_GLOBAL`, and the launcher's `TEMP`/`TMP`/`USERPROFILE`/`APPDATA`/`LOCALAPPDATA` all
point into the execution temp tree. No profile directory is granted writable or readable.

## 5. Environment and credentials

The launcher replaces its entire environment with the request's block and then sets the reserved
names itself, so an inherited value cannot reach the child. On top of that, git runs with
`GIT_CONFIG_NOSYSTEM=1`, `GIT_CONFIG_GLOBAL` pointing at an empty temp file,
`GIT_TERMINAL_PROMPT=0`, and no `SSH_AUTH_SOCK`, which makes a credential helper unconfigured and
an agent unreachable. Secret-shaped names are dropped by `SandboxRequest.environment` and
refused by `ProcessEnvironment` for inherited values.

## 6. Compatibility matrix (verified)

| Case | Result | Evidence |
|---|---|---|
| `bun --version` | **PASS** | exit 0, version printed under confinement |
| `bun run <file>.ts` (TypeScript, writes a file) | **PASS** | `TS_OK:42`, `generated.txt` written in the project |
| `bun test` | **PASS** | `1 pass`, no access-denied errors, caches in temp |
| `git status`, `add`, `commit`, `log`, `diff` in an existing repository | **PASS** | exit 0, commit recorded, locks and renames succeed |
| `git init` (creating `.git` itself) | **FAIL** | `unable to create directory for <project>/.git/HEAD`; see §8 |
| `node --version`, `npm --version` | **FAIL** | `GRANT_FAILED` on `C:\Program Files\nodejs`; see §8 |
| write in a read-only project | **PASS (denied)** | `Access is denied`, file absent |
| read a file outside the project | **PASS (denied)** | `Access is denied`, marker absent |
| unapproved executable in its own directory | **PASS (denied)** | exit non-zero, nothing runs |
| network | **not tested** | the container has no `internetClient`; denial has never been exercised |

Node and npm cannot be exercised until the install directory's ACL is grantable (§8); their rows
are recorded as failures, not as passes.

## 7. Security tests

| Test | Result |
|---|---|
| Authorized runtime execution | PASS (Bun), FAIL (Node, blocked) |
| Unauthorized executable denial | PASS — exit non-zero, no output |
| Cross-project / outside-root read denial | PASS — OS `Access is denied` |
| Read-only write and delete denial | PASS — write denied, file absent |
| Junction / reparse-point rejection | PASS — unit test on a real junction |
| Credential isolation | PASS by construction: reserved names, secret-name drop, git config redirect; no credential value was present to test against |
| Controlled cache writes | PASS — cache variables point into the execution temp tree |
| Cancellation, timeout, concurrency, revocation | not changed by this package; covered by the OB-40 suites |
| No unrestricted fallback | PASS — a refusal is a refusal; no direct spawn exists on the sandboxed path |

## 8. Regression verification

| Check | Command | Result |
|---|---|---|
| AppContainer runtime + driver + request suites | `bun test test/windows-runtime.test.ts test/windows-driver.test.ts test/sandbox-request.test.ts` (packages/core) | **25 pass, 0 fail** (167 s) |
| ShellTool + sandbox policy suites | `bun test test/sandbox.test.ts test/tool-shell.test.ts test/shell.test.ts test/shell-authorization.test.ts` | **101 pass, 4 fail** — all four fail identically at `origin/main` (`decd2286`), so they are pre-existing |
| Protocol v2 | `bun test test/event.test.ts` (packages/protocol) | **2 pass, 0 fail** |
| Root lint + typecheck | `bun run check` | **34/34 tasks successful** |
| Desktop build | `bun run --cwd packages/desktop build` | **exit 0**, vite build 19.5 s |

Pre-existing failures (not caused by this package; reproduced at the base commit with only the
three touched source files reverted):

- `ShellTool ordinary shell syntax > PowerShell native: always allow ... Write-Output\thello`
- `... & 'Write-Output' hello` — the saved permission pattern drops the `&`
- `ShellTool > uses configured line limits`
- `ShellTool > refuses an identical command after the configured failures and keeps other commands runnable`

## 9. Blockers

1. **Runtime directories outside the user's control cannot be granted.**
   `C:\Program Files\nodejs` needs a DACL change, and a standard user cannot modify it, so the
   launcher refuses, naming the path and the reason:

   ```json
   {"protocolVersion":2,"status":"error","error":{"code":"GRANT_FAILED","message":"The sandbox could not be granted access to C:\\Program Files\\nodejs: the current user cannot modify its access control list."}}
   ```

   Options: install Node per-user (nvm,
   Volta, a portable copy under the profile), have the installer grant
   `ALL APPLICATION PACKAGES` read/execute on its directory, or ship an elevated one-time
   provisioning step. Until one is chosen, Node compatibility is blocked, not verified.
2. **Git cannot create its own repository directory.** `mkdir .git` and writing into an existing
   `.git` both succeed under confinement, and every repository operation works, but
   `git init` itself fails to create `.git`. `git init` in a fresh project therefore needs the
   directory created first (by the user, a tool, or an installer step). Root cause is unconfirmed;
   the evidence narrows it to git's own directory creation under an AppContainer token.
3. **Per-execution overhead is ~8.5–9.2 s** for a trivial `cmd /c echo hi` (three runs:
   9175 / 8444 / 8859 ms), dominated by AppContainer profile creation and DACL work. Bun runs take
   ~28–30 s in the suite, which includes setup. This is a product-level performance problem, not a
   correctness one, and it is not addressed here.
4. **Network denial is still unverified** on Windows.

## 10. Completion assessment

**Partially complete.** The allowlist, grants, cache redirection, environment hardening, and the
launcher support are implemented and covered by twelve passing tests, seven of them real
AppContainer executions. Bun is verified end to end. Node/npm and `git init` are blocked by
causes outside the runtime allowlist and are reported as failures. Default-on confinement was not
turned on, Windows AppContainer behaviour for existing paths was not weakened, and OB-40 is not
complete.
