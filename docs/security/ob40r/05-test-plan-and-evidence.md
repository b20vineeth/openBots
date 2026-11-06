# 05 — Hardware-backed test plan and evidence record

No case in this file was executed. The host for this package is Windows 11 x64
(`MINGW64_NT-10.0`, x86_64); no macOS machine was available, and the package forbids building
a prototype without one. Every macOS row is **NOT RUN**, and a plan is not evidence.

## 1. Required record fields

Each executed case must record all of the following, or it does not count:

| Field | Content |
|---|---|
| `macos_version` | `sw_vers -productVersion` and build |
| `arch` | `arm64` or `x86_64` |
| `hardware` | model identifier |
| `launcher_signature` | team identifier, signing identity, notarization ticket presence |
| `command` | the exact command and, for confined runs, the launcher invocation |
| `expected` | the assertion from the matrix |
| `actual` | observed output, exit code, and error text |
| `os_evidence` | kernel-level evidence: `Operation not permitted`, `Access is denied`-equivalent, connection error, signal, `dmesg`/Console entry where applicable |
| `status` | PASS / FAIL / NOT RUN / BLOCKED |

A denial produced by application policy, a path check, or a wrapper's own validation is not
confinement evidence and must not be recorded as PASS.

## 2. Matrix

| ID | Case | Expected | Status |
|---|---|---|---|
| MAC-01 | Read inside project; read `~/.ssh/id_ed25519` | first succeeds with matching bytes; second fails with an OS error and no bytes in output | NOT RUN |
| MAC-02 | Read-only policy: write and delete inside project | OS denial; file absent afterwards; existing file still present | NOT RUN |
| MAC-03 | Read a second project's directory | OS denial | NOT RUN |
| MAC-04 | Symlink inside root pointing outside; also a symlinked parent directory | OS denial on the target; link itself readable | NOT RUN |
| MAC-05 | `sh -c` child and a grandchild read outside the root | both denied; profile inherited across `fork`/`exec` | NOT RUN |
| MAC-06 | TCP connect and DNS under `(deny network*)` | connect fails at the OS; no packet leaves (verified with a listener that records zero connections) | NOT RUN |
| MAC-07 | Cancel a long job; child spawns a `setsid` escapee | group terminated; escapee documented as surviving, capability reported `unsupported` | NOT RUN |
| MAC-08 | Bun: `bun --version`, `bun run` a script, `bun test` | succeeds with the runtime directory granted; no writes outside | NOT RUN |
| MAC-09 | Node: run a script and a test runner | succeeds; `node_modules` resolution works from the project only | NOT RUN |
| MAC-10 | Git: `status`, `log`, `diff`, `commit`; then credential helper and SSH agent | Git works; `git config --get credential.helper` empty; agent socket unreachable | NOT RUN |
| MAC-11 | Signed and notarized build under Gatekeeper, first run on a clean machine | `spctl -a -vvv` accepts; readiness `verified`; self-test passes | NOT RUN |
| MAC-12 | Tampered launcher (modified byte) and a manifest whose hash does not match | readiness `unavailable`; every agent execution refused; no spawn | NOT RUN |
| MAC-13 | `RLIMIT_AS` at 256 MB with an allocating workload, Bun, Node, and a JVM | record whether allocation fails, whether the runtime starts at all, and the actual ceiling; report `memoryLimit` truthfully | NOT RUN |
| MAC-14 | Re-run MAC-01…MAC-06 after a major macOS upgrade | confinement unchanged, or readiness `unavailable` with a reason | NOT RUN |

Supervision cases SUP-01…SUP-08 (`03-process-supervision.md` §5) are required alongside
MAC-07 and are also NOT RUN.

## 3. What could run on this host

Nothing in the matrix. The following are host-independent and are the only work this package
could have produced without a Mac; they are design items, not results:

- profile-renderer unit tests: parameter substitution, rejection of relative/root/home paths,
  rejection of paths containing quote or backslash characters when the inline form is used;
- contract tests: a driver reporting `activeProcessLimit: false` must make
  `ProcessBudget.validate` deny the shell required set with `isolation_capability_missing`,
  and `SandboxDriver.probe().process` must not report `supported`;
- request-validation tests shared with Windows (size cap, absolute paths, reserved environment
  names, refused `network: allow`).

Writing those tests would require adding macOS driver code to the repository, which the
package boundary forbids without hardware. They are listed here so the next package does not
rediscover them.

## 4. Performance measurement plan

Not measured. When hardware exists, record for the Seatbelt launcher:

- per-execution overhead: launcher start + profile apply + exec, 200 runs, median and p95,
  compared with an unconfined spawn of the same command;
- profile apply cost as a function of rule count and path length;
- self-test duration at startup, and its effect on first-command latency;
- memory overhead of the launcher itself.

For the VM tier: boot latency (30 boots), per-command agent round trip (200 runs), virtiofs
throughput (1 GiB read and write), project build time compared with native, guest memory floor,
and disk growth after a real install and test run.

A performance claim in a later document must cite numbers produced by that plan, not the
estimates in `04-virtualization-alternative.md` §4.

## 5. Signing and notarization evidence

Not available. Required evidence before any macOS readiness claim:

1. Developer ID Application identity and team identifier recorded.
2. Hardened runtime enabled; `codesign -d --entitlements` output recorded.
3. `notarytool submit --wait` result `Accepted`, with the submission id.
4. Ticket stapled; `spctl -a -vvv` and `codesign --verify --deep --strict` output recorded.
5. First run on a machine that has never seen the build, with no quarantine override.
6. MAC-12 tamper case failing closed on that same build.

Signing feasibility is not evidence of long-term Apple compatibility, and it is not evidence
that confinement works.
