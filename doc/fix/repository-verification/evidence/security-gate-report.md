# Security regression report — FAIL

- Run: `7012cc91-32e9-4783-aa98-71ee4175516f` started 2026-11-22T21:21:48.950Z, finished 2026-11-22T21:23:48.159Z
- Commit: `397d35dac7b963c1a8ab78a6617302d950de126b` on `fix/OB-repository-verification-stability` (8 changed path(s))
- Tracked diff: sha256:f5c28d43547f4a82949f097e2d996e4260db9e3fd61cf0042abe9e8f77082518
- Host: win32 10.0.26300 x64, Bun 1.4.4, Node 26.3.0
- Command: `bun run test:security` (suite definition v3)
- Selection: credentials, isolation, mcp, permissions, sandbox, secrets-ipc; skip budget 66 case(s)
- Scope: 6 of 6 approved suite(s)
- Duration: 119.2 s
- Totals: 497 cases, 367 pass, 40 fail, 90 skip
- Exit code: 1

## Suites

| Suite | Status | Cases | Pass | Fail | Skip | Skip budget | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- |
| credentials | pass | 33 | 33 | 0 | 0 | 0 | 9633 ms |
| isolation | pass | 30 | 30 | 0 | 0 | 0 | 34010 ms |
| mcp | pass | 86 | 85 | 0 | 1 | 1 | 12005 ms |
| permissions | pass | 144 | 144 | 0 | 0 | 0 | 5981 ms |
| sandbox | fail | 179 | 50 | 40 | 89 | 65 | 55847 ms |
| secrets-ipc | pass | 25 | 25 | 0 | 0 | 0 | 1686 ms |

## Failures

