# WP-R11 — release readiness decision

Candidate `8a5c2039f0e3ca789fae76d6669fae503da9098a` (`origin/main`, unmodified), Windows 11 x64, 2026-11-23.

# Status: NOT READY

Not `BLOCKED` (the automated layers ran and produced usable evidence) and not `READY FOR WP-13` (the mandatory
gates that need an application, packages, a second platform and a soak are unexecuted).

## Final summary

| Category | Result |
|---|---|
| Integration candidate | `8a5c2039` on `origin/main` |
| Modules verified | 9 of 23 with executed evidence; the rest NOT RUN |
| Mandatory requirements passed | 9 (automated layers only) |
| Mandatory requirements failed | 2 (providers/models, D-R11-03) |
| Blocked requirements | Sandbox/scripts (D-R11-01), macOS (REG-47), packaged/install (REG-48) |
| Automated tests passed | 4,460 (core) + 145 (server) + 273 (gui-extensions) + 109 (core targeted) + 39 (sdk) + 9 (protocol) |
| Automated tests failed | 176 (core full run) + 19 (server) |
| Stress iterations completed | **0 of 1,550** |
| P0 defects identified | 1 (D-R11-01, environment) |
| P0 defects resolved | 0 — not resolvable without a packaged launcher |
| Remaining P0 defects | 1 (environment-blocked, must stay open) |
| Remaining P1 defects | 2 (D-R11-02, D-R11-03) |
| Windows status | Automated layers executed; packaged, sandbox and application verification BLOCKED |
| macOS status | **BLOCKED** — no host |
| Packaged application status | **BLOCKED** — no artefacts |
| Security status | No bypass observed in executed layers; most of the SEC-R matrix NOT RUN |
| Release readiness | **NOT READY** |

## Why not READY

1. **No real application verification.** None of the §30 workflows (Java development, error investigation,
   conversation recovery, browser automation, extension lifecycle, cross-project security, autonomous recovery)
   was executed in the desktop application. §5 forbids substituting mocks, and this pass did not substitute any.
2. **No packaged application.** Startup, shutdown, installation, upgrade, sandbox confinement and the packaged
   CLI are unverified (REG-01, REG-02, REG-13, REG-14, REG-48).
3. **Build/test verification is blocked by the missing confinement launcher** (D-R11-01), so REG-32 has no
   execution evidence.
4. **macOS is BLOCKED** (REG-47). Windows results cannot stand in for it.
5. **Stress 0/1,550 and soak 0 h.** No concurrency, crash-recovery or long-run resource data exists.
6. **Performance: nothing measured.** No cold/warm startup, indexing, traversal or memory numbers were produced,
   so no performance statement is made in either direction.
7. **Large parts of the intelligence stack are not implemented** (SQL, logs, RCA, test generation, context
   orchestrator), so their regression rows cannot pass.

## What would move this forward

1. Produce an internal packaged build (unsigned, WP-13 owns signing) and run the packaged matrix; that alone
   unblocks REG-01/02/13/48 and gives the confinement launcher for REG-14/32.
2. Re-run `packages/server` and `packages/core` unloaded, with the CLI runtime present and outbound network
   allowed, to separate D-R11-02/D-R11-03 from real regressions.
3. Execute the seven §30 workflows against the development application with screenshots.
4. Run the stress loops and an eight-hour soak with deterministic local providers, recording memory, process
   counts and temporary-directory growth.
5. Re-run everything on macOS.
