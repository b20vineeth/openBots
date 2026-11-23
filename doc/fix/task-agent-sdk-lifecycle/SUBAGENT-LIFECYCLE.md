# Subagent lifecycle verification — WP-R04

Branch `fix/OB-task-sdk-lifecycle`, base `origin/main@35f28a08`. Host Windows 10.0.26300 x64, Bun 1.4.4.
Captured 2026-11-22.

## 1. Lifecycle as shipped

`tool/plugin/subagent.ts` creates or continues a child session; `Job` owns the background run;
`session/subagent-job.ts` registers exactly one completion observer per job generation;
`session/subagent-completion.ts` delivers one synthetic notice to the parent with
`metadata.source = "subagent"`. The observer outlives the launching plugin by design, so a child that finishes after
its plugin's location was evicted still notifies.

## 2. The defect (AG-02, AG-03, AG-04)

Reproduced on `origin/main@35f28a08` before any change:

```
packages/core: bun test test/subagent-lifetime.test.ts
→ 0 pass, 3 fail
  notifies an idle parent exactly once after its moved child completed (evict=false)
  … (evict=true)
  … cancelled (evict=true)
Expected length: 2
Received length: 8      (completed cases)
Received length: 4      (cancelled case)
```

The lifecycle assertions themselves passed — one synthetic notice, correct metadata, no pending background job, no
duplicate after a location rebuild. The count failure was the **cost** of the notice: the parent's run treated the
synthetic `<subagent …>` message as a new user request, so the two planning plugins each ran for it (requirement
analysis, with retries, and task decomposition).

## 3. Fix

`packages/core/src/plugin/internal-message.ts` is the single classifier for "the runtime wrote this line":

- `<system-reminder>`, `<task-plan…>`, `<requirement-gate`, `<subagent …`, and the delegated-prompt preamble are internal;
- user text is never wrapped, so it stays a request.

Both plugins now use it instead of their own prefix lists, and `RequirementPlugin` additionally skips **child sessions**
(`session.parentID !== undefined`): analysing a delegated task would open a requirement gate in a session the user never
sees. Planning already skipped child sessions and `agent.mode === "subagent"`.

## 4. After

```
packages/core: bun test test/subagent-lifetime.test.ts
→ 3 pass, 0 fail (4.3 s, 5.2 s, 5.6 s)
```

| Case | Requests before | Requests after | Composition after |
| --- | ---: | ---: | --- |
| completed child, evict=false | 8 | **2** | child prompt, parent on the notice |
| completed child, evict=true | 8 | **2** | same |
| cancelled child, evict=true | 4 | **2** | child prompt, parent on the cancellation notice |

Exactly one provider call per role remains, which is the minimum that can produce a child result and a parent answer.

## 5. Gaps

- Parent cancellation, child cancellation through the API, duplicate completion delivery and recovery after a restart
  were not exercised beyond these three cases; T09/T10/T11/T12/T21 are reported as not run in `REGRESSION-RESULTS.md`.
- Multi-subagent fan-out (T05/T06/T07) was not executed.
