# Security regression report — PASS

- Run: `7fd1aae8-9e38-4280-bb1d-5b9a6e135e2a` started 2026-11-01T22:17:28.384Z, finished 2026-11-01T22:18:50.039Z
- Commit: `a4c101bf9c45ca0444d761379dddef3ffe3607c7` on `main` (0 changed path(s))
- Host: win32 10.0.26300 x64, Bun 1.4.4
- Command: `bun run test:security`
- Scope: 5 of 5 approved suite(s)
- Duration: 81.7 s
- Totals: 418 cases, 352 pass, 0 fail, 66 skip
- Exit code: 0

## Suites

| Suite | Status | Cases | Pass | Fail | Skip | Skip budget | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- |
| isolation | pass | 15 | 15 | 0 | 0 | 0 | 8157 ms |
| mcp | pass | 86 | 85 | 0 | 1 | 1 | 14377 ms |
| permissions | pass | 139 | 139 | 0 | 0 | 0 | 9738 ms |
| sandbox | pass | 153 | 88 | 0 | 65 | 65 | 46729 ms |
| secrets-ipc | pass | 25 | 25 | 0 | 0 | 0 | 2607 ms |

## Failures

None.

## Skipped cases

- `test/file-access-escape.test.ts:244` — requires external approval for a symlinked file outside the workspace
- `test/file-access-escape.test.ts:263` — requires external approval for a symlinked directory outside the workspace
- `test/mcp.test.ts:856` — terminates MCP descendants after the wrapper exits successfully
- `test/tool-shell.test.ts:300` — legacy: declarations reuse approvals while substitutions retain reject/once/always behavior
- `test/tool-shell.test.ts:300` — native: declarations reuse approvals while substitutions retain reject/once/always behavior
- `test/tool-shell.test.ts:372` — legacy: pipeline redirect preserves exact approval and denial despite broad saved approval
- `test/tool-shell.test.ts:372` — native: pipeline redirect preserves exact approval and denial despite broad saved approval
- `test/tool-shell.test.ts:409` — legacy: external-directory rejection stops execution before a workspace marker is written
- `test/tool-shell.test.ts:409` — native: external-directory rejection stops execution before a workspace marker is written
- `test/tool-shell.test.ts:449` — legacy: a numeric symlink operand still reaches outside without an external-directory prompt
- `test/tool-shell.test.ts:449` — native: a numeric symlink operand still reaches outside without an external-directory prompt
- `test/tool-shell.test.ts:482` — legacy: a continued directory operand asks for the wrong path and misses the destination deny
- `test/tool-shell.test.ts:482` — native: a continued directory operand asks for the wrong path and misses the destination deny
- `test/tool-shell.test.ts:535` — legacy: a nested deny prevents the substitution from running
- `test/tool-shell.test.ts:535` — native: a nested deny prevents the substitution from running
- `test/tool-shell.test.ts:566` — legacy: conditional substitutions respect always
- `test/tool-shell.test.ts:566` — legacy: conditional substitutions respect once
- `test/tool-shell.test.ts:566` — legacy: conditional substitutions respect reject
- `test/tool-shell.test.ts:566` — native: conditional substitutions respect always
- `test/tool-shell.test.ts:566` — native: conditional substitutions respect once
- `test/tool-shell.test.ts:566` — native: conditional substitutions respect reject
- `test/tool-shell.test.ts:646` — bash legacy equivalent: printf %s "$(probe() case value in value) printf hello;; esac; probe)"
- `test/tool-shell.test.ts:646` — bash legacy equivalent: probe() for value in a b; do printf %s "$value"; done; probe
- `test/tool-shell.test.ts:646` — bash native: printf %s "$(probe() case value in value) printf hello;; esac; probe)"
- `test/tool-shell.test.ts:646` — bash native: probe() for value in a b; do printf %s "$value"; done; probe
- `test/tool-shell.test.ts:646` — zsh legacy equivalent: for value ($(printf a)) do printf %s "$value"; done
- `test/tool-shell.test.ts:646` — zsh legacy equivalent: for value (a b) { printf %s "$value"; }
- `test/tool-shell.test.ts:646` — zsh legacy equivalent: for value (a b) printf %s "$value"
- `test/tool-shell.test.ts:646` — zsh native: for value ($(printf a)) do printf %s "$value"; done
- `test/tool-shell.test.ts:646` — zsh native: for value (a b) { printf %s "$value"; }
- `test/tool-shell.test.ts:646` — zsh native: for value (a b) printf %s "$value"
- `test/tool-shell.test.ts:714` — bash legacy: ANSI-C quoting reuses existing approvals
- `test/tool-shell.test.ts:714` — bash legacy: arithmetic statement reuses existing approvals
- `test/tool-shell.test.ts:714` — bash legacy: function and case reuses existing approvals
- `test/tool-shell.test.ts:714` — bash legacy: heredoc substitution reuses existing approvals
- `test/tool-shell.test.ts:714` — bash legacy: loop with a conditional reuses existing approvals
- `test/tool-shell.test.ts:714` — bash legacy: parameter fallback reuses existing approvals
- `test/tool-shell.test.ts:714` — bash legacy: quoted heredoc reuses existing approvals
- `test/tool-shell.test.ts:714` — bash native: ANSI-C quoting reuses existing approvals
- `test/tool-shell.test.ts:714` — bash native: arithmetic statement reuses existing approvals
- `test/tool-shell.test.ts:714` — bash native: function and case reuses existing approvals
- `test/tool-shell.test.ts:714` — bash native: heredoc substitution reuses existing approvals
- `test/tool-shell.test.ts:714` — bash native: loop with a conditional reuses existing approvals
- `test/tool-shell.test.ts:714` — bash native: parameter fallback reuses existing approvals
- `test/tool-shell.test.ts:714` — bash native: quoted heredoc reuses existing approvals
- `test/tool-shell.test.ts:714` — zsh legacy: ANSI-C quoting reuses existing approvals
- `test/tool-shell.test.ts:714` — zsh legacy: arithmetic statement reuses existing approvals
- `test/tool-shell.test.ts:714` — zsh legacy: function and case reuses existing approvals
- `test/tool-shell.test.ts:714` — zsh legacy: heredoc substitution reuses existing approvals
- `test/tool-shell.test.ts:714` — zsh legacy: loop with a conditional reuses existing approvals
- `test/tool-shell.test.ts:714` — zsh legacy: parameter fallback reuses existing approvals
- `test/tool-shell.test.ts:714` — zsh legacy: quoted heredoc reuses existing approvals
- `test/tool-shell.test.ts:714` — zsh native: ANSI-C quoting reuses existing approvals
- `test/tool-shell.test.ts:714` — zsh native: arithmetic statement reuses existing approvals
- `test/tool-shell.test.ts:714` — zsh native: function and case reuses existing approvals
- `test/tool-shell.test.ts:714` — zsh native: heredoc substitution reuses existing approvals
- `test/tool-shell.test.ts:714` — zsh native: loop with a conditional reuses existing approvals
- `test/tool-shell.test.ts:714` — zsh native: parameter fallback reuses existing approvals
- `test/tool-shell.test.ts:714` — zsh native: quoted heredoc reuses existing approvals
- `test/tool-shell.test.ts:742` — bash legacy: a loop body deny prevents execution
- `test/tool-shell.test.ts:742` — bash native: a loop body deny prevents execution
- `test/tool-shell.test.ts:742` — zsh legacy: a loop body deny prevents execution
- `test/tool-shell.test.ts:742` — zsh native: a loop body deny prevents execution
- `test/tool-shell.test.ts:1374` — preserves arithmetic and directory permissions with scanner flag on and off in sh
- `test/tool-shell.test.ts:1374` — preserves arithmetic and directory permissions with scanner flag on and off in zsh
- `test/tool-shell.test.ts:1767` — escalates a shell timeout when the ready process ignores SIGTERM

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
