# 03 — Platform designs: Windows compatibility, macOS isolation

## 1. Windows: AppContainer (existing, verified) and what it still needs

Verified today (OB-40): per-execution AppContainer profile, ACL grants on the project root and the
session temp tree, Job Object with kill-on-close, memory and active-process limits, wall-clock timeout,
cancel file, output sink, JSON result, protocol 2, serialized ACL grants. Confinement is real: a
denied read/write fails in the OS, not in a path check. Capabilities it does **not** provide: network
destination filtering, CPU rate limiting.

### 1.1 Minimum grants per runtime

The launcher grants `Modify` on each authorized root, `Modify` on the execution temp tree, and
read/execute on the executable's own directory plus traverse on its parent. That is enough for
`cmd.exe` and PowerShell. It is not enough for a developer toolchain, so the gateway needs a
hash-pinned **runtime allowlist**:

| Runtime | Read/execute grants | Write grants | Notes |
|---|---|---|---|
| `cmd.exe` | `%SystemRoot%\System32` (via executable dir) | project root | current behaviour |
| PowerShell | `%SystemRoot%\System32\WindowsPowerShell\v1.0` | project root | profile scripts are not loaded (no USERPROFILE grant) |
| Bun | Bun install dir (the directory containing `bun.exe`) | project root + sandboxed cache dirs | `BUN_INSTALL_CACHE_DIR`, `TMPDIR` redirected into the execution temp tree |
| Node.js | Node install dir + its `node_modules` (corepack/npm CLI) | project root + sandboxed cache dirs | `npm_config_cache` redirected; global prefix read-only |
| Git | Git install dir (`cmd\`, `mingw64\bin`) + `%SystemRoot%\System32` for helpers | project root (including `.git`) | `GIT_CONFIG_GLOBAL`/`GIT_CONFIG_SYSTEM` pointed at a sanitized copy; `credential.helper=` emptied; `GIT_TERMINAL_PROMPT=0`; SSH agent denied |
| Package managers (npm, pnpm, yarn) | runtime dir + project `node_modules` | project root + redirected cache/store | store outside the project is denied by design; policies that need a shared store must grant it explicitly |
| Build tools (MSBuild/CMake) | toolchain install dir, read-only | project root + build dir | granting `Program Files` wholesale is refused; the allowlist names subdirectories |
| Test runners (vitest/jest/bun test) | project `node_modules`, runtime dir | project root + temp | no extra grants |

Rules for the allowlist:

- Entries are directories, not drive roots or profile roots; each entry is justified by a runtime and
  reviewed. `%USERPROFILE%` and `%APPDATA%` are never granted.
- Caches and global config are **redirected into the sandbox**, not granted: environment variables
  point at the execution temp tree, and the tool sees an empty, project-scoped cache. First run is
  slower; nothing outside is writable.
- The executable must resolve inside a listed directory after `realpath`, so a junction or a
  `PATH`-shadowing binary cannot smuggle a different program in.
- Allowlist file is code-signed with the app and hash-checked at startup; a mismatch degrades
  readiness instead of silently granting more.
- Extra grants (a global tool cache, a build tool outside the list) are a per-project policy decision
  with approval, never automatic.

### 1.2 Toolchain compatibility risks

- Windows SDK/VS Build Tools resolve many paths through the registry and environment (`INCLUDE`,
  `LIB`, `VCToolsInstallDir`). A sanitized environment can break them; the design keeps the runtime
  allowlist variables that the gateway itself sets, and refuses rather than widening at runtime.
- `cmd.exe` built-ins that reach the registry (for example `where`, `setx`) may behave differently;
  that is acceptable, but it must be documented and tested.
- Long paths, junctions, and 8.3 names must be tested against the ACL grant, not assumed.

### 1.3 Signing and distribution

The launcher is currently unsigned and `bin/` is gitignored; packaging must ship the binary and its
manifest, sign both (Authenticode), and have the driver verify the signature in addition to the hash.
Unsigned builds stay `unavailable`, which fails closed.

## 2. macOS: evaluation and recommendation

macOS has no supported public API that gives one process a custom filesystem + network profile with
per-project, dynamic paths. The realistic options:

| Approach | Real filesystem isolation | Process isolation | Child inheritance | Network restriction | Toolchain compatibility | Signing/notarization | Distribution | Verdict |
|---|---|---|---|---|---|---|---|---|
| **App Sandbox + entitlements** (helper app) | Yes, container + security-scoped bookmarks | Yes (sandboxed process) | Children inherit the container | Only boolean `network.client`; **no destination filtering** | Poor for arbitrary toolchains; dynamic per-project paths need bookmarks granted by the parent app | Required entitlement; App Store friendly | Mac App Store / Developer ID | Not sufficient alone: cannot express per-project read-only roots, and network policy is all-or-nothing |
| **Seatbelt / SBPL profile** (launcher applies profile, then execs) | Yes: deny-default with per-path literals/parameters | Yes | Sandbox is inherited across `fork`/`exec` | Allow/deny, localhost; **no arbitrary destination sets** | Good: paths are parameters, so the toolchain allowlist maps directly | No special entitlement; sign + notarize the launcher | Developer ID | **Recommended v1 driver**, with the deprecation risk stated |
| **sandbox-exec command** | Same mechanism as Seatbelt | Yes | Inherited | Same coarse rules | Same | n/a | n/a | Do not ship: CLI is deprecated and unmaintained; use the profile API through a launcher instead |
| **Endpoint Security** | No (observes/denies events; not a general sandbox) | Can deny `exec`, monitor file events | n/a | No | n/a | Apple-granted entitlement required, root daemon | Effectively unavailable for a general app | Future defence-in-depth only |
| **Network Extension content filter** | n/a | n/a | n/a | Yes: per-flow destination filtering with audit-token attribution | n/a | System extension, user approval | Developer ID + notarization | The only realistic path for macOS destination policy; scoped to OB-40W |
| **Virtualization.framework VM per project** | Strongest: separate kernel | Strongest | VM boundary | Guest network policy is enforceable at the virtual NIC | Requires a guest image with the toolchain; heavy | Sign + notarize; no special entitlement | Developer ID | High-assurance option for later; too heavy for v1 default |
| **Hardened Runtime / XPC helper** | No | No (XPC is an IPC pattern, not isolation) | n/a | No | n/a | Required for notarization anyway | — | Supporting measures, not isolation |

### Recommendation

Ship a **signed, notarized Seatbelt launcher** for macOS v1.0:

1. The launcher validates its request (protocol 2 or its successor), builds a deny-default SBPL profile
   from the plan, applies it with the profile API using path parameters (no string interpolation of
   user paths), verifies the application succeeded, then `exec`s the child. Failure to apply the
   profile exits non-zero with a reason; it never execs unconfined.
2. The profile allows: read on the project root (read-only mode) or read/write on it; read on listed
   toolchain directories; read/write on the execution temp tree; read on system libraries and
   `/dev/null`, `/dev/urandom`; `deny network*` unless the driver can enforce the requested policy.
3. Process tree: the launcher puts itself and the child in a process group and terminates the group on
   cancel/timeout; `sandbox_init` inheritance covers fork/exec, but tree termination still needs the
   launcher's own bookkeeping (macOS has no Job Object).
4. Verification: hash + signature of the launcher, protocol handshake, and the same live test as
   Windows (allowed read, allowed write in temp, denied read outside, denied network, denied child
   escape). Report `verified` only after all pass.
5. Stated limitations: Seatbelt/SBPL is deprecated and undocumented, though Apple has announced no
   removal date; it is not usable for Mac App Store distribution; it cannot enforce destination
   policies; its guarantees are filesystem-centric. The plan must include a migration path to either a
   Network Extension + VM architecture or an Endpoint Security-based monitor, and the readiness report
   must carry the deprecation state.

### What is explicitly not claimed

- Not claimed: App Sandbox alone gives per-project least privilege for arbitrary toolchains.
- Not claimed: Seatbelt provides destination-level network filtering; it does not.
- Not claimed: macOS confinement exists in this build; it does not, and every macOS agent execution
  must therefore be refused until the launcher ships and verifies.
