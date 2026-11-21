# Gate A — `script_execute`: existing infrastructure, gaps and architecture

Status: **Gate A complete, implementation not started.** This document is read-only audit output plus a
proposed design; it adds no production code. Base: `origin/main` at `904f6f5d`, branch
`feature/OB-script-execute`.

Scope: a shared, reusable script execution framework with Python first, built on the existing sandbox.

## 1. Existing infrastructure

| Area | Where | What exists |
| --- | --- | --- |
| Tool registry | `packages/core/src/tool/plugin/*` (36 tools) | Plugin shape `{ id: "tool.<name>", effect }`, registered with `ctx.tool.transform(editor => editor.add({ name, input, output, execute, options: { codemode: false } }))`; inputs are Effect `Schema.Struct` with `.annotate({ description })` |
| **No existing `script_execute`** | — | The only execution tool is `tool.shell` |
| Authorization | `shell/authorize.ts#prepare` | One preparation path shared by the shell tool **and** build verification: resolve cwd → scan command → authorize external directories → `Permission.assert` → re-validate cwd after approval. Documented so neither caller can drift into a weaker path |
| Shell execution | `shell.ts` | `create/list/get/wait/result/timeout/output/remove`; captures combined stdout/stderr to `sh_<12hex>.out`; hourly retention cleanup |
| Sandbox / confinement | `shell/sandbox.ts`, `filesystem/windows-driver.ts` (AppContainer), `filesystem/macos-vm.ts`, `sandbox-manifest.ts` | Verified confinement, `SandboxLaunch.RefusedError` when unavailable, `confinementVerified` in the launcher response |
| Runtime discovery | `process/runtime.ts` → `runtime/{shared,windows,darwin}.ts` | `plan()` returns either grants `{grants, pathDirectories, environment, runtimes}` or a named `refuse`; `canonical()` rejects reparse points on every path segment |
| Python | `runtime/windows.ts` | `pythonCandidates()` (per-user and machine installs plus PATH, version parsed from the directory name), `pythonVenv(project)` → `Scripts/python.exe`; requirements set `PIP_CACHE_DIR`, `PYTHONPYCACHEPREFIX`, `PYTHONNOUSERSITE=1` |
| Permissions | `permission.ts` and `permission/{saved,approval,critical,fingerprint,audit,risk}.ts` | `Request { sessionID, action, resources, save, metadata, source }`; replies `once/always/reject`; `ApprovalMode ask/allow/custom`; `Risk low…critical`; critical categories; audit trail |
| File access | `file-access.ts` | `resolve` (lexical plus canonical realpath), `authorizeExternal`, `authorizeMutation`, `authorizeRead`; `Target { absolute, canonical, resource, externalDirectory?, writeApproval? }` |
| Change set | `change-set.ts` | Session reservations and limits (`maxFiles`, `maxAddedLines`, `maxDeletedLines`, `maxIdenticalFailures`), `checkCommand` (refuses an identical repeated failure), `recordCommand`, `reconcile` against the Git working tree |
| Environment / credentials | `environment/*` | `Environment.Service`, `files`, `environment_variable` / `environment_default` / `environment_access_grant`, `CredentialEnvelope` |
| Jobs / cancellation | `job.ts` | `start/block/background/cancel/wait`, notifications, `recovery` records for restart |
| Tasks | `session/task-scheduler.ts`, `task-store.ts`, `task-context.ts`, `plan-summary.ts` | `finish({ state, changedFiles })`, per-task reports, denied files hidden from context |
| Replay | `session/replay.ts#classify` | Checkpoint status, workspace fingerprint, `external` actions and evidence decide `restart_eligible` / `requires_approval` / `workspace_mismatch` / `external_state_unverified` / `blocked` |
| Output management | `tool-output.ts` | 2,000 lines / 50 KiB truncation, spill files, 7-day retention |
| File Activity | `session-ui/src/timeline/file-activity-model.ts` | `projectFileActivity(tools, turnDiff)` reads tool inputs (`path`, `files`), so a new tool is invisible until it reports its files |
| Context compaction | `session/compaction.ts` | Audited separately; summaries are untrusted data |
| Build verification | `tool/plugin/build.ts` (`build_verify`) | Precedent for a shared tool that reuses `ShellAuthorize.prepare` and session hooks |

## 2. Confirmed capability gaps

1. **No script tool.** Scripting happens through `shell` with a `python -c "…"` command string: no source
   artifact, no hash, no syntax validation, no argument array, no declared outputs.
2. **Approval is bound to text, not to an artifact.** `Permission.assert` receives `{ command, workdir }`,
   so two different scripts sharing a command string are indistinguishable and there is no approved-content
   digest to compare before spawning.
3. **No structured argv.** `Shell.CreateInput` takes a `command` string, so the stated preference for
   structured executable paths and argument arrays is unmet for every caller.
4. **No validation stage.** Nothing runs a syntax check before execution; the shell parser scans commands,
   not a language.
5. **No managed script artifacts or execution record.** No script ID, source hash, language, approval state,
   exit code or artifact list — only a capture file and a job row.
6. **No result contract.** Nothing declares expected output files, so nothing validates that the run
   produced what the task required.