- `test/tool-shell.test.ts:798` — PowerShell legacy: ordinary syntax reuses approvals: $value = "hello"; Write-Output $value: expect(received).toMatchObject(expected)&#10;&#10;  {&#10;-   "_tag": "Success",&#10;-   "value": {&#10;-     "metadata": {&#10;-       "exit": 0,&#10;+   "~eff…
- `test/tool-shell.test.ts:798` — PowerShell legacy: ordinary syntax reuses approvals: foreach ($value in @('hello')) { Write-Output $value }: expect(received).toMatchObject(expected)&#10;&#10;  {&#10;-   "_tag": "Success",&#10;-   "value": {&#10;-     "metadata": {&#10;-       "exit": 0,&#10;+   "~eff…
- `test/tool-shell.test.ts:798` — PowerShell legacy: ordinary syntax reuses approvals: ForEach-Object { Write-Output hello }: expect(received).toMatchObject(expected)&#10;&#10;  {&#10;-   "_tag": "Success",&#10;-   "value": {&#10;-     "metadata": {&#10;-       "exit": 0,&#10;+   "~eff…
- `test/tool-shell.test.ts:798` — PowerShell legacy: ordinary syntax reuses approvals: function Show-Value { Write-Output hello }; Show-Value: expect(received).toMatchObject(expected)&#10;&#10;  {&#10;-   "_tag": "Success",&#10;-   "value": {&#10;-     "metadata": {&#10;-       "exit": 0,&#10;+   "~eff…
- `test/tool-shell.test.ts:798` — PowerShell legacy: ordinary syntax reuses approvals: if ($true) { Write-Output hello } else { Write-Output other }: expect(received).toMatchObject(expected)&#10;&#10;  {&#10;-   "_tag": "Success",&#10;-   "value": {&#10;-     "metadata": {&#10;-       "exit": 0,&#10;+   "~eff…
- `test/tool-shell.test.ts:798` — PowerShell legacy: ordinary syntax reuses approvals: Write-Output "$(Write-Output hello)": expect(received).toMatchObject(expected)&#10;&#10;  {&#10;-   "_tag": "Success",&#10;-   "value": {&#10;-     "metadata": {&#10;-       "exit": 0,&#10;+   "~eff…
- `test/tool-shell.test.ts:798` — PowerShell legacy: ordinary syntax reuses approvals: Write-Output @'&#10;hello&#10;'@: expect(received).toMatchObject(expected)&#10;&#10;  {&#10;-   "_tag": "Success",&#10;-   "value": {&#10;-     "metadata": {&#10;-       "exit": 0,&#10;+   "~eff…
- `test/tool-shell.test.ts:798` — PowerShell legacy: ordinary syntax reuses approvals: Write-Output `&#10;  hello: expect(received).toMatchObject(expected)&#10;&#10;  {&#10;-   "_tag": "Success",&#10;-   "value": {&#10;-     "metadata": {&#10;-       "exit": 0,&#10;+   "~eff…
- `test/tool-shell.test.ts:798` — PowerShell native: ordinary syntax reuses approvals: $value = "hello"; Write-Output $value: expect(received).toMatchObject(expected)&#10;&#10;  {&#10;-   "_tag": "Success",&#10;-   "value": {&#10;-     "metadata": {&#10;-       "exit": 0,&#10;+   "~eff…
- `test/tool-shell.test.ts:798` — PowerShell native: ordinary syntax reuses approvals: foreach ($value in @('hello')) { Write-Output $value }: expect(received).toMatchObject(expected)&#10;&#10;  {&#10;-   "_tag": "Success",&#10;-   "value": {&#10;-     "metadata": {&#10;-       "exit": 0,&#10;+   "~eff…
- `test/tool-shell.test.ts:798` — PowerShell native: ordinary syntax reuses approvals: ForEach-Object { Write-Output hello }: expect(received).toMatchObject(expected)&#10;&#10;  {&#10;-   "_tag": "Success",&#10;-   "value": {&#10;-     "metadata": {&#10;-       "exit": 0,&#10;+   "~eff…
- `test/tool-shell.test.ts:798` — PowerShell native: ordinary syntax reuses approvals: function Show-Value { Write-Output hello }; Show-Value: expect(received).toMatchObject(expected)&#10;&#10;  {&#10;-   "_tag": "Success",&#10;-   "value": {&#10;-     "metadata": {&#10;-       "exit": 0,&#10;+   "~eff…
- `test/tool-shell.test.ts:798` — PowerShell native: ordinary syntax reuses approvals: if ($true) { Write-Output hello } else { Write-Output other }: expect(received).toMatchObject(expected)&#10;&#10;  {&#10;-   "_tag": "Success",&#10;-   "value": {&#10;-     "metadata": {&#10;-       "exit": 0,&#10;+   "~eff…
- `test/tool-shell.test.ts:798` — PowerShell native: ordinary syntax reuses approvals: Write-Output "$(Write-Output hello)": expect(received).toMatchObject(expected)&#10;&#10;  {&#10;-   "_tag": "Success",&#10;-   "value": {&#10;-     "metadata": {&#10;-       "exit": 0,&#10;+   "~eff…
- `test/tool-shell.test.ts:798` — PowerShell native: ordinary syntax reuses approvals: Write-Output @'&#10;hello&#10;'@: expect(received).toMatchObject(expected)&#10;&#10;  {&#10;-   "_tag": "Success",&#10;-   "value": {&#10;-     "metadata": {&#10;-       "exit": 0,&#10;+   "~eff…
- `test/tool-shell.test.ts:798` — PowerShell native: ordinary syntax reuses approvals: Write-Output `&#10;  hello: expect(received).toMatchObject(expected)&#10;&#10;  {&#10;-   "_tag": "Success",&#10;-   "value": {&#10;-     "metadata": {&#10;-       "exit": 0,&#10;+   "~eff…
- `test/tool-shell.test.ts:832` — PowerShell native: always allow covers repeat execution and preserves exact deny: & 'Write-Output' hello: expect(received).toMatchObject(expected)&#10;&#10;  {&#10;-   "_tag": "Success",&#10;-   "value": {&#10;-     "metadata": {&#10;-       "exit": 0,&#10;+   "~eff…
- `test/tool-shell.test.ts:832` — PowerShell native: always allow covers repeat execution and preserves exact deny: Write-Output `&#10;  hello: expect(received).toMatchObject(expected)&#10;&#10;  {&#10;-   "_tag": "Success",&#10;-   "value": {&#10;-     "metadata": {&#10;-       "exit": 0,&#10;+   "~eff…
- `test/tool-shell.test.ts:832` — PowerShell native: always allow covers repeat execution and preserves exact deny: Write-Output&#9;hello: expect(received).toMatchObject(expected)&#10;&#10;  {&#10;-   "_tag": "Success",&#10;-   "value": {&#10;-     "metadata": {&#10;-       "exit": 0,&#10;+   "~eff…
- `test/tool-shell.test.ts:869` — returns both parallel CodeMode shell results: JSON Parse error: Unexpected identifier "Unable"
- `test/tool-shell.test.ts:906` — registers and returns real successful output from the active Location: expect(received).toBe(expected)&#10;&#10;Expected: "completed"&#10;Received: "error"&#10;
- `test/tool-shell.test.ts:951` — uses the session environment instead of the server environment: expect(received).toBe(expected)&#10;&#10;Expected: "completed"&#10;Received: "error"&#10;
- `test/tool-shell.test.ts:981` — identifies agent shell commands without inheriting a stale session ID: expect(received).toBe(expected)&#10;&#10;Expected: "completed"&#10;Received: "error"&#10;
- `test/tool-shell.test.ts:1010` — preserves an outer AI_AGENT marker in agent shell commands: expect(received).toBe(expected)&#10;&#10;Expected: "completed"&#10;Received: "error"&#10;
- `test/tool-shell.test.ts:1033` — resolves a relative workdir from the active Location: expect(received).toMatchObject(expected)&#10;&#10;Matcher error: received value must be a non-null object&#10;
- `test/tool-shell.test.ts:1128` — captures stderr-only and mixed stdout/stderr output: expect(received).toMatchObject(expected)&#10;&#10;Matcher error: received value must be a non-null object&#10;
- `test/tool-shell.test.ts:1214` — deduplicates external directory approvals across workdir and directory-change commands: expect(received).toMatchObject(expected)&#10;&#10;  {&#10;-   "status": "completed",&#10;+   "error": {&#10;+     "message": "An agent-controlled command runs o…
- `test/tool-shell.test.ts:1247` — approves an expanded external home directory: expect(received).toBe(expected)&#10;&#10;Expected: 1&#10;Received: undefined&#10;
- `test/tool-shell.test.ts:1276` — runs an approved bounded external directory with least-privilege grants: expect(received).toBe(expected)&#10;&#10;Expected: 0&#10;Received: undefined&#10;
- `test/tool-shell.test.ts:1506` — keeps non-zero exits useful: expect(received).toBe(expected)&#10;&#10;Expected: "completed"&#10;Received: "error"&#10;
- `test/tool-shell.test.ts:1529` — truncates the model view and points at the saved output file when output overflows: expect(received).toMatchObject(expected)&#10;&#10;Matcher error: received value must be a non-null object&#10;
- `test/tool-shell.test.ts:1556` — uses configured line limits: expect(received).toMatchObject(expected)&#10;&#10;Matcher error: received value must be a non-null object&#10;
- `test/tool-shell.test.ts:1585` — reports the shell ID for a running command: test timed out
- `test/tool-shell.test.ts:1616` — reports shell ID progress once: expect(received).toHaveLength(expected)&#10;&#10;Expected length: 1&#10;Received length: 0&#10;
- `test/tool-shell.test.ts:1639` — returns the shell id for a background command: expect(received).toMatchObject(expected)&#10;&#10;Matcher error: received value must be a non-null object&#10;
- `test/tool-shell.test.ts:1691` — preserves a background command's non-zero exit: expect(received).toBe(expected)&#10;&#10;Expected: "string"&#10;Received: "undefined"&#10;
- `test/tool-shell.test.ts:1729` — persists a silent command that finishes before backgrounding: test timed out
- `test/tool-shell.test.ts:1771` — refuses an identical command after the configured failures and keeps other commands runnable: expect(received).toMatchObject(expected)&#10;&#10;Matcher error: received value must be a non-null object&#10;
- `test/tool-shell.test.ts:1804` — updates and clears a running shell timeout: expect(received).toBe(expected)&#10;&#10;Expected: "string"&#10;Received: "undefined"&#10;
- `test/tool-shell.test.ts:1927` — backgrounds a foreground command when the session is signaled: Timed out waiting for foreground shell job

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
- `test/tool-shell.test.ts:1453` — preserves arithmetic and directory permissions with scanner flag on and off in sh
- `test/tool-shell.test.ts:1453` — preserves arithmetic and directory permissions with scanner flag on and off in zsh
- `test/tool-shell.test.ts:1846` — escalates a shell timeout when the ready process ignores SIGTERM
- `test/tool-shell.test.ts:2104` — reads an authorized workspace file through AppContainer
- `test/tool-shell.test.ts:2123` — writes an authorized workspace file through AppContainer
- `test/tool-shell.test.ts:2139` — executes in a workspace whose path contains spaces
- `test/tool-shell.test.ts:2155` — executes in a workspace whose name is not ASCII
- `test/tool-shell.test.ts:2171` — reads a file whose name is not ASCII
- `test/tool-shell.test.ts:2186` — passes non-ASCII command arguments through the launcher
- `test/tool-shell.test.ts:2213` — runs an executable whose path contains spaces
- `test/tool-shell.test.ts:2231` — combines spaces and non-ASCII in one workspace and file name
- `test/tool-shell.test.ts:2246` — refuses an outside path that also has spaces and non-ASCII bytes
- `test/tool-shell.test.ts:2262` — resolves relative paths through a confined PowerShell working directory
- `test/tool-shell.test.ts:2283` — denies reading a protected file
- `test/tool-shell.test.ts:2297` — denies writing a protected file and leaves it absent
- `test/tool-shell.test.ts:2311` — denies reading another project's files
- `test/tool-shell.test.ts:2325` — denies a junction that points outside the workspace
- `test/tool-shell.test.ts:2339` — applies a read-only policy: reads succeed and writes are denied
- `test/tool-shell.test.ts:2354` — does not pass an environment secret into the sandbox
- `test/tool-shell.test.ts:2375` — enforces a timeout by terminating the job
- `test/tool-shell.test.ts:2391` — reports the launcher timeout exit code for a host-fired deadline
- `test/tool-shell.test.ts:2411` — cancels the complete job when the tool call is interrupted
- `test/tool-shell.test.ts:2432` — runs concurrent executions without sharing output or cancellation
- `test/tool-shell.test.ts:2455` — revoking a session terminates its running execution
- `test/tool-shell.test.ts:2477` — refuses to launch a command the revoked policy denies
- `test/tool-shell.test.ts:2497` — fails closed when the launcher is missing instead of running unrestricted
- `test/tool-shell.test.ts:2530` — fails closed when the launcher is corrupted instead of running unrestricted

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
- Approval replies are synthetic; no approval is exercised through the UI.
- `Permission.assert` with an empty resource list still allows (DEF-WP17-02-1, D-WP17-4).
**sandbox**
- A symlink inside the worktree may resolve outside it without external approval (D-WP17-1) — pinned as current behaviour.
- POSIX-only cases skip on Windows; the budgets below record how many and why.
**secrets-ipc**
- Redaction is pattern-based for known credential shapes; entropy detection is out of scope (D-WP17-3).
- Electron `webPreferences`, snapshot-frame guards and navigation denial need an Electron runtime and are not covered here.
- `ErrorSummary` keeps provider text and its consumers log it unredacted (S-1, D-WP17-6).
