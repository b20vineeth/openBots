# ShellTool sandbox integration (OB-40O-02B)

Branch `feature/OB-40-agent-security-sandbox`, base `315c0233`. Windows 11 x64, standard user,
no elevation. This section describes what now runs, and what evidence supports it. OB-40 as a
whole is still not complete and not release ready.

## Execution chain

`ShellTool` → `SandboxService.evaluate` (already in the permission floor) → policy read at launch →
`SandboxRequest.build` (protocol v2) → `ProcessBudget.validate` → `WindowsSandboxDriver` verification →
AppContainer launcher → child.

`Shell.create` re-reads the project policy in `planFor` before every spawn. Only the project's stored
policy and its own directory contribute to the decision; the command string contributes nothing to
the grant, and a denial returns `Sandbox.RefusedError` instead of spawning.

## When confinement applies

- A project whose policy names `shell.execute`, or whose mode is `read-only`, makes the sandbox
  responsible for shell execution. At the first such command the driver verifies the packaged
  launcher (hash + protocol handshake + allow/deny self-test); the result is cached against the
  artifact.
- Verification failure refuses the command. There is no fallback spawn with the caller's authority.
- A standard project that never wrote a sandbox policy keeps the ordinary spawn path, which is why
  existing shell behavior is unchanged.

## Grants

- Roots come from `location.project.directory` only. The working directory must be inside it.
- `read-only` mode, or a denied `filesystem.write`, produces a read-only root (`RX`). Otherwise the
  root is `read-write` (`Modify`).
- A read-write grant includes deleting, and the driver cannot separate the two, so a policy that
  allows writing but denies deleting is refused as `unsupported_capability` rather than approximated.
- `ProcessBudget.validate({ isolation: "required" })` requires memory, active-process, timeout,
  cancellation, and tree-termination capabilities; a missing capability denies launch.

## Output, cancellation, revocation

- The launcher's child writes straight to the app-owned output root through an inherited handle.
  `Shell.create` polls that file with `stat` plus bounded reads (256 KiB per chunk) and maintains
  byte and newline counts, so existing `Shell.output`/`Shell.result` truncation and persistence work
  without loading the file into memory.
- Each execution gets `<output dir>/sandbox/<shell id>/` as its authorized temp tree and
  `cancel.flag` inside it. Tool interruption, `shell.remove`, and session revocation write that flag;
  the launcher terminates the job object (and a 1.5 s launcher kill is the backstop, which also kills
  the job). `Shell.remove` waits for the launcher to exit before unlinking the output.
- `SandboxService.revoke` and a stored policy change terminate live executions through the
  process-local registry in `src/sandbox/execution.ts`, so a job cannot keep running under
  permissions the project just revoked.
- Exit mapping: `ok` → exited with the child's code, `timeout` → `timeout` (124), `cancelled` →
  `killed` (125). A launcher response failure is reported as the command's own failure with the
  reason appended to its captured output; it never becomes a direct spawn.

## Launcher changes required by integration

Two changes were necessary, and each is covered by an integration test rather than added speculatively:

1. **Protocol 2 is required.** The driver now rejects a manifest below protocol 2, and the packaged
   manifest was regenerated as `version 0.4.0, protocolVersion 2` with the rebuilt binary's SHA-256.
2. **Quoted arguments are accepted.** The launcher previously rejected any argument containing `"`,
   which made nearly every real shell command unsandboxable. Arguments are now escaped with standard
   Windows quoting and only NUL characters are rejected. Commands such as `type "<path>"` now run.
3. **Directory ACL grants are serialized.** Two executions starting together each add their own SID
   to the same project root by reading and rewriting that directory's DACL, so one could drop the
   other's freshly added ACE. A direct launcher-level repro (two concurrent jobs writing into one
   granted root) lost one write in 7 of 25 iterations, and the integration suite failed the same way
   roughly once in ten runs. Grants now take a session-local named mutex; the same repro lost 0 of
   25, and the concurrency case passed every repeated run.

## Evidence (this session)

| Check | Result |
|---|---|
| ShellTool through AppContainer (15 cases in `test/tool-shell.test.ts`) | 15 pass |
| Launcher acceptance suite (13 cases) | 13 pass, `DECISION=PASS` |
| Protocol v2 suite (12 cases) | 12 pass, `DECISION=PASS` |
| Driver + sandbox policy + request bridge + process isolation (4 files) | 57 pass, 0 fail |
| ShellTool full file | 57 pass, 63 skip, 4 fail — all four reproduced at `315c0233` (PowerShell native timeouts, line-limit and change-set counters) |
| Launcher concurrency repro (two jobs, one granted root) | 7/25 losses before ACL serialization, 0/25 after |
| `bun run check` (root) | 34/34 tasks pass |
| Desktop typecheck and `bun run build` | pass |

The 15 integration cases are: authorized read, authorized write, protected read denial, protected
write denial, cross-project denial, junction escape denial, read-only write denial, environment secret
isolation, timeout, cancellation, concurrent execution, revocation during execution, refusal after a
denying policy change, missing launcher, and corrupted launcher.

## Still open

- The policy gate is opt-in: a project in the default `standard` mode with no stored policy does not
  sandbox its shell commands. Routing every shell through the launcher by default needs a decision
  about runtimes (bun, node, git) that the container can load and about the performance cost.
- No network capability is granted, so sandboxed commands cannot reach the network at all. Policies
  that need public network access inside a sandboxed shell are unsupported.
- Per-execution AppContainer profile deletion is best-effort; a crashed launcher can leave a profile
  and its ACL entries behind. No sweep exists.
- launcher verification happens on the first sandboxed command per process, not during startup.
- `Shell.timeout(id, duration)` cannot retime an already-running launcher job; the timeout is fixed
  at launch (zero becomes the launcher's 24-hour maximum).
- macOS remains unsupported, and the launcher is unsigned.
