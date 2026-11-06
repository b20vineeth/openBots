# 05 — Implementation plan (OB-40R…OB-40X), risks, release criteria

Architecture only. Nothing below is implemented; sequencing is chosen so that no stage flips a default
or removes the fallback before the previous stage's gates pass.

## 1. Sequence

### OB-40R — Driver contract and gateway scaffolding (no behaviour change)
- Extract `SandboxDriver` from `WindowsSandboxDriver`; add tri-state capability reporting and
  `prepare`/`terminate`/`cleanup` to the Windows implementation.
- Add `ExecutionGateway` with policy-derived plans and the audit record, initially invoked only by the
  shell path that already sandboxes (same external behaviour).
- Add the architecture test that bans spawns outside the gateway/trusted modules.
- Exit: existing AppContainer suite, protocol v2, acceptance, and shell tests unchanged; gateway used
  by the sandboxed shell path; audit records present.

### OB-40S — Windows runtime allowlist and grants
- Signed allowlist (Bun, Node, Git, package managers, build tools, test runners) with path resolution
  and junction checks; cache/config redirection into the execution temp tree; sanitized Git config.
- Compatibility tests for each runtime: install, build, test in a real project under confinement.
- Exit: T-S runtime cases pass; no profile-wide grant exists; refusals name the missing runtime grant.

### OB-40T — Route PTY, MCP, plugins, CLI, background through the gateway
- Each path builds an `ExecutionRequest`; PTY keeps interactivity while confined; MCP env allowlist
  becomes the gateway's environment source.
- Exit: CV-01/CV-02 pass; PTY/MCP/plugin live tests show OS denial outside the project; no direct
  spawns remain; audit records for every kind.

### OB-40U — macOS Seatbelt launcher
- Signed, notarized launcher with protocol handshake, SBPL profile parameters, process-group
  termination, and the same live self-test; capability table marks `network.destinationFilter`
  unavailable.
- Exit: full M-column matrix green on the oldest supported macOS and current; readiness reports
  `verified`; deprecation warning present.

### OB-40V — Startup verification and readiness
- Verification at app startup, cached by artifact/OS identity, exposed to the execution system and UI;
  stale-resource cleanup; failure states block execution.
- Exit: SV-01…SV-07, PK-01…PK-04 pass; a broken launcher makes every agent execution refuse with a
  named reason.

### OB-40W — Network enforcement
- Windows: per-profile WFP filters tied to the AppContainer SID; macOS: Network Extension content
  filter with per-process attribution. Default deny; allow-list only through a policy revision.
- Exit: NW-01…NW-07 pass with OS/filter evidence; a confined process cannot reach a non-allowlisted
  destination even with raw sockets; DNS/IP policy enforced.

### OB-40X — Default-on flip and fallback removal
- Default policy: project **read-only**, network **deny**. Write/delete require an approved capability
  and an enforceable control. Remove `SandboxLaunch.owns`'s ordinary path; a policy that cannot be
  enforced refuses.
- Update the shell test suite: default-on cases + explicit refusals on unsupported platforms.
- Exit: CV-03/CV-04/CV-05 pass; full matrix green on Windows and macOS; no unconfined agent process is
  reachable in the build; docs updated; release criteria met.

## 2. Dependency graph (work packages)

```
OB-40R (contract+gateway)
   ├── OB-40S (Windows grants) ──┐
   ├── OB-40T (surface routing) ─┤
   └── OB-40U (macOS launcher) ──┤
                                 ├── OB-40V (startup verification)
                                 └── OB-40W (network enforcement)
                                              │
                                        OB-40X (default-on, fallback removal)
```

OB-40S and OB-40T can run in parallel; OB-40U is independent of S/T but must finish before X. V and W
both depend on R and on at least one platform driver; X depends on all of them.

## 3. Risks and unresolved decisions

| Risk / decision | Impact | Mitigation / owner decision |
|---|---|---|
| Seatbelt/SBPL is deprecated and undocumented | macOS driver may break in a future OS; Mac App Store distribution impossible | Ship with a deprecation flag in readiness; plan migration to Network Extension + VM or an ES monitor; test on each macOS release |
| No Linux confinement (deferred) | Linux users cannot run agent commands under v1.0 rules | Refuse with a clear reason; document that v1.0 supports Windows/macOS only |
| Windows destination filtering needs WFP per AppContainer SID | Network allow-lists are unavailable until OB-40W; dependency-fetching builds fail | Default deny is already the safe state; make the refusal explicit and actionable |
| Runtime grants widen the boundary | A granted toolchain dir is readable by the confined process | Directory-scoped RX only, junction-checked, signed allowlist; never profile-wide |
| macOS destination filtering requires a system extension | Install friction, user approval, more attack surface | Keep network denied by default; make the extension optional and only for `network.allow` |
| Token cost of per-execution profile creation (200–900 ms observed) | Slow first command, test flakiness | Cache profiles per (project, policy) only if the identity model allows; otherwise document the cost |
| Stale AppContainer profiles/ACLs after a crash | Leftover state, possible ACL clutter | Startup cleanup sweep (OB-40V), idempotent |
| PTY confinement may break interactive tooling | Terminal features regress | Confine the PTY process; test real interactive shells; refuse rather than unconfine |
| Audit records could leak secrets | Privacy/incident exposure | Never store command text or arguments; store hashes/shape and reason codes |
| Default read-only breaks builds that write caches | UX regression | Redirect caches into the execution temp tree; approval path for project write |
| Signing identity availability | Unsigned builds cannot enforce | Unsigned builds report `unavailable` and fail closed; release builds are signed/notarized |

Open decisions requiring product input:

1. Whether `network.allow` is in v1.0 at all, given the OS work required; if not, the UI must say
   "network unavailable in sandbox" rather than offering a toggle.
2. Whether plugins may request extra filesystem grants interactively, and how that grant is scoped and
   revoked (revision bump vs. per-execution token).
3. Whether macOS ships Seatbelt in v1.0 or waits for the VM/Network Extension architecture.
4. Retention period and location for audit records (they contain project IDs and paths).

## 4. Production release acceptance criteria

A build is releasable only when all of the following hold, evidenced on real hardware:

1. Every agent-controlled process kind is created by the gateway; the architecture test proves no
   direct spawn path remains.
2. Default policy is read-only project + network deny; write/delete require an approved, enforceable
   capability; an unenforceable request is refused.
3. Startup verification passes and reports verified driver, version, protocol, capability table, and
   OS build; any failure blocks agent execution with a named reason.
4. The full test matrix passes on Windows 11 and on the supported macOS versions, with OS-level denial
   evidence; no case is skipped silently.
5. Revocation, cancellation, and tree termination stop all writes within the documented bound.
6. Concurrent executions show no grant loss, no cross-cancel, and no shared output.
7. Artifacts are signed (Authenticode / Developer ID + notarization); tampering is detected.
8. Audit records exist for every execution and contain no command text or credentials.
9. Documentation states exactly which capabilities are verified, unavailable, or unsupported per
   platform, including the Seatbelt deprecation and the deferred Linux support.
10. OB-40's own acceptance criteria are re-verified; this package does not mark them complete.

Until then OB-40 remains **incomplete** and no release claim is made.
