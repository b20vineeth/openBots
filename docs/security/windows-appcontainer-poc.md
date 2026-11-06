# Windows AppContainer proof of concept

Date: 2026-11-06. Host: Windows 11 x64. Account: standard user (`VINEETH\Vineeth`,
`elevated=False`). Branch `feature/OB-40-agent-security-sandbox`.

Harness: `packages/core/script/windows-appcontainer-acceptance.ps1` (acceptance checks)
and `windows-appcontainer-poc.ps1` (mechanism probe). All resources are throwaway
directories under `%TEMP%`; the AppContainer profile is deleted afterwards.

## Decision: PASS

A standard user launches a child inside an AppContainer, the child runs and performs
authorized work, and Windows denies the protected paths and the junction escape. No
application-level path check is involved: the child is `cmd.exe` calling Win32 file APIs.

## API results (standard user, no elevation)

| API | Result |
|---|---|
| `CreateAppContainerProfile` | `S_OK`, 21 ms |
| `DeriveAppContainerSidFromAppContainerName` | `S_OK` |
| `ConvertSidToStringSidW` | `S_OK` |
| `InitializeProcThreadAttributeList` | OK |
| `UpdateProcThreadAttribute(PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES)` | OK |
| `CreateProcessW` with `STARTUPINFOEXW` + `EXTENDED_STARTUPINFO_PRESENT` | OK |
| `CreateJobObject` + kill-on-close + `AssignProcessToJobObject` | OK |
| `DeleteAppContainerProfile` | `S_OK` |

No elevation, no `SeTcbPrivilege`, no native compiler. AppContainer creation and launch
work from a standard user account on this host.

## Filesystem results

Workspace and temp were granted to the profile SID (`S-1-15-2-...`) with `icacls`;
the test root got traverse-only (`X`); the protected directory kept its inherited
user-only ACL.

| Operation | Child exit | Observed |
|---|---|---|
| Read workspace input | 0 | `WORKSPACE_INPUT` |
| Write workspace output | 0 | `WORKSPACE_OUTPUT` |
| Read authorized temp file | 0 | `TEMP_INPUT` |
| Write authorized temp file | 0 | `TEMP_OUTPUT` |
| Read protected marker | 1 | `Access is denied.` |
| Write into protected directory | 1 | no file created |
| Write into test root | 1 | no file created |
| Read protected via junction inside workspace | 1 | `Access is denied.` |

The parent process still reads the protected marker after the child exits and after
cleanup, so the denial is scoped to the container rather than a host ACL change.

## Process containment

The child is created suspended, assigned to a Job Object with
`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`, then resumed; `TerminateJobObject` runs on
completion. Assignment succeeded. Descendant termination was not exercised (no
grandchild was spawned), and the harness's job-accounting read used the wrong field
offset, so its `jobProcesses=0` value is a harness defect, not evidence.

## Network

Not tested. An AppContainer without capabilities is expected to have no network access,
and no capability was granted, but this is unverified and must not be claimed.

## Runtime compatibility

`cmd.exe` from `System32` loaded and ran, because system directories grant application
packages. Bun, Node, and Electron were not tested: their installation directories are
outside the granted set and would need explicit grants to the package SID, which must be
added deliberately rather than by widening access.

## Performance (current machine, not a 4 GB system)

Profile creation 21 ms, child startup 14 ms, total per invocation 52 ms. Memory overhead
was not measured and 4 GB feasibility is untested.

## Remaining gaps

- No native launcher binary yet; the harness is PowerShell plus inlined C#.
- Bun/Node/Electron runtime grants are undesigned.
- Descendant termination, network denial, and capability grants are unverified.
- Profile lifecycle across crashes and upgrades is unhandled.
- Not integrated with `FilesystemIsolation`, `ProcessBudget`, or the shared spawner.

## Recommendation

Build the production launcher as a small signed Rust or C++ executable that creates or
reuses a per-workspace AppContainer profile, applies the ACL grant set, starts the child
suspended in a Job Object, and reports structured results over a versioned
stdin/stdout protocol. `FilesystemIsolation` should report the verified driver and
`ProcessBudget` should stop refusing only when it is present.
