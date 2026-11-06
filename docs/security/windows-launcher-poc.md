# Windows native launcher proof of concept

Date: 2026-11-06. Host: Windows 11 x64. Account: standard user (`VINEETH\Vineeth`,
`elevated=False`). Branch `feature/OB-40-agent-security-sandbox`.

Scripts: `packages/core/script/windows-sandbox-probe.ps1`,
`windows-sandbox-launcher-poc.ps1`, `windows-sandbox-launcher-variants.ps1`.
All resources are throwaway directories under `%TEMP%`; no user directory,
credential, or ACL outside them is touched.

## API feasibility (measured, not assumed)

| API | Result on a standard user |
|---|---|
| `CreateRestrictedToken` | OK |
| `CreateProcessAsUserW` (restricted copy of the caller's token) | OK — Windows waives `SeAssignPrimaryTokenPrivilege` for this case |
| `CreateProcessWithTokenW` | ERROR 1314 (`ERROR_PRIVILEGE_NOT_HELD`) |
| Job Object create + kill-on-close + assign | OK |
| `whoami /priv` shows `SeAssignPrimaryToken`, `SeImpersonate`, `SeTcb` | absent |

So a restricted-token launch is possible without administrator rights, which was the
open question from OB-40J.

## Child-process results

The workspace (a throwaway temp directory) was granted to `BUILTIN\Users`; the protected
file lived in a sibling directory with the inherited user-only ACL.

| Token shape | Launcher | Child exit | Batch ran | Protected file read |
|---|---|---|---|---|
| privileges disabled, no restricting SID | OK | 0 | yes | `PROTECTED_MARKER` (no denial) |
| restricting SID `BUILTIN\Users` | OK | `0xC0000022` ACCESS_DENIED | no | absent |
| restricting SIDs `Users` + `Everyone` | OK | `0xC0000142` DLL init failed | no | absent |
| restricting SIDs `Users` + `Everyone` + `Authenticated Users` | OK | `0xC0000142` | no | absent |

Interpretation: the restricting-SID access check denies the process's own initialization,
not merely the protected file. No tested token shape both starts a child and denies it the
protected path, so **OS-enforced filesystem denial was not demonstrated**.

The privilege-only token proves the negative control: the launcher works, and without a
restricting SID the child reads the protected file, exactly as the unconfined spawner does.

## What this rules in and out

- Ruled in: unprivileged restricted-token creation and launch; Job Object assignment.
- Ruled out: restricted SIDs alone as a usable boundary — process startup fails before any
  policy applies. Likely causes to investigate next: logon SID absence for the window
  station, and profile/DLL access denied by the restricting check.
- Not attempted: AppContainer (`PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES`), a dedicated
  low-privilege local account, network confinement, resource limits beyond job lifecycle,
  macOS.

## Recommendation

Continue with AppContainer rather than restricted SIDs: an AppContainer token carries a
package SID plus capability SIDs, and ACLs can grant the workspace and the runtime binaries
to that SID while everything else stays denied. That needs a small compiled launcher (Rust
or C++), a build and signing pipeline, and a versioned job specification — production work,
not a PowerShell proof of concept. A dedicated low-privilege local account is the fallback,
at the cost of account provisioning and profile management.

Acceptance for OB-40K is not met: no standard-user child demonstrated enforced denial.
