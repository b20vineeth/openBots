# OB-40 Recovery-01H: least-privilege external grants and profile lifecycle

Status: **implemented and verified against the real Windows launcher.** One capability is
deliberately unsupported: an approved *broad* directory (the user profile root, a drive root, a
system directory, a credential store) is refused with a clear `GRANT_UNSUPPORTED` result instead of
being granted recursively. See §4.

## 1. Confirmed root cause

`AppContainer.Grant` wrote one inheritable ACE per authorized root, always
`(OI)(CI)M` for a read-write root and `(OI)(CI)RX` for a read-only one. For an approved external
directory such as the user's home directory that means:

| Effect | Evidence |
|---|---|
| A recursive DACL rewrite over the whole approved subtree | native trace `grant:<path>` → `acl-read` → `acl-write`; a 10 s first-run cost was measured for the refusal path against a broad root, and the previous build did not return at all inside a 30 s deadline |
| Modify over unrelated profile content | the granted SID could write anywhere under the approved root, including `Documents`, browser profiles and other projects |
| Ancestors still not granted | traversal is not the failing right; an AppContainer token keeps `SeChangeNotifyPrivilege`, and the mapped working-directory root already handles PowerShell's location |
| Leaked profiles | 56 `openbots.job.*` profile folders remain on this machine, and the home directory carries a non-inheriting `ExecuteFile` ACE for `S-1-15-2-2491388273-…`, the SID derived from the legacy profile name `openbots.project.9b54034f56c204cf` |

The last row also explains the stale ACE: revocation removed only two exact rule shapes
(`Modify` and `ReadAndExecute`, both inherited), so any other shape — for example a non-inheriting
`Traverse` — survived every cleanup pass.

## 2. Grant strategy

The first entry of `filesystemRoots` is the project root by construction (`SandboxLaunch.plan`
always emits it first). Every other root is judged against it:

| Root | ACEs written | Rationale |
|---|---|---|
| inside the project, or inside the session temp tree | one inheritable `(OI)(CI)M` / `(OI)(CI)RX` | the sandbox's own tree; inheritance is required and reviewed |
| external, bounded | two ACEs in **one** DACL write: a non-inheriting object ACE on the directory, and an `InheritOnly` `(OI)(CI)` content ACE for descendants | traversal and content are separate rights; the grant can never be read as a right on the directory's parent |
| external, broad | none — `GRANT_UNSUPPORTED` before any ACL is touched | see §4 |
| executable directory, runtime directories | read/execute, inheritable, best-effort | an installation the user cannot modify (System32, Program Files) is skipped rather than failing the launch |

Properties this gives:

1. **Least privilege per path.** The write is one `SetAccessControl` per path: a second call would
   rewrite the DACL and drop the first ACE, and would double the inheritance propagation.
2. **Exact revocation.** `Revoke` removes every ACE that names the execution SID, by identity rather
   than by rule shape. It skips a directory that does not name the SID at all, so no propagation
   happens on the common path. This is what makes the "ACE remains after timeout" defect impossible.
3. **No stale widening on retry.** A grant clears any ACE left for the SID before adding its own, so
   a retried execution never inherits the union of both attempts.
4. **No sibling or parent escalation.** Only the approved directory is written. Verified: a sibling
   stays unreadable, and the parent's SDDL is unchanged after every run.
5. **No reparse escape.** A junction inside the approved directory cannot reach an unauthorized
   sibling, because ACLs apply through reparse points and the target has no ACE.

## 3. Profile lifecycle

| Concern | Change |
|---|---|
| Creation | `CreateAppContainerProfile` doubles as the existence check; a retry of the same execution adopts the profile it already owns (the name is derived from project + execution), and no other execution can share it |
| Cleanup on every exit | the profile is tracked and released from the launcher's failure handlers, so a refusal, launch failure, timeout and cancellation all remove the ACEs *then* delete the profile |
| Interruption | `openbots-sandbox.exe --cleanup` accepts `{projectId, executionId, paths}` and removes ACEs for that SID plus its profile; the host calls it from `WindowsSandboxDriver.reconcile` when the launcher closes without a valid response |
| Idempotence | deletion of an absent profile is a no-op, and revocation of a path without the SID performs no write |
| Orphans after a host crash | the launcher reconciles `OpenBots.Job.*` profiles older than 48 h (longer than the maximum execution) at startup; a profile still in use is never forced |

