# OB-40 final recovery: Windows runtime confinement

Branch `feature/OB-40-final-recovery`, cut from `origin/main` = `42e861645d6cfb82ebe365c124e1b0e85a2cb136`.

Every Windows row below was executed on the validation host (Windows 11 x64, non-elevated) through
the packaged launcher `openbots-sandbox.exe`, rebuilt here as version 0.9.0, protocol 2,
`sha256 fe85f0458c1c55c744b32525a237ad77fff21738a4807b6d2422cc6d2e8c8217`.

## 1. Python inside the AppContainer

**Was:** `python.exe` exited `0xC0000135 STATUS_DLL_NOT_FOUND` and wrote no marker.

**Cause (measured, not inferred):** the only Python on this host was `C:\Python314`, created by a
machine-wide installer and owned by `NT AUTHORITY\SYSTEM`:

```
C:\Python314 BUILTIN\Administrators:(I)(OI)(CI)(F)
             NT AUTHORITY\SYSTEM:(I)(OI)(CI)(F)
             BUILTIN\Users:(I)(OI)(CI)(RX)
```

An AppContainer token's user groups are deny-only, so `BUILTIN\Users` does not apply, and the
launcher's grant on the executable's directory is deliberately non-fatal for directories a standard
user cannot rewrite. The grant was skipped, the process started, and the loader could not open
`python314.dll`. The container confirmed it could not even read the directory:

```
C:\Python314: Access is denied.
```

**Fix, two parts:**

1. `process/runtime/windows.ts` — `grantable()` now also refuses a toolchain installed directly
   under a volume root (`C:\Python314`). It is a machine-wide install even though it is not under
   `Program Files`, so planning a grant that cannot be written is replaced by a named
   `runtime_install_protected` refusal that points at `%LOCALAPPDATA%\openbots\runtimes\<name>`.
2. `native/windows-sandbox/launcher.cs` — the product's own per-user runtime tree
   (`%LOCALAPPDATA%\openbots\runtimes`) is exempted from the credentials/application-state denial,
   and only for a **read-only** root. A runtime installation still cannot be granted writable.

**Verified:**

- `bun test test/windows-runtime.test.ts -t "python"` → pass. The runtime directory is supplied the
  way production supplies it (a read-only authorized root, not a PATH entry), the script runs, and
  the version it writes into the project is `3.14.3`.
- `script/windows-runtime-matrix-test.ps1` → `PASS runtime-python ... cwd=True ... acesLeft=0`.

**Cost:** the Python row takes ~25 s. That is DACL propagation over the ~1.8 GB runtime tree, done
once per execution for the grant and once for the revoke; it is not a Python startup cost. Windows
rewrites the inherited ACL of every descendant, which is the propagation cost already recorded for
large trees. No speedup is claimed here because none was measured; a narrower grant shape or a
pre-provisioned read ACE is the follow-up.

## 2. npm inside the AppContainer

**Was and is:** `npm --version` fails before npm's own code runs:

```
Error: EPERM: operation not permitted, lstat 'C:\'
    at Object.realpathSync (node:fs:2733:25)
    at toRealPath (node:internal/modules/helpers:62:13)
    at Module._findPath (node:internal/cjs/loader:781:22)
```

Node's module loader resolves an absolute path by walking from the volume root, and the container
has no ACE on `C:\` (`dir C:\` → `Access is denied.`). A per-user Node install does not help: the
walk still ends at `C:\`. No code change can grant the attribute access the walk needs.

The named step is `script/windows-provision-volume-root.ps1` (W-ROOT-1): an elevated,
opt-in, non-inheriting `ReadAttributes + Synchronize` ACE for `S-1-15-2-1` on the volume root, with
`-Remove` as exact rollback. It is a machine-wide security change and was **not applied**.

Dry run on this host reports `matching rules currently present: 0` for every volume. The matrix
harness keeps npm as `BLOCKED` with this reason rather than widening a grant to make the row pass.

## 3. Windows Electron E2E

`bun run test:e2e:onboarding` in `packages/desktop` (Electron build + Playwright):

```
ok 1 E2E-01 a fresh profile asks for a name, saves it, and completes onboarding (43.8s)
ok 2 E2E-02 relaunching the same profile skips onboarding and keeps the name and project (1.2m)
ok 3 E2E-04 closing before Continue resumes onboarding on the next launch (54.9s)
3 passed (2.9m)
```

## 4. macOS

No macOS host was available to this work, so **no macOS confinement claim is made**. The only
executed evidence is the driver's host-independent suite: `bun test test/macos-vm.test.ts` → 13 pass,
0 fail. `MAC-01…MAC-14`, `SUP-01…SUP-08`, notarization and the guest self-test remain unexecuted and
BLOCKED on hardware.

## 5. Historical state awaiting explicit approval

Audited read-only; nothing was removed or rewritten.

- 56 AppContainer profiles named `openbots.job.*`, created 2026-11-06 16:41 through 2026-11-07 00:20.
- 3 execution-SID ACEs still on the repository tree (`ExecuteFile`, `ExecuteFile,Synchronize`).

Deleting a profile and revoking an ACE are ACL operations, so they are held for explicit approval.
The supported paths are `openbots-sandbox.exe --cleanup` (per execution, exact SID) for ACEs and
`DeleteAppContainerProfile` for profiles; both remove by identity, never by pattern.

## 6. Not claimed

- npm is not confined and does not run; it is refused with a named reason on an unprovisioned host.
- macOS is not verified on hardware.
- The launcher remains unsigned and is not part of `extraResources`; this branch did not change
  packaging.
