# OB-40 agent security verification

Verification date: 2026-11-06. Host: Windows 11 x64 (Bun). Branch
`feature/OB-40-agent-security-sandbox`, HEAD `60c2d7c4`, base `b623e30b`.
macOS was not available; every macOS row is NOT TESTED.

This record separates what the application checks from what the operating system
enforces. A rule that only runs in-process is not evidence of confinement.

## Package coverage

| Package | Commit | Status | Evidence |
|---|---|---|---|
| OB-40B sandbox policy | `6be3fe3b` | implemented | `test/sandbox.test.ts`, policy/capability/service tests |
| OB-40G credential encryption | `534a94c1` | implemented | `credential-encryption`, `credential-keystore`, `secret-scrub` tests; DPAPI key load observed on this host |
| OB-40E network restrictions | `f1a9673c` | partial | `test/network-ssrf.test.ts` (56); Code Mode uses the bound transport; webfetch does not |
| OB-40C filesystem isolation | `19833b1c` | partial | `test/filesystem-scope.test.ts`; application-level scope and protected directories only |
| OB-40D process isolation | `60c2d7c4` | partial | `test/process-isolation.test.ts`; environment allowlist and budgets, no OS confinement |
| OB-40F MCP/plugin sandbox | — | not started | blocked: no confinement mechanism to run extensions under |
| OB-40H settings and diagnostics | — | not implemented | blocked: local tooling was unavailable when attempted |

## Boundary matrix

Status values: PASS (verified by a test that exercises the boundary), PARTIAL
(verified for part of the path), FAIL (bypass demonstrated), NOT TESTED,
BLOCKED (no mechanism exists).

| Boundary | Windows | macOS | Notes |
|---|---|---|---|
| Sandbox policy decisions | PASS | NOT TESTED | 26 policy tests; approval modes cannot lift mode-level denials |
| Filesystem scope (app tools) | PASS | NOT TESTED | traversal, symlink, junction, case, UNC, read-only, protected dirs |
| Filesystem confinement (shell/CLI) | BLOCKED | BLOCKED | no OS mechanism; a shell can read anything the user can |
| Process containment | BLOCKED | BLOCKED | no Job Object/restricted token/sandbox profile |
| Resource limits | PARTIAL | NOT TESTED | budgets validated; not enforced by any spawner |
| Network restrictions (Code Mode) | PASS | NOT TESTED | bound connection, per-hop redirect validation |
| Network restrictions (webfetch) | PARTIAL | NOT TESTED | literal local/metadata refused; redirects followed unchecked |
| Network restrictions (MCP HTTP/SSE) | NOT TESTED | NOT TESTED | transports do not consult the network policy |
| MCP stdio isolation | PARTIAL | NOT TESTED | environment sanitized; no filesystem/process confinement |
| Plugin isolation | BLOCKED | BLOCKED | plugins execute in the privileged process |
| External CLI isolation | PARTIAL | NOT TESTED | environment sanitization only |
| Credential encryption | PASS | NOT TESTED | AES-256-GCM envelope; DPAPI on Windows |
| Credential redaction | PASS | NOT TESTED | secret-scrub tests over text, headers, URLs, values, environments |
| Project isolation | PARTIAL | NOT TESTED | policy is project-scoped; no end-to-end cross-project execution test |
| Settings UI | BLOCKED | BLOCKED | OB-40H not implemented |

## Penetration scenarios executed

Network (real local servers and an injected resolver, no external network):
loopback v4/v6, IPv4-mapped IPv6, link-local, CGNAT, ULA, unspecified, multicast,
reserved, cloud metadata addresses and hostnames, alternative IPv4 forms,
IDN/trailing-dot/case forms, mixed public/private DNS answers, rebinding
(resolver consulted once, connection bound to the validated address), redirect
to metadata/loopback/link-local/private, multi-hop redirects, redirect loops and
hop limits, cross-origin authorization/cookie stripping, same-origin credential
retention, response size cap, request timeout, unsupported scheme.

Filesystem (real temporary directories, real links): `../` traversal, absolute
and drive-relative escape, UNC path, file symlink escape, directory
symlink/junction escape, case-variant containment, nonexistent write target,
read-only read/write/delete, delete outside scope, approved external directory,
per-execution temporary directory, protected credential directory inside an
approved root, empty scope, unknown capability.

Process: environment allowlist contents, credential exclusion by name and value
shape, credential-shaped host value refused even when approved, budget defaults
and validation, required-isolation denial.

Not executed: detached-child escape, nested-shell escape, fork/memory exhaustion,
IPC spoofing, malicious plugin or MCP server, prompt-injection payloads,
cross-project execution, packaged desktop build.

## Findings

| ID | Severity | Finding |
|---|---|---|
| F-1 | P0 | No OS filesystem or process confinement. Shell, PTY, MCP stdio, and external CLIs run with the user's authority; OB-40C/OB-40D controls are application-level only. |
| F-2 | P0 | Untrusted plugins execute inside the privileged core process (OB-40F not implemented). |
| F-3 | P1 | Webfetch sends through Effect's `HttpClient`: DNS is resolved by the client and redirects are followed internally, so a public URL that redirects to a metadata or private address is not refused. |
| F-4 | P1 | MCP HTTP/SSE transports do not consult the network policy; server URLs and redirects are unvalidated. |
| F-5 | P1 | Resource budgets are validated but not enforced; no process audit records exist. |
| F-6 | P2 | Project network policy is in-process only and is lost on restart; UI for it does not exist (OB-40H). |
| F-7 | P2 | Encrypted credential values may persist in SQLite WAL pages, temporary files, and backups; encryption covers the current row, not historical storage. |

## Verification runs

- `bun test` (11 security files, from `packages/core`): 352 pass, 0 fail.
- `bun typecheck` (from `packages/core`): clean, 1,912 files.
- `bun test test/mcp-attach.test.ts test/mcp-oauth.test.ts`: 33 pass, 2 fail —
  both pre-existing session-routing failures reproduced at base `b623e30b`.
- `oxlint` and `ast-grep` on changed files: 0 findings.
- Root `bun run check`: fails on a pre-existing lint error in
  `packages/gui-extensions/src/file/open-in-app.tsx`, unrelated to OB-40.

## Performance

Measured on this host (more than 4 GB RAM; low-memory behavior was not verified):
sandbox policy decision 808 ns, evaluate 5.7–8.8 µs, permission assert
406–432 µs; network policy check 1.8 µs, address check 1.1 µs, local request
4.0 ms, two-hop request 7.8 ms; credential seal/open 7.7/5.6 µs at 60 B and
19.9/15.1 µs at 4 KiB; DPAPI key load about 1.1 s at startup; process RSS for
the benchmark runs about 47 MiB.

## Release decision

**BLOCKED.**

Reasons: F-1 and F-2 are P0 and unresolved; OB-40F and OB-40H are not
implemented; macOS verification is absent; 4 GB RAM behavior is unmeasured. A
build passing is not evidence of isolation.

To unblock: ship and verify a confinement mechanism (Windows restricted token
or AppContainer launcher, macOS signed sandbox profile), move webfetch and MCP
transports onto the validated network path, implement OB-40F plugin/MCP
isolation, then OB-40H diagnostics, then repeat this matrix on Windows and
macOS including a 4 GB machine.