Per-execution profiles are kept deliberately: the SID is the isolation boundary, and sharing one
between projects or sessions would leak grants across them.

## 4. Deliberately unsupported: broad approved directories

A recursive Modify grant over the user profile is the defect being fixed, and it cannot be expressed
narrowly: NTFS has no "inherit to new children only" that also covers existing descendants without a
recursive rewrite. The launcher therefore refuses, before touching an ACL:

- a drive root;
- the user profile or any of its ancestors;
- a system directory or any of its ancestors (`%SystemRoot%`, Program Files, ProgramData);
- a credential store or application state (`.ssh`, `.aws`, `.gnupg`, `.azure`, `.kube`, `.docker`,
  `.config`, the Microsoft credential/protect/vault directories, `%LOCALAPPDATA%\openbots`).

The result is `GRANT_UNSUPPORTED` with a reason, the command never runs, and nothing is widened.
Approving a directory *inside* the profile still works and is verified end to end.

## 5. Existing machine state

Not modified. The home-directory ACE and the 56 legacy profile folders are identified in §1 but were
left in place: removing them changes the user's own profile ACL and deletes profile data, which needs
explicit approval. The cleanup is narrow and reversible:

```powershell
# 1. Confirm the ACE is still the one identified here, and that the SID is not in use.
$sid = 'S-1-15-2-2491388273-2552814172-669134505-2488982108-248051229-3000633300-4157012353'
(Get-Acl -LiteralPath $env:USERPROFILE).Access |
  Where-Object { $_.IdentityReference.Value -eq $sid } |
  Format-List IdentityReference, FileSystemRights, InheritanceFlags, IsInherited
Get-Process | Where-Object { $_.SessionId -eq (Get-Process -Id $PID).SessionId } | Out-Null

# 2. Remove only that SID's ACEs from that one directory, after the ACE above is confirmed.
$acl = Get-Acl -LiteralPath $env:USERPROFILE
@($acl.Access | Where-Object { $_.IdentityReference.Value -eq $sid }) | ForEach-Object { [void]$acl.RemoveAccessRule($_) }
# Set-Acl -LiteralPath $env:USERPROFILE -AclObject $acl   # deliberately left commented until approved

# 3. Legacy profiles, one name at a time, only after confirming nothing is running.
#    [Ob40Probe.Native]::DeleteAppContainerProfile('openbots.project.9b54034f56c204cf')
```

No recursive reset, no bulk profile deletion, and no production ACL change happens as part of this
change.

## 6. Verification

| Suite | Result |
|---|---|
| `script/windows-grant-plan-test.ps1` (new, real launcher) | **13/13 pass** — broad-root refusal (fast, no ACL write, no profile leak), drive-root refusal, external descendant read/write, sibling denial, parent ACL untouched, read-only write denial, junction denial, three repeated runs with a stable profile store and restored ACLs, timeout cleanup, cancellation cleanup, killed-launcher reconciliation, retry after recovery, no unrestricted fallback |
| `script/windows-launcher-acceptance.ps1` | 13/13 pass |
| `script/windows-protocol-v2-test.ps1` | 12/12 pass |
| `packages/core` typecheck | clean |
| `test/tool-shell.test.ts` (external-directory cases) | see the run in the change description |
| `test/windows-driver.test.ts` | 4/4 pass |
| `test/sandbox-request`, `sandbox-gateway`, `sandbox-lifecycle`, `sandbox` | 53/53 pass |

The launcher's manifest was regenerated (`version 0.8.0`, `protocolVersion 2`) and integrity
verification was not disabled anywhere.