7. **Read-only is not expressible.** Roots come from the command parser, and a dry-run flag would not
   enforce anything.
8. **Scheduler and reuse are unconnected.** Tasks exist, but nothing ties a scheduled run to a retained
   artifact and its approval scope.
9. **macOS cannot execute scripts.** `runtime.ts` refuses every plan on Darwin because no approved
   confinement driver exists. That refusal is correct and must not be bypassed.
10. **File Activity and task evidence are name-based**, so writes made by a Python script do not appear as
    changes until the tool reports them.

## 3. Proposed tool schema

```ts
export const name = "script_execute"

Input = Schema.Struct({
  language: Schema.Literal("python"),                     // further adapters only after acceptance
  source: Schema.String,                                  // hashed, never interpolated into a shell
  args: Schema.optionalKey(Schema.Array(Schema.String)),   // argv, passed without a shell
  workdir: Schema.optionalKey(Schema.String),
  timeout: Schema.optionalKey(NonNegativeInt),             // default 120 s, capped
  access: Schema.optionalKey(Schema.Literals(["read-only", "read-write"])),  // default read-only
  writes: Schema.optionalKey(Schema.Array(Schema.String)),
  outputs: Schema.optionalKey(Schema.Array(Schema.Struct({
    path: Schema.String,
    kind: Schema.Literals(["file", "json", "csv"]),
  }))),
  requires: Schema.optionalKey(Schema.Struct({
    runtime: Schema.optionalKey(Schema.Literals(["auto", "venv"])),
    packages: Schema.optionalKey(Schema.Array(Schema.String)),   // checked, never installed
  })),
  purpose: Schema.String,                                  // shown in approval and activity card
  retain: Schema.optionalKey(Schema.Literals(["none", "on-failure", "always"])),
})

Output = Schema.Struct({
  scriptID, status, exit, durationMs, timedOut, cancelled,
  stdout, stderr, truncated, captureFile,
  artifacts: Schema.Array(Schema.Struct({ path, bytes, kind })),
  changedFiles: Schema.Array(Schema.String),
  validation: Schema.Array(Schema.Struct({ name, status, detail })),
})
```

`status` uses `generating | validating | awaiting_approval | running | completed | failed | cancelled |
timed_out | blocked` and maps onto existing task states. A zero exit never marks a task completed by itself.

## 4. Architecture

```text
Agent (any provider)
  └─ tool: script_execute                      [new] tool/plugin/script.ts
       ├─ Script.Runtime.resolve(language, requires)   [new] script/runtime.ts
       │     └─ process/runtime.ts plan()  →  grants | refuse        (python and venv today)
       ├─ Script.Validate(source)                     [new] script/validate.ts
       │     └─ python -m py_compile inside the sandbox              (advisory, not a boundary)
       ├─ Script.Artifact.write(source, meta)         [new] script/artifact.ts
       │     └─ <project data>/scripts/<sha16>/main.py plus meta.json
       ├─ ShellAuthorize.prepare  (reused contract)
       │     └─ FileAccess.resolve → Permission.assert(
       │            action: "script",
       │            metadata: { sha, argv, cwd, roots, network: "none", runtime, timeout })
       ├─ Shell.Service.create({ argv })  [extended]        → sandboxed process
       │     └─ Job.Service (cancel, background, restart recovery kind "script")
       ├─ capture → ShellResult + ToolOutput truncation → artifacts
       └─ TaskScheduler.finish({ state, changedFiles }) · ChangeSet.record · FileActivity files[]
```

Everything below `Shell.Service` is the existing sandbox path; there is no second executor.

## 5. Execution lifecycle

| Step | Existing service |
| --- | --- |
| 1–3 analyze, decide, generate | agent, with guidance in the tool description and a script-worthy reminder hook |
| 4 runtime availability | `Script.Runtime.resolve` → `Runtime.locate/plan`; refuse with an actionable message, never install |
| 5 syntax validation | `python -m py_compile` in the sandbox (`Script.Validate`) |
| 6 required permissions | `access` and `writes` → `FileAccess.resolve` per path, `authorizeMutation` for writes |
| 7 approval | `ShellAuthorize.prepare` extended to `action: "script"`, metadata carries the digest |
| 8 managed artifact | `Script.Artifact.write` before approval, so the approved bytes exist |
| 9 execute | `Shell.Service.create` with `argv` |
| 10 capture | `ShellResult` + `ToolOutput` truncation + artifact list |
| 11 validate results | `outputs` existence and parse checks in `validation[]` |
| 12 task and file activity | `TaskScheduler.finish`, `ChangeSet.reconcile`, `files[]` for `projectFileActivity` |
| 13 cleanup | `Effect.ensuring`: temp tree, artifact retention, job settlement |

## 6. Security and approval design

- **Approved properties:** `{ language, sourceSha256, argv[], workdir, roots[], network: "none",
  runtimeExecutable, runtimeDigest, timeout }`, stored in `Permission.Request.metadata` and written to the
  audit trail.
- **Re-hash immediately before spawn** and compare with the approved digest; a mismatch refuses without
  prompting. The artifact is on disk, so this window is real rather than theoretical.
