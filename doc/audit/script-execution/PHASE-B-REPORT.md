# Phase B — `script_execute` implementation report

Branch: `feature/OB-script-execute` (from `origin/main` `4826085c`), commits `da4c49cc` and
`928a5a2e` plus the review follow-up on the same branch; pull request #128.
Status: implementation complete, verification complete on Windows; macOS NOT TESTED.
Companion record: [PHASE-B-SCOPE-CHANGE.md](./PHASE-B-SCOPE-CHANGE.md), the approved deferral of
Code Mode dual exposure and OB-ENV credential grants to Phase C.

## Existing infrastructure reused

- `Shell.Service` (spawn, capture, timeout, cancellation, sandbox plan).
- `ShellAuthorize.prepare` (directory resolution, external authorization, permission assertion,
  post-approval directory re-validation).
- `SandboxRequest` and `Runtime.plan` (confinement roots, runtime grants, environment filtering).
- `Runtime.locate` for the trusted Python executable.
- `Permission` for the approval request and saved rules.
- `ChangeSet` for command evidence and changed-file reconciliation.
- `Job` for the execution record the session can cancel and report.
- `Tool` plugin registry, capability guidance, Code Mode catalog and the built-in agent definitions.
- `Global` managed data directory for project-scoped staging.

No execution engine, database table, sandbox, or tracking system was added.

## Architecture

```
tool: script_execute
  ├─ ScriptPython.validate      static limits: language, size, encoding, args, timeout, purpose
  ├─ ScriptPython.resolve       Runtime.locate -> python/python3
  ├─ ScriptStore.write          <data>/script/<project>/<execution>/main.py + meta.json
  ├─ Permission assert          action "shell", resource "script:<sha256>", metadata.script = plan
  │                             metadata.command = full source (approval card renders it)
  ├─ hash re-read               staged bytes must still equal the approved digest
  ├─ compile pass               python -I -B -c "compile(open(argv[1]).read(), ...)" <file>
  ├─ run                        Shell.create with argv { executable, args:[file, ...args] }
  ├─ Job                        start + block; a cancelled job removes the shell, so the sandboxed
  │                             process ends with the job instead of running to its deadline
  ├─ ChangeSet                  recordCommand + reconcile changed files
  └─ ScriptStore.remove/sweep   default deletion; retained scripts expire after 7 days
```

`Shell.create` gained an optional structured `argv` and `inheritEnv: false`. With `argv`, the
executable and every argument cross the process boundary as separate values; the shell is never
started and `command` is display/planning text only. The planner-readable command names only the
interpreter and the staged file, so user arguments cannot influence runtime planning.

## Tool contract

Input: `language`, `source`, `purpose`, optional `args`, `timeoutMs` (default 120 s, max 10 min),
`dryRun`, `retention` (`none` default, `on-failure`, `always`), optional `workdir`.

Output: `executionId`, `language`, `status` (`completed`/`failed`/`cancelled`/`timed_out`), `exit`,
`durationMs`, `outputPreview`, `outputTruncated`, `outputFile`, `artifacts`, `verification`,
`error`, `scriptHash`, `retained`, `dryRun`.

Approval metadata carries the project/agent session context, the full source, the digest, language,
argv, resolved workdir, runtime executable, timeout, retention, filesystem and network policy, and
the credential policy. A changed byte or a changed plan therefore produces a different hash and a
different approval request.

## Files

New:
- `packages/core/src/script/store.ts`
- `packages/core/src/script/python.ts`
- `packages/core/src/tool/plugin/script.ts`
- `packages/core/test/tool-script-execute.test.ts`
- `packages/core/test/script-store.test.ts`
- `doc/audit/script-execution/PHASE-B-REPORT.md`
- `doc/audit/script-execution/PHASE-B-SCOPE-CHANGE.md`

Modified:
- `packages/core/src/shell.ts` — structured argv, `inheritEnv: false`.
- `packages/core/src/shell/authorize.ts` — `skipScan`/action/metadata/roots options; default path
  unchanged.
