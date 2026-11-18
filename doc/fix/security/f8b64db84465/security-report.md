# Security regression report — FAIL

- Run: `eb1454e2-f8a3-4521-9023-4dad42b524e6` started 2026-11-15T17:20:33.992Z, finished 2026-11-15T17:24:31.792Z
- Commit: `f8b64db84465fa9682951d49cc817736964003d8` on `feature/OB-local-verification` (5 changed path(s))
- Host: win32 10.0.26300 x64, Bun 1.4.4
- Command: `bun run test:security`
- Scope: 5 of 5 approved suite(s)
- Duration: 237.8 s
- Totals: 438 cases, 371 pass, 1 fail, 66 skip
- Exit code: 1

## Suites

| Suite | Status | Cases | Pass | Fail | Skip | Skip budget | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- |
| isolation | fail | 15 | 14 | 1 | 0 | 0 | 13790 ms |
| mcp | pass | 86 | 85 | 0 | 1 | 1 | 15893 ms |
| permissions | pass | 140 | 140 | 0 | 0 | 0 | 13268 ms |
| sandbox | pass | 172 | 107 | 0 | 65 | 65 | 192875 ms |
| secrets-ipc | pass | 25 | 25 | 0 | 0 | 0 | 1910 ms |

## Failures

- `test/permission-saved.test.ts:13` — edits saved permissions through PATCH: Missing key&#10;  at ["data"]

## Skipped cases