- **Immutable artifact:** content-addressed directory, written once, read-only; the runner executes the
  artifact path, never a model-supplied path.
- **No shell:** an argv array reaches the spawner, so no quoting or interpolation of model text.
- **Filesystem:** the project root is read-write only for `access: "read-write"`; each `writes` entry is
  resolved and authorized; a read-only run grants no write root, and the operating system enforces it.
- **Network:** denied by the container; no proxy and no fallback; any `Runtime.plan` refusal fails the tool.
- **Credentials:** only through `Environment` access grants; source and capture are redacted before being
  stored or summarized; no plaintext credential in an artifact, metadata row or summary.
- **Approval modes:** reuses Ask Before / Allow / Custom, so a project can allow `script` only with
  `access: "read-only"`.
- **Untrusted content:** script output cannot change approval rules and never becomes a system part.

## 7. Services to reuse

`ShellAuthorize.prepare`, `Shell.Service`, `Job.Service`, `Permission` (saved, approval, audit, risk,
fingerprint), `FileAccess`, `ChangeSet`, `ToolOutput`, `Runtime.plan/locate/select`, `Environment`,
`TaskScheduler` / `TaskStore` / `plan-summary`, `session/replay`, `Bus`, `FileRetention`, `Config`,
`SandboxLaunch`.

## 8. Expected files to change

**Core:** `tool/plugin/script.ts` (new), `script/{runtime,validate,artifact}.ts` (new), `shell.ts`
(`argv` on `CreateInput`), `shell/authorize.ts` (parameterized action and metadata), `process/runtime/
{shared,windows,darwin}.ts` (venv grant, argv selection), `job.ts` (`recovery.kind: "script"`),
`instance.ts` and `plugin/internal.ts` (registration), `config/plugin/script.ts` (new config document).

**Schema:** `script.ts` (artifact and execution metadata), `config.ts` (retention, default timeout,
allowed languages).

**Session UI / App:** `session-ui/src/timeline/file-activity-model.ts` (recognize
`script_execute.files`), script activity card, `runtime/i18n/en.ts`.

**Tests:** `packages/core/test/script-*.test.ts`.

## 9. Desktop integration

Reuse the existing tool card; no new dashboard. Compact row: `▶ python · analyze logs · 4.2 s · exit 0`,
with two disclosures — **Source** (highlighted, copyable) and **Output** (stdout/stderr, linked to the full
capture file). A **Stop** control appears while running and calls `Job.cancel`. Generated files appear in
the existing File Activity section through `files[]`. A failure shows the real error plus a **Retry with
fix** action that pre-fills corrected source for a new approval.

## 10. Implementation plan

- **Gate B (core execution):** argv spawn path, Python `script_execute`, artifact plus hash, syntax
  validation, sandboxed run, capture and truncation, task and file accounting. Tests: basic run, args,
  unicode and spaces, large output, JSON and CSV, multiple writes, syntax error, runtime error, missing
  dependency, timeout, cancellation.
- **Gate C (security and lifecycle):** digest-bound approval metadata, re-hash before spawn, read-only
  versus authorized writes, network denial, cleanup on every exit path, restart recovery. Tests: modified
  source after approval, unauthorized write, network attempt, cross-project read, credential redaction,
  cancellation cleanup, concurrent runs.
- **Gate D (agent and desktop):** selection guidance, task statuses, activity card, File Activity,
  bounded error investigation via `ChangeSet.maxIdenticalFailures`, compaction integration.
- **Gate E (verification):** production invocation through the registered tool on Windows against real
  Python with sandbox evidence; macOS recorded as **blocked** until a confinement driver exists.

## 11. Acceptance criteria

1. A Python script runs only through `script_execute`, returning stdout, stderr, exit code, duration and
   artifacts.
2. No second execution engine: the process is created by `Shell.Service` and confined by the existing
   driver (`confinementVerified: true`).
3. Changing one byte of an approved script refuses without prompting.
4. `access: "read-only"` cannot create or modify any file, enforced by the operating system.
5. Network access inside a script fails.
6. A 2 MB stdout is truncated in model context and fully readable from the artifact.
7. A non-zero exit never marks the task completed.
8. Cancellation and timeout leave no process, no temp tree and no stuck job row.
9. No credential appears in source, artifacts, output or summaries.
10. `bun run check` and the affected suites pass, with existing `shell` and `build_verify` behaviour
    unchanged.

## 12. Dependencies on unresolved runtime defects

- **PR #120 (open, unmerged)** fixes the sandbox scratch path length. Python redirects `PIP_CACHE_DIR` and
  `PYTHONPYCACHEPREFIX` into that same scratch tree, so the same stall would hit pip caches. Gate E Windows
  acceptance should run on top of #120 or carry it.
- **Drive lifecycle** (on `main` via #119) is required for scripts that use a substituted working directory.
- **macOS** refuses every runtime plan, so script execution there is blocked until an approved confinement
  driver exists. It must not be reported as unverified-but-working.
- **Context compaction** is not implemented; this work only uses `ToolOutput` truncation and does not
  pre-empt its budget API.