- `packages/core/src/plugin/internal.ts` — registration.
- `packages/core/src/builtin-agent.ts` — eligible agents receive the tool.
- `packages/core/src/plugin/agent.ts` — shared when-to-script guidance.
- `packages/core/src/codemode/instructions.ts` — Code Mode guidance.

## Security verification

- Approval is bound to a SHA-256 of the exact source; the staged file is re-read and re-hashed after
  approval and before spawn.
- Scripts are staged under the managed data directory, not the project. The directory name is
  generated, canonicalized with `realpath`, and cleanup refuses anything that is not a direct child
  of the project store.
- Junction/symlink redirection of the project store outside the data directory is refused.
- Working directory resolution must stay inside the project; an external directory is refused before
  any approval request.
- Execution is argv-only through `Shell.Service`; no shell command string is parsed. Arguments with
  spaces, quotes, `;`, `$HOME`, Unicode and flags arrive byte-for-byte (tested).
- The script process starts from an empty environment plus OS essentials and explicit
  `PYTHONIOENCODING`/`PYTHONUTF8`; a host variable placed in the test environment did not appear in
  the script.
- Network access is denied structurally: a script that opens a TCP connection to a public address
  reports the failure and never connects (tested).
- A descendant process inherits the same restricted token: a child Python cannot write a path outside
  the execution's grants, and reports the denial (tested).
- Cancelling the job through `Job.Service` returns `cancelled` within milliseconds, the sandboxed
  process ends in about eight seconds, no shell remains registered, the job row stays `cancelled` and
  the staged script is removed (tested).
- Changing the staged file between approval and spawn refuses the run; neither the approved bytes nor
  the mutated bytes execute (tested). The approval still carries the original source.
- Sandbox absence fails closed (`launcher_timeout` / `isolation_unsupported`); there is no
  unsandboxed fallback. A launcher timeout observed under parallel load failed the test rather than
  degrading.
- Syntax validation compiles the file without executing a statement; a top-level side effect in an
  invalid script did not run.

## Verification executed

- `bun run --cwd packages/core typecheck` — pass.
- `bun run check` (repository root) — pass (lint, namespace check, turbo typecheck 34/34).
- `packages/core/test/script-store.test.ts` — 5 pass.
- `packages/core/test/tool-script-execute.test.ts` — 19 pass through the registered tool with real
  Python 3.14.3 on Windows, including discovery, schema rejection, real execution, argv boundaries,
  syntax validation, cleanup, retention, timeout, environment isolation, output limit, containment,
  cross-project refusal, permission revocation, concurrency, dry-run labelling, network denial,
  subprocess confinement, job cancellation and mutation between approval and spawn.

Actual execution evidence from the suite: `print('hello from python')` completed with exit 0 and
that line in `outputPreview`; an invalid `def broken(:` script failed the compile pass with no
side-effect file created; a ten-second sleep under a 700 ms timeout reported `timed_out`; a script
that printed a host secret's name found only `absent`.

Recorded limitations and approved deferrals:
- macOS execution: NOT TESTED (this host is Windows and `Runtime.plan` refuses Darwin plans).
- Missing-Python behaviour: NOT TESTED (the host has Python and the adapter has no removal hook).
- Credentials through OB-ENV: **deferred to Phase C** by the approved scope change; scripts receive no
  credentials and no host environment beyond OS essentials.
- Code Mode: **deferred to Phase C** by the approved scope change. The registry exposes either direct
  tools (`codemode: false`) or catalog tools, so `script_execute` is direct in this phase and the Code
  Mode guidance that mentions it is inert.
- The approval card renders the source through its existing command block; there is no bespoke
  expandable source viewer.

## Recommendation

Accept Phase B for review on Windows: the mandatory Phase B tests now cover network denial,
subprocess confinement, cancellation and mutation between approval and spawn, and the full suite and
`bun run check` pass. Phase C starts from [PHASE-B-SCOPE-CHANGE.md](./PHASE-B-SCOPE-CHANGE.md): it must
implement Code Mode dual exposure and the OB-ENV credential grant contract against that document's
closure criteria before adding languages.
