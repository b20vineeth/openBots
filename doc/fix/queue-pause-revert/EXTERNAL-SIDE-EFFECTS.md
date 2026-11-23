# External side effects — WP-R07

Branch `fix/OB-queue-pause-resume`, base `origin/main@14392ffa`. Captured 2026-11-23.

## 1. Classification required by §18

| Class | Examples | Recovery rule |
| --- | --- | --- |
| Potentially reversible | local file create / modify | restore from checkpoint when conflict-free |
| Reversible with checkpoint | local file delete | restore original content |
| External side effect | Jira issue, Azure DevOps work item, email, Teams message, database write, deployment, `git push` | **never** undid by file rollback; report as completed and irreversible |
| Depends on operation | generic external API request | classify per tool metadata; absent metadata → uncertain |

## 2. What exists today

Tool metadata records invocations and evidence, but there is no reversibility classification: `grep -rn "irreversible\|compensable\|reversible" packages/core/src packages/schema/src`
yields no classification model. `SessionRevert` touches files only, which is correct for the file class and silent about
everything else — the failure mode §18 warns about is a UI that says "reverted" while a Jira ticket still exists.

## 3. Required behaviour

- Record, per attempt, the external operations that completed, with an opaque reference (issue key, message id, request id).
- Present them as "completed, not reversible" after any rollback.
- Block automatic queue continuation when an uncertain external operation exists; require an explicit user decision.
- Never replay an uncertain external request automatically (duplicate emails, duplicate work items).
- Compensating actions (closing a ticket, deleting a message) only through an existing authorized tool with explicit approval.

## 4. Status

Not implemented. Classification needs to live in tool metadata so it travels with the invocation evidence; that is a
schema-level addition, not a UI label.
