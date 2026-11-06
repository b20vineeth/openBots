# Windows AppContainer launcher (implementation status)

Date: 2026-11-06. Host: Windows 11 x64, standard user, no elevation.
Branch `feature/OB-40-agent-security-sandbox`.

## What was built

`packages/core/native/windows-sandbox/launcher.cs` — a single-file launcher that:

- reads one versioned JSON job specification from stdin (max 1 MB), rejecting empty,
  malformed, oversized, non-v1, non-object requests with stable error codes;
- validates identifiers, absolute paths, root modes, argument counts, environment names
  and values, timeouts, and budgets; refuses secret-shaped environment names;
- refuses any isolation level other than `required`, so it cannot run a child unconfined;
- derives a per-project AppContainer profile from a SHA-256 of the project id, creating
  it or reusing it, and grants only the requested roots (`M` or `RX`), the temp
  directory (`M`), and best-effort traversal on ancestors;
- grants the executable's own directory read/execute only when it is outside the roots
  and only best-effort, because system directories are already reachable and cannot be
  modified by a standard user;
- builds a minimal environment block (SystemRoot, windir, COMSPEC, PATH, TEMP, TMP) and
  drops USERPROFILE, APPDATA, and LOCALAPPDATA;
- creates the child suspended inside the AppContainer, assigns a Job Object with
  kill-on-close, optional process-memory and active-process limits, then resumes it;
- enforces a wall-clock timeout and an optional cancellation file, terminating the job;
- reports exit code, timeout/cancel status, driver, process counts, peak memory, and
  durations as JSON; job accounting uses the correct struct layout from OB-40L's defect.

Build (in-box compiler, no SDK or elevation):

```
csc.exe -nologo -optimize+ -target:exe -platform:x64 -r:System.Web.Extensions.dll \
  -out:bin\openbots-sandbox.exe launcher.cs
```

## Verification status: NOT VERIFIED

The launcher compiles (`BUILD_OK`, 23,552-byte x64 executable) with the in-box .NET
Framework compiler. Execution could not be verified on this host:

- every run — from a redirected file and from a PowerShell pipe — produced empty stdout
  and empty stderr and returned no JSON response;
- a backgrounded run showed no launcher process and no child `cmd.exe` after 8 seconds;
- foreground runs exceeded the command timeouts (90–180 s);
- a trivial hello-world executable built with the same compiler **also** failed to
  complete within the same window, so the failure is not isolated to launcher logic.

Until this is resolved, no security claim is made for this launcher. The verified
evidence for AppContainer confinement remains OB-40L:
`docs/security/windows-appcontainer-poc.md` and
`packages/core/script/windows-appcontainer-acceptance.ps1`.

## Likely causes to check next

1. .NET Framework console startup blocked or extremely slow in this environment
   (endpoint protection, loader, or first-run initialization), which the hello-world
   control also indicates.
2. If the launcher is at fault, the next step is a native build (Rust or C++) instead of
   IL, which also removes the runtime dependency: install a toolchain
   (`winget install Rustlang.Rustup` plus the MSVC build tools) and port the same
   protocol and launch sequence.

## Remaining gaps

- No native (Rust/C++) launcher; no toolchain on this host.
- Protocol has no caller authentication beyond the parent writing stdin: any local
  process that can run the executable can request a job, though it can only grant access
  to paths it already controls and never gains the caller's authority.
- Per-project profile deletion, crash recovery, stale-profile sweep, and upgrade
  migration are unimplemented.
- Bun/Node/Electron runtime grants, network capability grants, and memory-limit
  behaviour are unverified.
- Not integrated with `FilesystemIsolation`, `ProcessBudget`, or the spawner.