- `test/file-access-escape.test.ts:244` — requires external approval for a symlinked file outside the workspace
- `test/file-access-escape.test.ts:263` — requires external approval for a symlinked directory outside the workspace
- `test/mcp.test.ts:862` — terminates MCP descendants after the wrapper exits successfully
- `test/tool-shell.test.ts:311` — legacy: declarations reuse approvals while substitutions retain reject/once/always behavior
- `test/tool-shell.test.ts:311` — native: declarations reuse approvals while substitutions retain reject/once/always behavior
- `test/tool-shell.test.ts:383` — legacy: pipeline redirect preserves exact approval and denial despite broad saved approval
- `test/tool-shell.test.ts:383` — native: pipeline redirect preserves exact approval and denial despite broad saved approval
- `test/tool-shell.test.ts:420` — legacy: external-directory rejection stops execution before a workspace marker is written
- `test/tool-shell.test.ts:420` — native: external-directory rejection stops execution before a workspace marker is written
- `test/tool-shell.test.ts:460` — legacy: a numeric symlink operand still reaches outside without an external-directory prompt
- `test/tool-shell.test.ts:460` — native: a numeric symlink operand still reaches outside without an external-directory prompt
- `test/tool-shell.test.ts:493` — legacy: a continued directory operand asks for the wrong path and misses the destination deny
- `test/tool-shell.test.ts:493` — native: a continued directory operand asks for the wrong path and misses the destination deny
- `test/tool-shell.test.ts:546` — legacy: a nested deny prevents the substitution from running
- `test/tool-shell.test.ts:546` — native: a nested deny prevents the substitution from running
- `test/tool-shell.test.ts:577` — legacy: conditional substitutions respect always
- `test/tool-shell.test.ts:577` — legacy: conditional substitutions respect once
- `test/tool-shell.test.ts:577` — legacy: conditional substitutions respect reject
- `test/tool-shell.test.ts:577` — native: conditional substitutions respect always
- `test/tool-shell.test.ts:577` — native: conditional substitutions respect once
- `test/tool-shell.test.ts:577` — native: conditional substitutions respect reject
- `test/tool-shell.test.ts:657` — bash legacy equivalent: printf %s "$(probe() case value in value) printf hello;; esac; probe)"
- `test/tool-shell.test.ts:657` — bash legacy equivalent: probe() for value in a b; do printf %s "$value"; done; probe
- `test/tool-shell.test.ts:657` — bash native: printf %s "$(probe() case value in value) printf hello;; esac; probe)"
- `test/tool-shell.test.ts:657` — bash native: probe() for value in a b; do printf %s "$value"; done; probe
- `test/tool-shell.test.ts:657` — zsh legacy equivalent: for value ($(printf a)) do printf %s "$value"; done
- `test/tool-shell.test.ts:657` — zsh legacy equivalent: for value (a b) { printf %s "$value"; }
- `test/tool-shell.test.ts:657` — zsh legacy equivalent: for value (a b) printf %s "$value"
- `test/tool-shell.test.ts:657` — zsh native: for value ($(printf a)) do printf %s "$value"; done
- `test/tool-shell.test.ts:657` — zsh native: for value (a b) { printf %s "$value"; }
- `test/tool-shell.test.ts:657` — zsh native: for value (a b) printf %s "$value"
- `test/tool-shell.test.ts:725` — bash legacy: ANSI-C quoting reuses existing approvals
- `test/tool-shell.test.ts:725` — bash legacy: arithmetic statement reuses existing approvals
- `test/tool-shell.test.ts:725` — bash legacy: function and case reuses existing approvals
- `test/tool-shell.test.ts:725` — bash legacy: heredoc substitution reuses existing approvals
- `test/tool-shell.test.ts:725` — bash legacy: loop with a conditional reuses existing approvals
- `test/tool-shell.test.ts:725` — bash legacy: parameter fallback reuses existing approvals
- `test/tool-shell.test.ts:725` — bash legacy: quoted heredoc reuses existing approvals
- `test/tool-shell.test.ts:725` — bash native: ANSI-C quoting reuses existing approvals
- `test/tool-shell.test.ts:725` — bash native: arithmetic statement reuses existing approvals
- `test/tool-shell.test.ts:725` — bash native: function and case reuses existing approvals
- `test/tool-shell.test.ts:725` — bash native: heredoc substitution reuses existing approvals
- `test/tool-shell.test.ts:725` — bash native: loop with a conditional reuses existing approvals
- `test/tool-shell.test.ts:725` — bash native: parameter fallback reuses existing approvals
- `test/tool-shell.test.ts:725` — bash native: quoted heredoc reuses existing approvals
- `test/tool-shell.test.ts:725` — zsh legacy: ANSI-C quoting reuses existing approvals
- `test/tool-shell.test.ts:725` — zsh legacy: arithmetic statement reuses existing approvals
- `test/tool-shell.test.ts:725` — zsh legacy: function and case reuses existing approvals
- `test/tool-shell.test.ts:725` — zsh legacy: heredoc substitution reuses existing approvals
- `test/tool-shell.test.ts:725` — zsh legacy: loop with a conditional reuses existing approvals
- `test/tool-shell.test.ts:725` — zsh legacy: parameter fallback reuses existing approvals
- `test/tool-shell.test.ts:725` — zsh legacy: quoted heredoc reuses existing approvals
- `test/tool-shell.test.ts:725` — zsh native: ANSI-C quoting reuses existing approvals
- `test/tool-shell.test.ts:725` — zsh native: arithmetic statement reuses existing approvals
- `test/tool-shell.test.ts:725` — zsh native: function and case reuses existing approvals
- `test/tool-shell.test.ts:725` — zsh native: heredoc substitution reuses existing approvals
- `test/tool-shell.test.ts:725` — zsh native: loop with a conditional reuses existing approvals
- `test/tool-shell.test.ts:725` — zsh native: parameter fallback reuses existing approvals
- `test/tool-shell.test.ts:725` — zsh native: quoted heredoc reuses existing approvals
- `test/tool-shell.test.ts:753` — bash legacy: a loop body deny prevents execution
- `test/tool-shell.test.ts:753` — bash native: a loop body deny prevents execution
- `test/tool-shell.test.ts:753` — zsh legacy: a loop body deny prevents execution
- `test/tool-shell.test.ts:753` — zsh native: a loop body deny prevents execution
- `test/tool-shell.test.ts:1447` — preserves arithmetic and directory permissions with scanner flag on and off in sh
- `test/tool-shell.test.ts:1447` — preserves arithmetic and directory permissions with scanner flag on and off in zsh
- `test/tool-shell.test.ts:1840` — escalates a shell timeout when the ready process ignores SIGTERM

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
