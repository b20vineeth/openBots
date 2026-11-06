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
