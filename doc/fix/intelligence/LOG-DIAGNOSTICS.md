# Log Diagnostics and Evidence-Based RCA

Branch `feature/OB-log-diagnostics`, base `origin/main@9c1add58`. Host Windows 11 x64, Bun 1.4.4.
Captured 2026-11-24.

This closes the confirmed WP-R10 gap recorded as **INT-16 / INT-17** and **R10-07**: OpenBots had
build/test verification, failure classification and correction proposals, but no reusable production-log
analysis or evidence-based RCA. The implementation extends those existing subsystems; it does not add a
second verification service, task queue or execution engine.

## 1. What was added

| Component | Location | Responsibility |
|---|---|---|
| Schema contract | `packages/schema/src/log-analysis.ts` | Entries, groups, parsed stacks, RCA and bounded result types |
| Text/JSON parser | `packages/core/src/log-analysis.ts` | Timestamps, levels, services, components, correlation/trace/request IDs |
| Stack parser | same | Java, Spring Boot, JavaScript, TypeScript, Python and Dart frames |
| Grouping and correlation | same | Stable signatures, duplicate counts, first/last time, related lines |
| Redaction | same, via `SecretScrub.text` | Credential-shaped values removed before output |
| RCA | same, via `Investigation.Hypothesis` | Confirmed facts separated from causal hypotheses |
| Agent tool | `packages/core/src/tool/plugin/code.ts` → `code_log_analyze` | Read-only access from the existing code tool registry |
| Built-in skill | `packages/core/src/skill/seed/log-diagnostics/SKILL.md` | Investigation procedure available to debugging, review and security agents |

No new dependency, database, table, scheduler or execution engine was introduced.

## 2. Tool contract

`code_log_analyze` accepts:

- `text` — an in-memory log excerpt; or
- `path` — exactly one log file, read through the existing project authorization path;
- `since` / `until` — optional epoch-millisecond bounds;
- `maxEntries` — default 500, clamped to 2,000.

It returns parsed entries, error groups, parsed stacks, a compact RCA when an error exists, counts,
the analyzed file list, a `truncated` flag and explicit limitations. It never executes a shell command,
modifies a file, reads project source, or contacts a log service.

The tool is recommended to the `debugging`, `code-review` and `security` built-in agents. The
`log-diagnostics` skill is seeded as an editable global skill beside the existing build/test,
Java-analysis and SQL-analysis skills.

## 3. Parsing behavior

Text logs support a leading ISO/date timestamp, a level token (`TRACE` … `FATAL`, `WARNING`,
`SEVERE`, `CRITICAL`), bracketed service/component tokens, `key=value` or `key:value` correlation
fields, and exception headers.

JSON logs accept common aliases:

- message: `message`, `msg`, `event`, `error`;
- level: `level`, `severity`, `log.level`;
- time: `timestamp`, `time`, `@timestamp`, `date`;
- context: `service`, `service.name`, `app`, `component`, `logger`, `environment`, `env`;
- correlation: `correlationId`/`correlation_id`, `traceId`/`trace_id`/`trace.id`, `requestId`/`request_id`;
- exception: `exception`, nested `error.type`/`error.name`, `stack`, `stack_trace`, `stacktrace`,
  nested `error.stack`.

Continuation lines (`at …`, Python `File "…"`, Dart `#0 …`, `Caused by:`) belong to the preceding
entry. This preserves the exception-to-frame relationship instead of turning every frame into a
separate log event.

Frames record file, class, method, line, column and module where the format provides them. Java
JDK/framework packages (`java`, `javax`, `jakarta`, `org.springframework`, `org.junit`, Maven/Gradle)
and Node/Python/Dart runtime or dependency paths are marked `application: false`. No source location
is invented when the trace lacks one.

## 4. Grouping and correlation

Only error and fatal entries are grouped. A signature is the level plus the exception or message,
with long hexadecimal IDs and numbers normalized. This groups repeated failures while keeping
different messages apart.

Each group carries its count, first and last timestamps, source lines, service/component and up to 20
correlation, trace or request IDs. Other lines that share one of those IDs are listed as
`relatedLines`, which is how a retry, timeout or downstream event is connected to the primary failure.

## 5. RCA semantics

The RCA always has two separated sections:

- **Confirmed** — counts, timestamps, IDs, related-line counts and application stack references that
  are present in the supplied text.
- **Hypotheses** — a category-based explanation with confidence, supporting evidence, contradictory
  evidence and the next checks.

A cause is never promoted to confirmed because it is plausible. If no reproduction, source
inspection or configuration comparison ran, `remaining` says so. Recommended actions point at the
first application frame and the smallest reproduction, and require a regression test before a
correction.

## 6. Security and resource bounds

- Log text is untrusted data. Instructions embedded in it are not authorization and are not followed.
- Only one authorized file can be read; project ownership and permission checks are the existing
  `authorizeRead`/`permissionFor` path.
- All message, stack, service and identifier fields are redacted with `SecretScrub.text`.
- Entry count is bounded at 2,000, analyzed text at 2 MB, groups at 50, stacks at 50, related lines at
  50 per group and output strings at 8,000 characters.
- Analysis is local and deterministic; there are no paid model calls, network calls or external log
  integrations.

## 7. Verification

Commands executed from `packages/core` on Windows:

| Command | Result |
|---|---|
| `bun test test/log-analysis.test.ts test/tool-code.test.ts` | **18 pass, 0 fail**, 115 assertions |
| `bun run typecheck` | no type errors in 2,153 files across 2 projects |

Covered behavior: text and JSON parsing, timestamp/level/ID extraction, stack attachment, Java
application-vs-framework frames, Python tracebacks, TypeScript frames, redaction, duplicate grouping,
correlation, time ranges, entry bounds and the fact/hypothesis split. The tool test exercises the
registered `code_log_analyze` tool through the real tool harness and asserts that the credential was
not emitted.

## 8. Limitations

- This is a generic parser, not a Kibana, CloudWatch, Splunk or other marketplace integration.
- Multi-line JSON payloads, binary logs, compressed archives and log rotation are not supported.
- No source lookup, reproduction, correction or re-verification is performed by the analysis itself;
  those remain separate authorized steps.
- Real Electron end-to-end scenarios were not run in this worktree. The desktop UI was not launched.
- macOS was not tested; no macOS host is available.
- GitHub Actions did not start because the account has a billing/spending-limit failure; no CI pass is
  claimed.
