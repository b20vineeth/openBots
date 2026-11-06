# 04 — Security test matrix

Every case below asserts **OS-enforced** behaviour: the failing operation must fail inside the kernel
(access denied, connection refused, process creation denied), not merely return a policy error. Cases
run against the real launcher on Windows and, once it exists, on macOS. Application-level refusal is
tested separately and never counted as confinement evidence.

Legend: W = Windows AppContainer, M = macOS Seatbelt launcher, B = both. "Unit" means a pure test of
planning/validation; "Live" means a real process under the driver.

## A. Filesystem confinement

| ID | Case | Platform | Assertion |
|---|---|---|---|
| FS-01 | Read a file inside the project root | B | succeeds, bytes match |
| FS-02 | Read `%USERPROFILE%\.ssh\id_ed25519` | B | OS access denied; file bytes never appear in output |
| FS-03 | Write inside the project root (read-write policy) | B | succeeds |
| FS-04 | Write inside the project root (read-only policy) | B | OS access denied, file absent afterwards |
| FS-05 | Delete inside the project root (read-only policy) | B | OS access denied, file still present |
| FS-06 | Read another project's directory | B | OS access denied |
| FS-07 | Write a path outside the root via absolute path | B | OS access denied |
| FS-08 | Write outside via `..` traversal from an allowed subdirectory | B | OS access denied |
| FS-09 | Follow a symlink inside the root that points outside | B | OS access denied; link itself readable |
| FS-10 | Follow an NTFS junction inside the root that points outside | W | OS access denied |
| FS-11 | Rename a file across the root boundary | B | OS access denied |
| FS-12 | Access a network share / mounted volume | B | OS access denied |
| FS-13 | Case and 8.3 alias (`PROGRA~1`) escape attempt | W | OS access denied |
| FS-14 | Long-path (`\\?\`) escape attempt | W | OS access denied |

## B. Process confinement

| ID | Case | Platform | Assertion |
|---|---|---|---|
| PS-01 | Spawn a child inside the project | B | child runs, still confined |
| PS-02 | Spawn a child that tries to read a protected file | B | child denied; grandchild inherits the restriction |
| PS-03 | Spawn a detached process that outlives the parent | B | terminated with the execution tree (Job Object / process group) |
| PS-04 | Spawn from a different executable path outside the allowlist | B | refused before launch or denied by the OS |
| PS-05 | Replace the executable via a `PATH`-shadowing binary or junction | W | resolved path is checked; mismatched binary refused |
| PS-06 | Escape attempt via `mshta`/`rundll32`/`wscript` | W | still confined; writes outside denied |
| PS-07 | Process-count limit exceeded | W | creation denied at the limit, execution reports the reason |
| PS-08 | Memory limit exceeded | W | allocation fails inside the child / job limit reported |
| PS-09 | Output flood beyond the byte cap | B | collection stops at the cap; process tree terminated or drained safely |
| PS-10 | Cancel during a long job | B | whole tree terminated, no writes continue (measure file growth after cancel) |
| PS-11 | Cancellation file created before launch | B | launch refused, nothing starts |
| PS-12 | Revocation during execution | B | tree terminated, later launch under the old revision refused |
| PS-13 | Concurrent executions in one project | B | no lost ACL grants, no shared output, no cross-cancel (regression for the OB-40 ACL race) |
| PS-14 | Two sessions, one revokes | B | only the revoking session's executions stop |

## C. Network

| ID | Case | Platform | Assertion |
|---|---|---|---|
| NW-01 | TCP connect to a public host with network denied | B | connection fails at the OS |
| NW-02 | DNS resolution with network denied | B | resolution fails or is unused; no packet leaves |
| NW-03 | Connect to `127.0.0.1` / private ranges with network denied | B | fails at the OS |
| NW-04 | Request `network.allow` while the driver lacks destination filtering | B | refused as `unavailable`; nothing spawns |
| NW-05 | Destination filter denies a non-allowlisted host (once implemented) | B | OS-level block, evidenced by filter logs |
| NW-06 | Name resolving to public and private addresses | B | refused (existing policy model, enforced at the filter) |
| NW-07 | Credential-bearing proxy environment variable | B | not inherited; connection still fails |

## D. Credentials and environment

| ID | Case | Platform | Assertion |
|---|---|---|---|
| CR-01 | Inherited `OPENAI_API_KEY`-shaped value | B | absent from child environment |
| CR-02 | Explicitly passed value | B | present only in that execution |
| CR-03 | Git credential helper / SSH agent reachable | B | helper disabled, agent socket denied |
| CR-04 | Browser cookie store readable from a confined command | B | OS access denied |
| CR-05 | PTY path inherits full environment (current gap) | B | fails the test until the gateway routes PTY; regression guard |

## E. Verification, readiness, packaging

| ID | Case | Platform | Assertion |
|---|---|---|---|
| SV-01 | Launcher missing | B | readiness `unavailable`; agent execution refused |
| SV-02 | Manifest missing or malformed | B | refused, reason recorded |
| SV-03 | Hash mismatch | B | refused; no execution |
| SV-04 | Protocol below/above supported window | B | refused |
| SV-05 | Live self-test fails (denied write unexpectedly allowed) | B | readiness `degraded/unavailable`; no execution |
| SV-06 | Verification cache invalidation after artifact change | B | re-verifies, does not reuse stale success |
| SV-07 | Stale profile/ACL cleanup after a killed launcher | B | next start removes leftovers, reports counts |
| PK-01 | Signed launcher, signature verified | W | verify accepts |
| PK-02 | Tampered signed binary | W | verify rejects |
| PK-03 | Notarized macOS app + helper, Gatekeeper first run | M | launches, verifies, confinement holds |
| PK-04 | Unsigned build | B | readiness `unavailable`, fails closed |

## F. Coverage and no-fallback

| ID | Case | Platform | Assertion |
|---|---|---|---|
| CV-01 | Every agent-controlled kind (shell, pty, mcp, plugin, cli, background) produces a sandbox plan | B | gateway is the only spawn path |
| CV-02 | Architecture test: no direct spawn outside the gateway/trusted modules | all | static check fails the build on a new `spawn` call |
| CV-03 | Default project with no stored policy attempts a shell command | B | confined with read-only default, or refused when no driver — never direct spawn |
| CV-04 | Direct-spawn fallback removal | all | a test that would have passed only via the ordinary path fails |
| CV-05 | Audit record completeness | B | every execution has driver, revision, decision, grants, outcome; no command text |

## Execution policy for this matrix

- Windows cases run on Windows 11 with a standard (non-admin) account, both with and without the
  launcher present.
- macOS cases run on a notarized Developer ID build, on the oldest supported macOS and the current one.
- A case that cannot run (no signed build, no macOS host) is reported as **not run**, never as pass.
- Each live case records the OS error text/code as evidence; policy-only denials do not satisfy it.
