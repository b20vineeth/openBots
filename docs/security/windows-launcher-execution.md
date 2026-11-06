# Windows launcher execution diagnosis

Date: 2026-11-06. Host: Windows 11 x64, standard user, branch
`feature/OB-40-agent-security-sandbox`, HEAD `7a11cb6a`.

## Result: execution still blocked

The OB-40M launcher starts but never produces a response and never exits. The .NET
runtime is not the cause.

## Evidence

| Test | Result |
|---|---|
| Compile hello world with in-box `csc.exe` | exit 0, executable created |
| Run hello world (`Start-Process`, redirected output) | **exit 0 in 759 ms**, printed `HELLO_OK` |
| Run launcher with inherited stdin, 15 s bound | did not exit, killed, no stdout, no stderr |
| Run launcher with file stdin before the grant fix | exited 3 with `GRANT_FAILED` JSON — request parsing and validation work |
| Run launcher with file stdin after the grant fix | exceeded a 180 s command window, no output |
| Acceptance harness (12 tests, 60 s per launch) | exceeded a 295 s window; no log output, no launcher process alive at 75 s when checked |
| Bun runtime present | `bun 1.4.4` |

Interpretation: the executable loads and the entry point runs (the `GRANT_FAILED`
response proves stdin parsing, validation, and error reporting),, and a trivial .NET
executable completes normally, so neither the runtime nor the loader is at fault. The
block occurs after request parsing, in the grant, launch, or wait path.

## Leading suspects

1. `GrantPath` reads child stdout to end and then stderr to end, which can deadlock if
   `icacls` fills the stderr pipe; the ancestor traversal now calls `icacls` on up to six
   directories, including ones that deny the grant and write an error.
2. The child launch path with a custom Unicode environment block and
   `EXTENDED_STARTUPINFO_PRESENT` may block where the OB-40L PowerShell launcher (which
   passes no environment block) did not.
3. The launcher blocks indefinitely on stdin when the caller does not close the pipe;
   this was observed with inherited stdin and is a robustness defect regardless of the
   other causes.

## Not established

The precise failing API call. The next experiment is to instrument the launcher with a
step marker written to stderr before each phase (profile, each grant, process creation,
job assignment, wait) and run one job to identify the blocking step.

## What remains verified

AppContainer confinement itself is unchanged and still verified by OB-40L:
`docs/security/windows-appcontainer-poc.md` reports workspace reads and writes allowed,
protected reads and writes denied by Windows, and a junction escape denied, all from a
standard user account.

## Gaps

- No verified production launcher execution; no descendant-termination, timeout, or
  cancellation evidence from the production binary.
- Bun and Node compatibility inside AppContainer untested.
- The launcher blocks on an open stdin pipe instead of failing fast.
