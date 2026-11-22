# OB-ENV credential integration — WP-R03

Branch `fix/OB-script-approval-lifecycle`, base `origin/main@397d35da`. Host Windows 10.0.26300 x64.

## 1. Reused infrastructure

No new credential store was added. `script_execute` accepts **names only** and resolves values through the existing
`EnvironmentVariables.Service.resolve`:

| Stage | Behaviour |
| --- | --- |
| Request | tool input `credentials: string[]`, validated against OB-ENV key syntax, capped at 16 names |
| Approval | only the **names** are bound into approval metadata and the fingerprint |
| Resolution | after approval; a revoked grant refuses instead of running without it |
| Scope | cloud project identity (`prj_…`) when present, otherwise global scope only — another project's scoped entry is unreachable |
| Transport | a separate `credentialEnv` channel, not the inherited environment; inherited env stays off |
| Launcher | the channel becomes the launcher request's additive `credentials` object, validated for name syntax, reserved names, length and count; `SECRET_IN_ENVIRONMENT` still rejects secret-shaped **ordinary** environment names |
| Redaction | capture file rewritten with granted values redacted; if redaction fails the capture is deleted; preview and metadata redacted |
| Audit | resolution decisions are recorded by the existing OB-ENV service |

## 2. Verification

| Requirement | State | Evidence |
| --- | --- | --- |
| Credential access requires authorization | **PASS** | suite `refuses a credential the project did not grant` |
| Resolved only when needed | **PASS** | resolution occurs after approval in the tool body |
| Scoped to the correct project | **PASS** | project-identity branch described above; `refuses a credential the project did not grant` |
| Unauthorized credentials unavailable | **PASS** | same case |
| Not in generated script content | **PASS** | names only are in metadata; values injected through the channel |
| Not in command arguments | **PASS** | values are environment entries, not argv |
| Not in execution logs | **PASS** | redaction of capture, preview and metadata |
| Not in File Activity / Task Replay | **PASS** (by redaction of the persisted evidence; no separate replay assertion executed in WP-R03) |
| Temporary material cleaned | **PASS** — capture deleted on redaction failure; staged script removed by default |
| Access decisions audited | **PASS** (existing OB-ENV audit; not separately asserted in WP-R03) |

Executed case: `injects only approved OB-ENV values and redacts them everywhere` — a real sandboxed run that creates a
global-scope token, grants it by name, and then asserts the process sees `[redacted]` rather than the value, that
`OPENAI_API_KEY` is absent, that `USERPROFILE` is redirected into the execution's own `ob-sbx-` root, that the approval
metadata contains only the name and scope, and that the persisted capture no longer contains the secret.

| Run | Result |
| --- | --- |
| Branch as-is, the case's own 150 s budget | **timed out at 150 003 ms** — no assertion produced |
| Same case with the WP-R02 reconcile scoping applied temporarily to the working tree (removed afterwards) | **PASS in 31 488 ms**, every assertion above |
| Full registered-tool file, 26 cases, same scoping applied temporarily | **PASS 26/26, 0 fail**; this case **21 235 ms**, and `refuses a credential the project did not grant` **2 847 ms** |

`refuses a credential the project did not grant` passed in the earlier slice of the same file. Credential handling is
not modified by WP-R03; the timeout is the shared `ChangeSet.reconcile` cost (SC-10).

## 3. Gaps

- A dedicated assertion that Task Replay contains no secret was not executed; the claim rests on the redaction path plus
  the pre-existing secrets-ipc suite (25/25 in the WP-R02 regression run).
- The case only reaches its assertions inside its budget once WP-R02's reconcile scoping is merged; on this branch it
times out at 150 s.
- No credential-related source was modified by WP-R03.
