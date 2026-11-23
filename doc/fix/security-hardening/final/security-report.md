# Security regression report — PASS

- Run: `7bf91588-e8b1-407d-acf5-cb22fc5ba5e7` started 2026-11-23T07:44:58.758Z, finished 2026-11-23T07:48:26.628Z
- Commit: `03ace4c618ff46e087f5275899b304862f2b360a` on `fix/OB-security-hardening` (7 changed path(s))
- Tracked diff: sha256:389aa601e1c718ff11a59f41fb62961ea05443f744058f76e643ce0c31df0c25
- Host: win32 10.0.26300 x64, Bun 1.4.4, Node 26.3.0
- Command: `bun run test:security` (suite definition v3)
- Selection: credentials, isolation, mcp, permissions, sandbox, secrets-ipc; skip budget 66 case(s)
- Scope: 6 of 6 approved suite(s)
- Duration: 207.9 s
- Totals: 529 cases, 463 pass, 0 fail, 66 skip
- Exit code: 0

## Suites

| Suite | Status | Cases | Pass | Fail | Skip | Skip budget | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- |
| credentials | pass | 33 | 33 | 0 | 0 | 0 | 8164 ms |
| isolation | pass | 30 | 30 | 0 | 0 | 0 | 26663 ms |
| mcp | pass | 86 | 85 | 0 | 1 | 1 | 10178 ms |
| permissions | pass | 147 | 147 | 0 | 0 | 0 | 6616 ms |
| sandbox | pass | 208 | 143 | 0 | 65 | 65 | 154839 ms |
| secrets-ipc | pass | 25 | 25 | 0 | 0 | 0 | 1365 ms |

## Failures

None.

## Skipped cases

- `test/file-access-escape.test.ts:244` — requires external approval for a symlinked file outside the workspace
- `test/file-access-escape.test.ts:263` — requires external approval for a symlinked directory outside the workspace
- `test/mcp.test.ts:862` — terminates MCP descendants after the wrapper exits successfully
- `test/tool-shell.test.ts:312` — legacy: declarations reuse approvals while substitutions retain reject/once/always behavior
- `test/tool-shell.test.ts:312` — native: declarations reuse approvals while substitutions retain reject/once/always behavior
- `test/tool-shell.test.ts:384` — legacy: pipeline redirect preserves exact approval and denial despite broad saved approval
- `test/tool-shell.test.ts:384` — native: pipeline redirect preserves exact approval and denial despite broad saved approval
- `test/tool-shell.test.ts:421` — legacy: external-directory rejection stops execution before a workspace marker is written
- `test/tool-shell.test.ts:421` — native: external-directory rejection stops execution before a workspace marker is written
- `test/tool-shell.test.ts:461` — legacy: a numeric symlink operand still reaches outside without an external-directory prompt
- `test/tool-shell.test.ts:461` — native: a numeric symlink operand still reaches outside without an external-directory prompt
- `test/tool-shell.test.ts:494` — legacy: a continued directory operand asks for the wrong path and misses the destination deny
- `test/tool-shell.test.ts:494` — native: a continued directory operand asks for the wrong path and misses the destination deny
- `test/tool-shell.test.ts:547` — legacy: a nested deny prevents the substitution from running
- `test/tool-shell.test.ts:547` — native: a nested deny prevents the substitution from running
- `test/tool-shell.test.ts:578` — legacy: conditional substitutions respect always
- `test/tool-shell.test.ts:578` — legacy: conditional substitutions respect once
- `test/tool-shell.test.ts:578` — legacy: conditional substitutions respect reject
- `test/tool-shell.test.ts:578` — native: conditional substitutions respect always
- `test/tool-shell.test.ts:578` — native: conditional substitutions respect once
- `test/tool-shell.test.ts:578` — native: conditional substitutions respect reject
- `test/tool-shell.test.ts:658` — bash legacy equivalent: printf %s "$(probe() case value in value) printf hello;; esac; probe)"
- `test/tool-shell.test.ts:658` — bash legacy equivalent: probe() for value in a b; do printf %s "$value"; done; probe
- `test/tool-shell.test.ts:658` — bash native: printf %s "$(probe() case value in value) printf hello;; esac; probe)"
- `test/tool-shell.test.ts:658` — bash native: probe() for value in a b; do printf %s "$value"; done; probe
- `test/tool-shell.test.ts:658` — zsh legacy equivalent: for value ($(printf a)) do printf %s "$value"; done
- `test/tool-shell.test.ts:658` — zsh legacy equivalent: for value (a b) { printf %s "$value"; }
- `test/tool-shell.test.ts:658` — zsh legacy equivalent: for value (a b) printf %s "$value"
- `test/tool-shell.test.ts:658` — zsh native: for value ($(printf a)) do printf %s "$value"; done
- `test/tool-shell.test.ts:658` — zsh native: for value (a b) { printf %s "$value"; }
- `test/tool-shell.test.ts:658` — zsh native: for value (a b) printf %s "$value"
- `test/tool-shell.test.ts:726` — bash legacy: ANSI-C quoting reuses existing approvals
- `test/tool-shell.test.ts:726` — bash legacy: arithmetic statement reuses existing approvals
- `test/tool-shell.test.ts:726` — bash legacy: function and case reuses existing approvals
- `test/tool-shell.test.ts:726` — bash legacy: heredoc substitution reuses existing approvals
- `test/tool-shell.test.ts:726` — bash legacy: loop with a conditional reuses existing approvals
- `test/tool-shell.test.ts:726` — bash legacy: parameter fallback reuses existing approvals
- `test/tool-shell.test.ts:726` — bash legacy: quoted heredoc reuses existing approvals
- `test/tool-shell.test.ts:726` — bash native: ANSI-C quoting reuses existing approvals
- `test/tool-shell.test.ts:726` — bash native: arithmetic statement reuses existing approvals
- `test/tool-shell.test.ts:726` — bash native: function and case reuses existing approvals
- `test/tool-shell.test.ts:726` — bash native: heredoc substitution reuses existing approvals
- `test/tool-shell.test.ts:726` — bash native: loop with a conditional reuses existing approvals
- `test/tool-shell.test.ts:726` — bash native: parameter fallback reuses existing approvals
- `test/tool-shell.test.ts:726` — bash native: quoted heredoc reuses existing approvals
- `test/tool-shell.test.ts:726` — zsh legacy: ANSI-C quoting reuses existing approvals
- `test/tool-shell.test.ts:726` — zsh legacy: arithmetic statement reuses existing approvals
- `test/tool-shell.test.ts:726` — zsh legacy: function and case reuses existing approvals
- `test/tool-shell.test.ts:726` — zsh legacy: heredoc substitution reuses existing approvals
- `test/tool-shell.test.ts:726` — zsh legacy: loop with a conditional reuses existing approvals
- `test/tool-shell.test.ts:726` — zsh legacy: parameter fallback reuses existing approvals
- `test/tool-shell.test.ts:726` — zsh legacy: quoted heredoc reuses existing approvals
- `test/tool-shell.test.ts:726` — zsh native: ANSI-C quoting reuses existing approvals
- `test/tool-shell.test.ts:726` — zsh native: arithmetic statement reuses existing approvals
- `test/tool-shell.test.ts:726` — zsh native: function and case reuses existing approvals
- `test/tool-shell.test.ts:726` — zsh native: heredoc substitution reuses existing approvals
- `test/tool-shell.test.ts:726` — zsh native: loop with a conditional reuses existing approvals
- `test/tool-shell.test.ts:726` — zsh native: parameter fallback reuses existing approvals
- `test/tool-shell.test.ts:726` — zsh native: quoted heredoc reuses existing approvals
- `test/tool-shell.test.ts:754` — bash legacy: a loop body deny prevents execution
- `test/tool-shell.test.ts:754` — bash native: a loop body deny prevents execution
- `test/tool-shell.test.ts:754` — zsh legacy: a loop body deny prevents execution
- `test/tool-shell.test.ts:754` — zsh native: a loop body deny prevents execution
- `test/tool-shell.test.ts:1454` — preserves arithmetic and directory permissions with scanner flag on and off in sh
- `test/tool-shell.test.ts:1454` — preserves arithmetic and directory permissions with scanner flag on and off in zsh
- `test/tool-shell.test.ts:1847` — escalates a shell timeout when the ready process ignores SIGTERM

