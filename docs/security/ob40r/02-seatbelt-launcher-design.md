# 02 — Seatbelt launcher: feasibility and implementation design

Detailed design for the macOS confinement launcher. Not implemented: no macOS host and no
signing identity were available, and the package forbids building a prototype without them.

## 1. Shape

One native binary, `openbots-sandbox`, shipped beside the application executable. It has a
single job: validate a job request, construct a deny-default Seatbelt profile, apply it to
itself, verify the application succeeded, then `exec` the requested child. It never spawns a
child it has not confined, and it never exits zero after a failed application.

Language: Rust or C++ — the same decision as Windows, for the same reason (applying a sandbox
profile requires native code and a stable ABI to `libSystem`).

## 2. Protocol

The Windows launcher already defines the shape (protocol 2, stdin JSON, bounded request,
stdout JSON result). macOS must mirror it rather than invent a second protocol:

| Field | Content |
|---|---|
| `executionId`, `correlationId` | identifiers from the gateway, opaque to the launcher |
| `roots[]` | absolute path + `read-only` \| `read-write`; derived from policy, never from the command |
| `tempRoot`, `outputRoot`, `outputFile` | per-execution writable tree and output sink |
| `cancelFile` | polled for cancellation |
| `timeoutMs` | wall clock for the execution |
| `budget.maxMemoryBytes`, `budget.maxProcesses` | optional; `maxProcesses` is refused on macOS |
| `environment` | the complete child environment; no inheritance |
| `executable`, `args`, `cwd` | resolved absolute executable; args as an array, never a shell string |
| `network` | `{"mode":"deny"}`; `allow` is refused as `unavailable` |

Request size is capped (1 MiB, as on Windows). Reserved or secret-shaped environment names are
refused. A root that is a relative path, a non-absolute path, a filesystem root, or the user's
home directory is refused rather than translated into a profile rule.

## 3. Profile construction and application

Two APIs exist:

- `sandbox_init(const char *profile, uint64_t flags, char **error)` — declared in
  `<sandbox.h>`, **deprecated since 10.8**, takes one flat string.
- `sandbox_init_with_parameters(const char *profile, uint64_t flags, const char *const
  parameters[], char **error)` — **private/undocumented**, supports `(param "NAME")`
  substitution.

The design requires the parameterized form. Inlining paths into a profile string is a
string-escaping problem: a project path may legally contain `"` or `\`, and SBPL has no
escaping contract that this project can rely on, so an inlined path is a profile-injection
vector. Parameters avoid it. That dependency is the central private-API risk (§8).

Application order, per execution:

1. Parse and validate the request; refuse on any unknown field or unmet precondition.
2. Open the output sink and the cancel file as the user, before confinement.
3. Build the parameter table: project roots, runtime allowlist directories, temp tree, output
   sink, `/dev/null`, `/dev/urandom`.
4. `sandbox_init_with_parameters`; on error, write the error text to the result and exit 126.
   Never continue unconfined.
5. `setrlimit` for `RLIMIT_AS`/`RLIMIT_CPU` when the request carries them, then
   `setsid()` so the launcher is a session and group leader.
6. `execve` the child. Because the launcher execs, the confined process _is_ the child; the
   gateway sees one pid and one group.

## 4. Profile shape

```scheme
(version 1)
(deny default)

(allow process-fork)
(allow process-exec (subpath (param "PROJECT")) (subpath (param "RUNTIME_1")))
(allow file-read* (subpath (param "PROJECT")) (subpath (param "RUNTIME_1"))
                  (subpath (param "TEMP")) (subpath "/usr/lib") (subpath "/System/Library")
                  (literal "/dev/null") (literal "/dev/urandom"))
