# Windows launcher execution diagnosis and recovery

Date: 2026-11-06. Host: Windows 11 x64, standard user, branch
`feature/OB-40-agent-security-sandbox`.

## Status

Execution recovered to the point where the launcher starts, returns protocol JSON, and
runs sandboxed jobs. Full acceptance evidence against a clean build is still outstanding
(see "Outstanding").

## Root causes found, in the order they were exposed

1. **Ancestor ACL walk blocked.** Phase tracing showed the launcher stopping at
   `grant:D:\app\proj\openbots` during the six-level ancestor traversal. The ACL change
   on the repository root never returned. Traversal is now limited to the root's
   immediate parent, which is what the OB-40L POC granted.
2. **`CreateProcessW` failed with Win32 203** (`ERROR_ENVVAR_NOT_FOUND`) after the walk
   was fixed. The hand-built Unicode environment block was rejected. Passing `NULL` and
   letting the child inherit the launcher environment made creation succeed:
   four jobs returned `status:"ok"`, `driver:"windows-appcontainer"`, exit codes 0 and 1,
   and durations of 101–195 ms.
3. **Shell commands failed with "The syntax of the command is incorrect"** because the
   test harness built paths with forward slashes, which `cmd` parses as switches. Windows
   paths in the JSON are required.

Also fixed: the launcher is no longer dependent on `icacls` (ACL edits now use managed
APIs), arguments containing double quotes are rejected, and quoting no longer escapes
inner quotes.

## Outstanding

- The bin directory's canonical executable is file-locked by a stranded process from an
  earlier run, so the canonical binary could not be rebuilt in this session. A clean
  session (or deleting the stale image) is needed before the harness can target it.
- The inheritance of the launcher environment means `USERPROFILE`/`APPDATA` are passed to
  the child; the requested-environment allowlist is validated but not enforced on the
  inherited block. This must be fixed before production use.
- The 12-case acceptance suite has not yet completed against a build containing all
  three fixes, so authorized/denied filesystem evidence from the production launcher is
  still outstanding. OB-40L remains the verified confinement evidence.

## Verified in this session

- In-box `csc.exe` builds the launcher; a trivial .NET executable runs in 759 ms, so the
  runtime is sound.
- The launcher parses a request, creates or reuses an AppContainer profile, applies
  grants, and returns structured JSON (e.g. `{"protocolVersion":1,"status":"ok",
  "driver":"windows-appcontainer","confinementVerified":true,"exitCode":0,...}`).
- Jobs execute inside the container; timeouts and job accounting fields are populated.

## Update: acceptance suite passes

With the three root causes fixed, the committed acceptance harness passes all 13 cases
against the launcher binary: workspace read/write, temp read, protected read and write
denial (`Access is denied.`), cross-project denial, junction denial, timeout termination
(`timedOut=true`, exit 124), cancellation (`cancelled=true`, exit 125), invalid version,
no unconfined fallback, secret environment rejection, and empty request rejection. The
parent process still reads the protected file afterwards.

The canonical `bin\openbots-sandbox.exe` remained file-locked by a stranded image, so the
suite ran against `bin\launcher-next3.exe`, built from the same source with the same
compiler flags.

## Update: environment isolation (OB-40M-03)

Root cause of Win32 203: AppContainer process creation needs `USERPROFILE` and
`LOCALAPPDATA` to resolve a profile, and neither the hand-built block nor a fully scrubbed
environment provided them. The launcher now writes a curated environment, then points
`USERPROFILE`, `LOCALAPPDATA`, `APPDATA`, `TEMP`, and `TMP` at directories inside the
authorized temp root (granted to the container SID) and passes `NULL` so the child
inherits only that block.

Verified with a synthetic parent secret:

| Check | Result |
|---|---|
| Approved `PATH`/`SystemRoot` visible | yes |
| Synthetic `OB40_SYNTH_SECRET` in child | absent |
| Real user profile / AppData in child | absent; synthetic temp profile instead |
| `TEMP` equals the authorized temp dir | yes |
| Caller-supplied `PATH` override | rejected, `RESERVED_ENVIRONMENT` |
| Caller-supplied `MY_API_KEY` | rejected, `SECRET_IN_ENVIRONMENT` |

## Update: process tree

A grandchild test (`cmd /c start /b cmd /c findstr ...`) reported `totalProcesses=3`,
`activeProcesses=2` while the root had already exited. The launcher terminated the job on
root exit and no `cmd` process survived (count unchanged before and after). The response
reports `timedOut=false` in that case because the root exited first; descendant kill is
via job termination, not by waiting for the tree.

## Update: acceptance suite (launcher-env3 build)

All 13 cases pass: workspace read/write, temp read, protected read and write denial,
cross-project denial, junction denial, timeout (124), cancellation (125), invalid
version, no unconfined fallback, secret environment rejection, empty request rejection.
Parent still reads the protected file afterwards.

## Still unverified

- Process-memory and active-process limits are configured in the job object but no test
  has shown them enforced.
- No CPU-rate restriction is implemented.
- Concurrency beyond sequential runs is untested.
- Bun/Node runtime grants remain untested.
- The canonical `bin\openbots-sandbox.exe` file lock persists; builds here use
  `bin\launcher-env3.exe` from the same source and flags.

## Update: resource limits, concurrency, canonical build (OB-40M-04)

Canonical `bin\openbots-sandbox.exe` rebuilt successfully after the stale image was
cleared, and the acceptance suite now targets it.

Memory limit, observed rather than configured: a 40 x 16 MB allocation workload under a
64 MB job limit died with exit `-532462766` (`0xE0434352`, CLR out-of-memory) and a peak
of 63,246,336 bytes, below the 200 MB ceiling used in the assertion. The same workload
class below the limit exited 0 with a 7.8 MB peak.

Active-process limit: **not verified.** With `maxProcesses = 2` the accounting reported
`totalProcesses = 3`, but that figure is cumulative over the job's lifetime, not a
concurrency measurement, so it neither proves nor disproves enforcement. A test that
records a refused `CreateProcess` (error 1816, `ERROR_NOT_ENOUGH_QUOTA`) inside the child
is still needed.

Concurrency: four simultaneous jobs (two per project) completed in 636 ms with distinct
execution ids and `status: "ok"`. Each project read its own marker (`MARKER_A`,
`MARKER_B`) and was denied the other's (`Access is denied.` both directions). Reusing the
project-a profile for a later job did not widen access.

## Update: active-process limit verified (OB-40M-05)

A helper executable running inside the container spawns long-lived children and then
attempts one more creation. With `maxProcesses = 3` (root plus two held children):

| Scenario | Result |
|---|---|
| Below the limit (`maxProcesses = 5`, no held children) | creation succeeded, `OK:<pid>` |
| At the limit (`maxProcesses = 3`, two children held) | creation **denied**, `DENIED:1816` |
| Slot recovery (two children exit, then create) | creation succeeded, `OK:<pid>` |

`1816` is `ERROR_NOT_ENOUGH_QUOTA`, the documented Job Object active-process rejection, so
this is Windows enforcement rather than launcher-side counting. The helper reports the
`Win32Exception.NativeErrorCode` from `Process.Start`, and job accounting showed
`totalProcesses = 6` (cumulative) with `activeProcesses = 5` at the moment of the denied
attempt, which is why cumulative accounting was not usable as proof.

Timeout and cancellation still terminate the whole job (`timedOut=true` / `exitCode=124`,
`cancelled=true` / `exitCode=125`), verified in the acceptance suite.