## Guard

No guarded credential variable was present.

## Missing suites

None.

## Unsupported scenarios

- Electron runtime security (`webPreferences`, preload object contents, navigation denial) needs a launched app.
- Live OAuth exchanges; no synthetic authorization server exists in the repository.
- Cross-platform credential stores: a run reports the host it ran on, so DPAPI and Keychain evidence has to come from a run on that platform.
- Cross-project subagent execution: the session-to-project check and the project lifecycle transitions are covered, but a subagent invoked through a foreign session is not exercised.
- Packaging, signed builds and any 4 GB hardware claim belong to other work packages.

## Suite limitations

**credentials**
- Key-store error paths inject the operating-system boundary, so they prove the driver's decisions; only the round-trip case in `credential-keystore.test.ts` reaches the host's real DPAPI or Keychain.
- A widened key-file mode is reported by `permissionsAreOwnerOnly` and is not enforced here.
**isolation**
- A paired credential is limited to one project, and every session route compares the session's project with it (`sessionLocationLayer`); a session in another project answers as an unknown one.
- Sessions created by the owner outside any project are refused to a project credential. Archive, restore, concurrent switching and session reassignment are exercised; a subagent invoked through a foreign session is not.
**mcp**
- Mocked MCP servers only; no live server or OAuth exchange is contacted.
- MCP `isError` text reaches the model verbatim (C-1) — pinned by the suite, not fixed.
**permissions**
- Approval replies are synthetic; no approval is exercised through the UI here (see the Electron permission suite for that).
- `webfetch` resolves and follows redirects inside the Effect HTTP client, so the project network policy and per-hop destination validation are not applied to it (SEC-07, open).
**sandbox**
- A symlink inside the worktree may resolve outside it without external approval (D-WP17-1) — pinned as current behaviour.
- POSIX-only cases skip on Windows; the budgets below record how many and why.
**secrets-ipc**
- Redaction is pattern-based for known credential shapes; entropy detection is out of scope (D-WP17-3).
- Electron `webPreferences`, snapshot-frame guards and navigation denial need an Electron runtime and are not covered here.
- `ErrorSummary` keeps provider text and its consumers log it unredacted (S-1, D-WP17-6).