(allow file-read-metadata)
(allow file-write* (subpath (param "TEMP")) (literal (param "OUTPUT_FILE")))
(allow file-write* (subpath (param "PROJECT")))        ; read-write mode only
(allow sysctl-read)
(allow mach-lookup (global-name "com.apple.system.logger"))
(allow signal (target self))
(deny network*)
```

Rules the design fixes, with their consequences stated:

- `(deny default)` with an explicit allow-list, never `(allow default)` plus denials.
- `file-read-metadata` is allowed globally because path traversal needs metadata on ancestors;
  it exposes names, not content. This is a deliberate, documented widening.
- `process-exec` over a runtime directory is required for toolchains (`sh -c`, `git`, `node`
  spawning helpers) and means every executable in a granted directory is runnable. Filesystem
  read grants already imply that; the profile must not pretend otherwise.
- `deny network*` also denies `network-bind`, so a confined test server cannot listen. That is
  the intended v1.0 behaviour and must be documented for users, not discovered as a bug.
- `signal (target self)` stops a hostile child from killing the launcher; the launcher, not the
  child, owns cancellation and timeout.

## 5. Environment and credentials

The launcher sets the child environment to exactly the request's `environment`, with no
merge from its own. The gateway builds that value from `ProcessEnvironment.forChild`, which
already refuses inherited secrets and secret-shaped names. Additionally:

- `HOME` points at the execution temp tree, so `~/.ssh`, `~/.aws`, and browser profiles are
  outside the profile's reach even if a path is guessed.
- `GIT_CONFIG_GLOBAL`/`GIT_CONFIG_SYSTEM` point at a sanitized copy; `credential.helper` is
  emptied; `GIT_TERMINAL_PROMPT=0`; `SSH_AUTH_SOCK` is absent, and the agent socket lies
  outside the profile in any case.
- `TMPDIR` and toolchain caches (`BUN_INSTALL_CACHE_DIR`, `npm_config_cache`) point into the
  temp tree, which is the only writable location besides the project.

## 6. Timeout, cancellation, termination

- Wall clock: the launcher arms a timer; on expiry it kills the group and exits 124.
- Cancellation: the launcher polls `cancelFile`; on presence it kills the group and exits 125.
  The same file is checked once before spawn, so a pre-cancelled execution never starts.
- Termination: `kill(-pgid, SIGTERM)`, then `SIGKILL` after a bounded grace. This is the
  mechanism, not a guarantee — see `03-process-supervision.md` for what it cannot reach and
  why the capability must be reported honestly.

## 7. Verification and readiness

`verify()` mirrors Windows step for step, because the failure modes are the same:

1. Locate the launcher (explicit path, `OPENBOTS_SANDBOX_LAUNCHER`, packaged location).
2. Read `openbots-sandbox.manifest.json`; require `sha256`, `version`, `protocolVersion`,
   `minMacOS`.
3. Hash the binary and compare. A hash the launcher reports about itself is never trusted.
4. Verify the code signature and its team identifier
   (`SecStaticCodeCheckValidity` with `kSecCSCheckAllArchitectures` and the strict flag).
5. Live self-test in a throwaway tree: allowed read returns a marker, allowed write in temp
   succeeds, read of a file outside the roots is denied with an OS error, a TCP connect fails,
   a grandchild read is denied, and a cancel terminates the tree. Each result is recorded as
   evidence.
6. Report `verified` only when every step above passed; otherwise `unavailable` with a reason
   code. A signature that does not match the manifest is `unavailable`.

Readiness is cached by `(artifactHash, signatureTeamID, driverVersion, protocolVersion,
osBuild)` and invalidated on any change, including an app update.

## 8. Signing, notarization, and update integrity

- Sign with a Developer ID Application identity, hardened runtime enabled, secure timestamp.
- Notarize the app bundle, then staple. Gatekeeper assessment (`spctl -a -vvv`) and a
  first-run test on a clean machine are the evidence.
- Private-API use is not scanned for rejection by notarization, and that is exactly why
  signing is not evidence of long-term compatibility: Apple offers no contract for
  `sandbox_init_with_parameters`, no deprecation timeline for SBPL, and no App Store path for
  a launcher of this kind.
- Update integrity: the manifest ships with the binary and is the trusted artifact record.
  Regenerating it from the shipped binary defeats the check. Any binary change without a
  matching manifest fails closed until both are shipped together.

## 9. Private/deprecated API risk register

| Risk | Consequence | Mitigation |
|---|---|---|
| `sandbox_init_with_parameters` is private | Removal or signature change in a future macOS; no support channel | Pin `minMacOS`, run the self-test on every supported release, keep readiness `unavailable` on failure, carry a migration plan to the VM tier |
| `sandbox_init` is deprecated since 10.8 | Eventual removal | Use it only if the parameterized form is unavailable, and only with a path-escaping guard; otherwise refuse |
| SBPL is undocumented | Profile mistakes over-grant or break toolchains silently | Parameterized rendering, unit tests for the renderer, per-runtime compatibility fixtures (MAC-08…MAC-10) |
| Entitlement-free distribution only | No App Store; Gatekeeper friction | Developer ID + notarization; documented install path |
| No Apple reliability commitment | A major OS update can change behaviour | MAC-14: re-run the matrix after every major macOS release |

## 10. Implementation steps (when hardware exists)

1. Launcher skeleton: request decode, refusals, exit codes, result JSON — unit-testable on any
   host with a fake profile renderer.
2. Profile renderer with parameters and a rejection list (root paths, home directory, drive
   roots, non-absolute paths, non-normalized paths).
3. Apply-and-exec path, signature verification, self-test.
4. Driver module implementing `probe/verify/prepare/spawn/terminate/cleanup`, reporting
   `activeProcessLimit: false` and `treeTermination: false` honestly.
5. Packaging, signing, notarization, manifest generation.
6. MAC-01…MAC-14 on hardware, recorded per `05-test-plan-and-evidence.md`.

## 11. Stated limitations

This design confines filesystem and network access and bounds one process's memory. It does
not bound the number of processes in an execution, does not guarantee termination of every
descendant, cannot enforce a network destination allow-list, and depends on a private API with
no Apple contract. It is not a complete implementation of the isolation contract.
