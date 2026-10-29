# Security regression report — FAIL

- Run: `26cba2c8-4284-47ba-829c-2c1812188e0b` started 2026-10-29T03:41:09.082Z, finished 2026-10-29T03:41:52.743Z
- Commit: `2e70336124b1fd29b9b432cd156400d7595d2fb6` on `main` (113 changed path(s))
- Host: win32 10.0.26300 x64, Bun 1.4.4
- Command: `bun run test:security`
- Scope: 5 of 5 approved suite(s)
- Duration: 43.7 s
- Totals: 410 cases, 343 pass, 1 fail, 66 skip
- Exit code: 1

## Suites

| Suite | Status | Cases | Pass | Fail | Skip | Skip budget | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- |
| isolation | pass | 10 | 10 | 0 | 0 | 0 | 2274 ms |
| mcp | fail | 86 | 84 | 1 | 1 | 1 | 10312 ms |
| permissions | pass | 137 | 137 | 0 | 0 | 0 | 4270 ms |
| sandbox | pass | 152 | 87 | 0 | 65 | 65 | 25657 ms |
| secrets-ipc | pass | 25 | 25 | 0 | 0 | 0 | 1121 ms |

## Failures

- `test/mcp.test.ts:1115` — reconnects and retries a tool call after the MCP session expires: MCP tool "echo" on server "resources" failed: Connection closed: Error POSTing to endpoint: {"jsonrpc":"2.0","error":{"code":-32000,"message":"Bad Request: Serv…

## Skipped cases

- `test/file-access-escape.test.ts:244` — treats a symlinked file outside the workspace as internal (D-WP17-1)
- `test/file-access-escape.test.ts:262` — treats a symlinked directory outside the workspace as internal (D-WP17-1)
- `test/mcp.test.ts:856` — terminates MCP descendants after the wrapper exits successfully
- `test/tool-shell.test.ts:298` — legacy: declarations reuse approvals while substitutions retain reject/once/always behavior
- `test/tool-shell.test.ts:298` — native: declarations reuse approvals while substitutions retain reject/once/always behavior
- `test/tool-shell.test.ts:370` — legacy: pipeline redirect preserves exact approval and denial despite broad saved approval
- `test/tool-shell.test.ts:370` — native: pipeline redirect preserves exact approval and denial despite broad saved approval
- `test/tool-shell.test.ts:407` — legacy: external-directory rejection stops execution before a workspace marker is written
- `test/tool-shell.test.ts:407` — native: external-directory rejection stops execution before a workspace marker is written
- `test/tool-shell.test.ts:447` — legacy: a numeric symlink operand still reaches outside without an external-directory prompt
- `test/tool-shell.test.ts:447` — native: a numeric symlink operand still reaches outside without an external-directory prompt
- `test/tool-shell.test.ts:480` — legacy: a continued directory operand asks for the wrong path and misses the destination deny
- `test/tool-shell.test.ts:480` — native: a continued directory operand asks for the wrong path and misses the destination deny
- `test/tool-shell.test.ts:533` — legacy: a nested deny prevents the substitution from running
- `test/tool-shell.test.ts:533` — native: a nested deny prevents the substitution from running
- `test/tool-shell.test.ts:564` — legacy: conditional substitutions respect always
- `test/tool-shell.test.ts:564` — legacy: conditional substitutions respect once
- `test/tool-shell.test.ts:564` — legacy: conditional substitutions respect reject
- `test/tool-shell.test.ts:564` — native: conditional substitutions respect always
- `test/tool-shell.test.ts:564` — native: conditional substitutions respect once
- `test/tool-shell.test.ts:564` — native: conditional substitutions respect reject
- `test/tool-shell.test.ts:644` — bash legacy equivalent: printf %s "$(probe() case value in value) printf hello;; esac; probe)"
- `test/tool-shell.test.ts:644` — bash legacy equivalent: probe() for value in a b; do printf %s "$value"; done; probe
- `test/tool-shell.test.ts:644` — bash native: printf %s "$(probe() case value in value) printf hello;; esac; probe)"
- `test/tool-shell.test.ts:644` — bash native: probe() for value in a b; do printf %s "$value"; done; probe
- `test/tool-shell.test.ts:644` — zsh legacy equivalent: for value ($(printf a)) do printf %s "$value"; done
- `test/tool-shell.test.ts:644` — zsh legacy equivalent: for value (a b) { printf %s "$value"; }
- `test/tool-shell.test.ts:644` — zsh legacy equivalent: for value (a b) printf %s "$value"
- `test/tool-shell.test.ts:644` — zsh native: for value ($(printf a)) do printf %s "$value"; done
- `test/tool-shell.test.ts:644` — zsh native: for value (a b) { printf %s "$value"; }
- `test/tool-shell.test.ts:644` — zsh native: for value (a b) printf %s "$value"
- `test/tool-shell.test.ts:712` — bash legacy: ANSI-C quoting reuses existing approvals
- `test/tool-shell.test.ts:712` — bash legacy: arithmetic statement reuses existing approvals
- `test/tool-shell.test.ts:712` — bash legacy: function and case reuses existing approvals
- `test/tool-shell.test.ts:712` — bash legacy: heredoc substitution reuses existing approvals
- `test/tool-shell.test.ts:712` — bash legacy: loop with a conditional reuses existing approvals
- `test/tool-shell.test.ts:712` — bash legacy: parameter fallback reuses existing approvals
- `test/tool-shell.test.ts:712` — bash legacy: quoted heredoc reuses existing approvals
- `test/tool-shell.test.ts:712` — bash native: ANSI-C quoting reuses existing approvals
- `test/tool-shell.test.ts:712` — bash native: arithmetic statement reuses existing approvals
- `test/tool-shell.test.ts:712` — bash native: function and case reuses existing approvals
- `test/tool-shell.test.ts:712` — bash native: heredoc substitution reuses existing approvals
- `test/tool-shell.test.ts:712` — bash native: loop with a conditional reuses existing approvals
- `test/tool-shell.test.ts:712` — bash native: parameter fallback reuses existing approvals
- `test/tool-shell.test.ts:712` — bash native: quoted heredoc reuses existing approvals
- `test/tool-shell.test.ts:712` — zsh legacy: ANSI-C quoting reuses existing approvals
- `test/tool-shell.test.ts:712` — zsh legacy: arithmetic statement reuses existing approvals
- `test/tool-shell.test.ts:712` — zsh legacy: function and case reuses existing approvals
- `test/tool-shell.test.ts:712` — zsh legacy: heredoc substitution reuses existing approvals
- `test/tool-shell.test.ts:712` — zsh legacy: loop with a conditional reuses existing approvals
- `test/tool-shell.test.ts:712` — zsh legacy: parameter fallback reuses existing approvals
- `test/tool-shell.test.ts:712` — zsh legacy: quoted heredoc reuses existing approvals
- `test/tool-shell.test.ts:712` — zsh native: ANSI-C quoting reuses existing approvals
- `test/tool-shell.test.ts:712` — zsh native: arithmetic statement reuses existing approvals
- `test/tool-shell.test.ts:712` — zsh native: function and case reuses existing approvals
- `test/tool-shell.test.ts:712` — zsh native: heredoc substitution reuses existing approvals
- `test/tool-shell.test.ts:712` — zsh native: loop with a conditional reuses existing approvals
- `test/tool-shell.test.ts:712` — zsh native: parameter fallback reuses existing approvals
- `test/tool-shell.test.ts:712` — zsh native: quoted heredoc reuses existing approvals
- `test/tool-shell.test.ts:740` — bash legacy: a loop body deny prevents execution
- `test/tool-shell.test.ts:740` — bash native: a loop body deny prevents execution
- `test/tool-shell.test.ts:740` — zsh legacy: a loop body deny prevents execution
- `test/tool-shell.test.ts:740` — zsh native: a loop body deny prevents execution
- `test/tool-shell.test.ts:1371` — preserves arithmetic and directory permissions with scanner flag on and off in sh
- `test/tool-shell.test.ts:1371` — preserves arithmetic and directory permissions with scanner flag on and off in zsh
- `test/tool-shell.test.ts:1732` — escalates a shell timeout when the ready process ignores SIGTERM

## Guard

No guarded credential variable was present.

## Missing suites

None.

## Unsupported scenarios

- Electron runtime security (`webPreferences`, preload object contents, navigation denial) needs a launched app.
- Live OAuth and credential-store exchanges; no synthetic authorization server exists in the repository.
- A session id is not checked against the caller's project (ISO-3, D-WP17-7), so multi-tenant isolation is unproven.
- Packaging, signed builds and any 4 GB hardware claim belong to other work packages.

## Suite limitations

**isolation**
- Session ids are not checked against the caller's project (ISO-3, D-WP17-7): the file pins current behaviour, not tenant isolation.
**mcp**
- Mocked MCP servers only; no live server or OAuth exchange is contacted.
- MCP `isError` text reaches the model verbatim (C-1) — pinned by the suite, not fixed.
**permissions**
- Approval replies are synthetic; no approval is exercised through the UI.
- `Permission.assert` with an empty resource list still allows (DEF-WP17-02-1, D-WP17-4).
**sandbox**
- A symlink inside the worktree may resolve outside it without external approval (D-WP17-1) — pinned as current behaviour.
- POSIX-only cases skip on Windows; the budgets below record how many and why.
**secrets-ipc**
- Redaction is pattern-based for known credential shapes; entropy detection is out of scope (D-WP17-3).
- Electron `webPreferences`, snapshot-frame guards and navigation denial need an Electron runtime and are not covered here.
- `ErrorSummary` keeps provider text and its consumers log it unredacted (S-1, D-WP17-6).
