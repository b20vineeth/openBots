# Baseline summary — 2e70336124b1fd29b9b432cd156400d7595d2fb6

- Branch: `main`
- Generated: 2026-10-28T05:54:09.216Z
- Host: win32 x64, 16095 MiB
- Bun: 1.4.4 · TypeScript: 6.0.2

## Totals

| Targets | Count |
| --- | --- |
| pass | 25 |
| fail | 7 |
| skip | 0 |
| not run | 0 |
| execution error | 0 |

Cases: **15470** total, 14190 pass, 93 fail (0 known, 93 new), 1187 skip.

Attribution: **93** of 93 new failures have an owner (0 unowned); **1187** of 1187 skipped cases have a recorded source reason (0 unexplained).

## Targets

| Package | Target | Status | Cases | Pass | Fail | Skip | Known | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| @openbots/ai | test | PASS | 1890 | 1862 | 0 | 28 | 0 | 16973 ms |
| @openbots/app | test:browser | PASS | 173 | 173 | 0 | 0 | 0 | 20856 ms |
| @openbots/app | test:unit | FAIL | 797 | 795 | 2 | 0 | 0 | 27190 ms |
| @openbots/cli | test | FAIL | 347 | 306 | 31 | 10 | 0 | 202621 ms |
| @openbots/client | test | FAIL | 233 | 227 | 2 | 4 | 0 | 25323 ms |
| @openbots/codemode | test | PASS | 1415 | 1415 | 0 | 0 | 0 | 10213 ms |
| @openbots/core | test | FAIL | 6906 | 5728 | 55 | 1123 | 0 | 696984 ms |
| @openbots/desktop | test | FAIL | 131 | 130 | 1 | 0 | 0 | 11979 ms |
| @openbots/function | test | PASS | 7 | 7 | 0 | 0 | 0 | 88 ms |
| @openbots/gui-extensions | test | PASS | 180 | 180 | 0 | 0 | 0 | 6550 ms |
| @openbots/http-recorder | test | PASS | 53 | 53 | 0 | 0 | 0 | 1408 ms |
| @openbots/httpapi-codegen | test | PASS | 98 | 98 | 0 | 0 | 0 | 1552 ms |
| @openbots/latex | test | PASS | 123 | 123 | 0 | 0 | 0 | 1268 ms |
| @openbots/merman | test | PASS | 506 | 506 | 0 | 0 | 0 | 26684 ms |
| @openbots/plugin-browser | test | PASS | 44 | 44 | 0 | 0 | 0 | 353 ms |
| @openbots/plugin | test | PASS | 9 | 9 | 0 | 0 | 0 | 150 ms |
| @openbots/protocol | test | PASS | 9 | 9 | 0 | 0 | 0 | 506 ms |
| @openbots/schema | test | FAIL | 89 | 88 | 1 | 0 | 0 | 436 ms |
| @openbots/sdk | test | PASS | 39 | 39 | 0 | 0 | 0 | 18722 ms |
| @openbots/server | test | PASS | 97 | 91 | 0 | 6 | 0 | 52544 ms |
| @openbots/session-ui | test | PASS | 266 | 266 | 0 | 0 | 0 | 1312 ms |
| @openbots/simulation | test | PASS | 48 | 48 | 0 | 0 | 0 | 3532 ms |
| @openbots/theme | test | PASS | 2 | 2 | 0 | 0 | 0 | 306 ms |
| @openbots/tui | test | PASS | 1549 | 1533 | 0 | 16 | 0 | 161566 ms |
| @openbots/ui | test | PASS | 153 | 153 | 0 | 0 | 0 | 401 ms |
| @openbots/util | test | PASS | 97 | 97 | 0 | 0 | 0 | 1743 ms |
| @opencode/changelog | test | PASS | 19 | 19 | 0 | 0 | 0 | 169 ms |
| @opencode/console-app | test | PASS | 46 | 46 | 0 | 0 | 0 | 921 ms |
| @opencode/script | test | FAIL | 62 | 61 | 1 | 0 | 0 | 721 ms |
| @opencode/stats-app | test | PASS | 18 | 18 | 0 | 0 | 0 | 209 ms |
| @opencode/stats-core | test | PASS | 52 | 52 | 0 | 0 | 0 | 20750 ms |
| @opencode/update | test | PASS | 12 | 12 | 0 | 0 | 0 | 171 ms |

## New failures

- `scripts/windows-installer.test.ts:7` installer grants sandbox access without changing unrelated permissions — OB-003/D03 owner WP-03 — Executable not found in $PATH: "pwsh"
- `src/settings/theme/theme.test.ts:33` useTheme exposes colorScheme, mode, and themeId — OB-003/D09 owner WP-27 — Theme context must be used within a context provider
- `src/shell/state/layout.test.ts:13` project overview has its own layout route — OB-003/D08 owner WP-27 — Invalid server route
- `test/acp/additional-directories.test.ts:48` load and resume replace ACP grants and keep other session rules and metadata — OB-003/D10 owner WP-27 — Internal error: Internal service failure
- `test/config/config.test.ts:95` excludes home-level claude and agents directories when global is disabled — OB-003/D02 owner WP-03 — expect(received).toHaveLength(expected)&#10;&#10;Expected length: 2&#10;Received length: 3&#10;
- `test/config/config.test.ts:1269` deduplicates global ecosystem directories found during upward discovery — OB-003/D02 owner WP-03 — expect(received).toEqual(expected)&#10;&#10;  [&#10;    "C:\Users\Vineeth\AppData\Local\Temp\oc-H9WuQP\tmp\opencode-core-test-Eu9yzW\global\home\.claude",&#10;+…
- `test/config/provider.test.ts:638` matches native configuration for migrated built-in provider routes — OB-003/D06 owner WP-20 — expect(received).toEqual(expected)&#10;&#10;  {&#10;    "body": undefined,&#10;    "capabilities": {&#10;      "input": [&#10;        "text",&#10;        "image…
- `test/config/reload.test.ts:57` loads skills when ../.claude appears after startup — OB-003/D02 owner WP-03 — expect(received).toEqual(expected)&#10;&#10;- []&#10;+ [&#10;+   {&#10;+     "content": &#10;+ "&#10;+ # /graphify&#10;+ &#10;+ Turn any folder of files into a …
- `test/config/reload.test.ts:57` loads skills when .agents appears after startup — OB-003/D02 owner WP-03 — expect(received).toEqual(expected)&#10;&#10;- []&#10;+ [&#10;+   {&#10;+     "content": &#10;+ "&#10;+ # /graphify&#10;+ &#10;+ Turn any folder of files into a …
- `test/config/reload.test.ts:57` loads skills when home/.agents appears after startup — OB-003/D02 owner WP-03 — expect(received).toEqual(expected)&#10;&#10;- []&#10;+ [&#10;+   {&#10;+     "content": &#10;+ "&#10;+ # /graphify&#10;+ &#10;+ Turn any folder of files into a …
- `test/config/reload.test.ts:57` loads skills when home/.claude appears after startup — OB-003/D02 owner WP-03 — expect(received).toEqual(expected)&#10;&#10;- []&#10;+ [&#10;+   {&#10;+     "content": &#10;+ "&#10;+ # /graphify&#10;+ &#10;+ Turn any folder of files into a …
- `test/effect.test.ts:194` session methods retain decoded Effect inputs and outputs — OB-003/D12 owner WP-27 — Missing key&#10;  at ["total"]
- `test/event-manifest.test.ts:102` derives durable definitions from explicit definition durability — OB-003/D13 owner WP-27 — expect(received).toEqual(expected)&#10;&#10;  [&#10;    "session.agent.selected.1",&#10;    "session.archived.1",&#10;    "session.compaction.ended.1",&#10;    …
- `test/highlights.test.ts:6` parses the v2.0.27 release notes — OB-003/D14 owner WP-27 — ENOENT: no such file or directory, open 'D:\app\proj\opencode-dev\CHANGELOG.md'
- `test/model-free.test.ts:30` opencode catalog with OPENCODE_DISABLE_FREE_MODELS=1 — OB-003/D05 owner WP-20 — expect(received).toBe(expected)&#10;&#10;Expected: "Model unavailable: opencode/big-pickle"&#10;Received: "Model unavailable: opencode/big-pickle. OpenCode host…
- `test/model-free.test.ts:30` opencode catalog with OPENCODE_DISABLE_FREE_MODELS=true — OB-003/D05 owner WP-20 — expect(received).toBe(expected)&#10;&#10;Expected: "Model unavailable: opencode/big-pickle"&#10;Received: "Model unavailable: opencode/big-pickle. OpenCode host…
- `test/model-free.test.ts:30` opencode-go catalog with OPENCODE_DISABLE_FREE_MODELS=1 — OB-003/D05 owner WP-20 — expect(received).toBe(expected)&#10;&#10;Expected: "Model unavailable: opencode-go/big-pickle"&#10;Received: "Model unavailable: opencode-go/big-pickle. OpenCod…
- `test/model-free.test.ts:30` opencode-go catalog with OPENCODE_DISABLE_FREE_MODELS=true — OB-003/D05 owner WP-20 — expect(received).toBe(expected)&#10;&#10;Expected: "Model unavailable: opencode-go/big-pickle"&#10;Received: "Model unavailable: opencode-go/big-pickle. OpenCod…
- `test/models.test.ts:359` get() recovers from a corrupted KV entry by fetching a fresh catalog — OB-003/D05 owner WP-20 — Remote models.opencode.ai catalog sync is disabled in OpenBots.
- `test/models.test.ts:376` get() still populates the catalog when the KV cache write fails — OB-003/D05 owner WP-20 — Remote models.opencode.ai catalog sync is disabled in OpenBots.
- `test/models.test.ts:395` uses the default models URL when the configured URL is empty — OB-003/D05 owner WP-20 — Remote models.opencode.ai catalog sync is disabled in OpenBots.
- `test/models.test.ts:406` get() is single-flight under concurrent calls — OB-003/D05 owner WP-20 — Remote models.opencode.ai catalog sync is disabled in OpenBots.
- `test/models.test.ts:442` refresh(true) fetches via HttpClient and updates the cache — OB-003/D05 owner WP-20 — expect(received).toEqual(expected)&#10;&#10;  [&#10;    {&#10;      "environment": [&#10;-       "BETA_API_KEY",&#10;+       "ACME_API_KEY",&#10;      ],&#10;  …
- `test/models.test.ts:486` refresh(false) fetches when the KV entry is stale — OB-003/D05 owner WP-20 — test timed out
- `test/models.test.ts:523` refresh publishes Refreshed globally across locations — OB-003/D05 owner WP-20 — test timed out
- `test/models.test.ts:566` refresh(false) stays quiet when the fetched body matches the cached digest — OB-003/D05 owner WP-20 — expect(received).toBe(expected)&#10;&#10;Expected: 1&#10;Received: 0&#10;
- `test/models.test.ts:601` refresh(false) republishes once for legacy cache entries without a digest — OB-003/D05 owner WP-20 — test timed out
- `test/models.test.ts:632` refresh swallows HTTP errors and leaves cache intact — OB-003/D05 owner WP-20 — expect(received).toBeGreaterThanOrEqual(expected)&#10;&#10;Expected: >= 1&#10;Received: 0&#10;
- `test/node-assets.test.ts:6` collects each SEA asset key once — OB-003/D07 owner WP-19 — ENOENT: no such file or directory, stat 'D:\app\proj\opencode-dev\packages\ui\src\assets\audio\bip-bop-03.mp3'
- `test/plugin/provider-chatgpt.test.ts:395` registers a new ChatGPT agent on first sign-in with a loopback callback — OB-003/D06 owner WP-20 — expect(received).toMatchObject(expected)&#10;&#10;  {&#10;-   "agent_name_hint": "OpenCode",&#10;+   "agent_name_hint": "OpenBots Editor",&#10;    "client_id": …
- `test/plugin/provider-opencode.test.ts:1702` closes a rejected hosted search response without waiting for its body — OB-003/D06 owner WP-20 — Timed out waiting for value
- `test/plugin/supervisor.test.ts:206` keeps policy enforcement and the Console connection through plugin removals: * — OB-003/D06 owner WP-20 — expect(received).toBe(expected)&#10;&#10;Expected: "active"&#10;Received: undefined&#10;
- `test/plugin/supervisor.test.ts:206` keeps policy enforcement and the Console connection through plugin removals: opencode.config.policy,opencode.provider.opencode,opencode.config.agent — OB-003/D06 owner WP-20 — expect(received).toBe(expected)&#10;&#10;Expected: "active"&#10;Received: undefined&#10;
- `test/promise.test.ts:4` exposes every standard HTTP API group — OB-003/D11 owner WP-27 — expect(received).toEqual(expected)&#10;&#10;  [&#10;    "server",&#10;    "location",&#10;    "agent",&#10;    "plugin",&#10;    "session",&#10;    "message",&#…
- `test/ripgrep.test.ts:90` glob honors hidden=false before limit=1 — OB-003/D01 owner WP-02 — ripgrep rg.exe was not found in a packaged resource, on PATH, or in the verified cache at C:\Users\Vineeth\AppData\Local\Temp\oc-H9WuQP\.cache\opencode\bin\ripg…
- `test/ripgrep.test.ts:90` glob honors hidden=false before limit=10 — OB-003/D01 owner WP-02 — ripgrep rg.exe was not found in a packaged resource, on PATH, or in the verified cache at C:\Users\Vineeth\AppData\Local\Temp\oc-H9WuQP\.cache\opencode\bin\ripg…
- `test/ripgrep.test.ts:90` glob honors hidden=true before limit=10 — OB-003/D01 owner WP-02 — ripgrep rg.exe was not found in a packaged resource, on PATH, or in the verified cache at C:\Users\Vineeth\AppData\Local\Temp\oc-H9WuQP\.cache\opencode\bin\ripg…
- `test/ripgrep.test.ts:90` glob honors hidden=undefined before limit=1 — OB-003/D01 owner WP-02 — ripgrep rg.exe was not found in a packaged resource, on PATH, or in the verified cache at C:\Users\Vineeth\AppData\Local\Temp\oc-H9WuQP\.cache\opencode\bin\ripg…
- `test/ripgrep.test.ts:90` glob honors hidden=undefined before limit=10 — OB-003/D01 owner WP-02 — ripgrep rg.exe was not found in a packaged resource, on PATH, or in the verified cache at C:\Users\Vineeth\AppData\Local\Temp\oc-H9WuQP\.cache\opencode\bin\ripg…
- `test/ripgrep.test.ts:118` globs files as an array — OB-003/D01 owner WP-02 — ripgrep rg.exe was not found in a packaged resource, on PATH, or in the verified cache at C:\Users\Vineeth\AppData\Local\Temp\oc-H9WuQP\.cache\opencode\bin\ripg…
- `test/ripgrep.test.ts:134` greps files with include filtering — OB-003/D01 owner WP-02 — ripgrep rg.exe was not found in a packaged resource, on PATH, or in the verified cache at C:\Users\Vineeth\AppData\Local\Temp\oc-H9WuQP\.cache\opencode\bin\ripg…
- `test/ripgrep.test.ts:158` keeps ignored files out of catch-all find results — OB-003/D01 owner WP-02 — ripgrep rg.exe was not found in a packaged resource, on PATH, or in the verified cache at C:\Users\Vineeth\AppData\Local\Temp\oc-H9WuQP\.cache\opencode\bin\ripg…
- `test/ripgrep.test.ts:179` never includes git metadata — OB-003/D01 owner WP-02 — ripgrep rg.exe was not found in a packaged resource, on PATH, or in the verified cache at C:\Users\Vineeth\AppData\Local\Temp\oc-H9WuQP\.cache\opencode\bin\ripg…
- `test/ripgrep.test.ts:211` excludes protected directory trees from catch-all find results — OB-003/D01 owner WP-02 — ripgrep rg.exe was not found in a packaged resource, on PATH, or in the verified cache at C:\Users\Vineeth\AppData\Local\Temp\oc-H9WuQP\.cache\opencode\bin\ripg…
- `test/ripgrep.test.ts:235` returns a bounded preview for matches on oversized lines — OB-003/D01 owner WP-02 — ripgrep rg.exe was not found in a packaged resource, on PATH, or in the verified cache at C:\Users\Vineeth\AppData\Local\Temp\oc-H9WuQP\.cache\opencode\bin\ripg…
- `test/ripgrep.test.ts:270` cancels a search that is still running — OB-003/D01 owner WP-02 — test timed out
- `test/ripgrep.test.ts:317` cancels while results are streaming to the caller — OB-003/D01 owner WP-02 — test timed out
- `test/ripgrep.test.ts:355` cancels one of two concurrent searches — OB-003/D01 owner WP-02 — test timed out
- `test/ripgrep.test.ts:411` cancels repeatedly with one service instance — OB-003/D01 owner WP-02 — test timed out
- `test/ripgrep.test.ts:456` completes a fresh search after a cancellation — OB-003/D01 owner WP-02 — test timed out
- `test/ripgrep.test.ts:490` releases children acquired during startup and cut short by the limit — OB-003/D01 owner WP-02 — test timed out
- `test/ripgrep.test.ts:525` completes normal searches and reaps their children — OB-003/D01 owner WP-02 — ripgrep rg.exe was not found in a packaged resource, on PATH, or in the verified cache at C:\Users\Vineeth\AppData\Local\Temp\oc-H9WuQP\.cache\opencode\bin\ripg…
- `test/ripgrep.test.ts:541` leaves no unhandled rejection after a cancellation — OB-003/D01 owner WP-02 — test timed out
- `test/tool-search.test.ts:72` glob honors hidden=false before limit=1 — OB-003/D01 owner WP-02 — expect(received).toBe(expected)&#10;&#10;Expected: "completed"&#10;Received: "error"&#10;
- `test/tool-search.test.ts:72` glob honors hidden=false before limit=10 — OB-003/D01 owner WP-02 — expect(received).toBe(expected)&#10;&#10;Expected: "completed"&#10;Received: "error"&#10;
- `test/tool-search.test.ts:72` glob honors hidden=true before limit=10 — OB-003/D01 owner WP-02 — expect(received).toBe(expected)&#10;&#10;Expected: "completed"&#10;Received: "error"&#10;
- `test/tool-search.test.ts:72` glob honors hidden=undefined before limit=1 — OB-003/D01 owner WP-02 — expect(received).toBe(expected)&#10;&#10;Expected: "completed"&#10;Received: "error"&#10;
- `test/tool-search.test.ts:72` glob honors hidden=undefined before limit=10 — OB-003/D01 owner WP-02 — expect(received).toBe(expected)&#10;&#10;Expected: "completed"&#10;Received: "error"&#10;
- `test/tool-search.test.ts:109` bounds omitted glob and grep limits — OB-003/D01 owner WP-02 — expect(received).toEqual(expected)&#10;&#10;- {&#10;-   "count": 100,&#10;-   "truncated": true,&#10;- }&#10;+ undefined&#10;&#10;- Expected  - 4&#10;+ Received…
- `test/tool-search.test.ts:167` handles explicit grep file and directory paths — OB-003/D01 owner WP-02 — expect(received).toMatchObject(expected)&#10;&#10;  {&#10;-   "metadata": {&#10;-     "matches": 1,&#10;-     "truncated": false,&#10;+   "error": {&#10;+     "…
- `test/tool-search.test.ts:207` reports no grep matches — OB-003/D01 owner WP-02 — expect(received).toMatchObject(expected)&#10;&#10;  {&#10;-   "content": [&#10;-     {&#10;-       "text": "No matches found",&#10;-       "type": "text",&#10;-…
- `test/tool-search.test.ts:227` reports invalid grep regex details — OB-003/D01 owner WP-02 — expect(received).toMatchObject(expected)&#10;&#10;  {&#10;    "error": {&#10;-     "type": "tool.execution",&#10;+     "message": "ripgrep rg.exe was not found …
- `test/tool-search.test.ts:247` requires external_directory approval for external grep files and directories — OB-003/D01 owner WP-02 — expect(received).toBe(expected)&#10;&#10;Expected: "completed"&#10;Received: "error"&#10;
- `test/tool-search.test.ts:336` requires external_directory approval for an explicit external glob path — OB-003/D01 owner WP-02 — expect(received).toBe(expected)&#10;&#10;Expected: "completed"&#10;Received: "error"&#10;
- `test/updater-install.test.ts:151` npm installs the explicit V2 package version without a leading v — OB-003/D04 owner WP-11 — OpenCode update service is disconnected in OpenBots standalone mode.
- `test/updater-install.test.ts:151` pnpm installs the explicit V2 package version without a leading v — OB-003/D04 owner WP-11 — OpenCode update service is disconnected in OpenBots standalone mode.
- `test/updater-install.test.ts:151` vp installs the explicit V2 package version without a leading v — OB-003/D04 owner WP-11 — OpenCode update service is disconnected in OpenBots standalone mode.
- `test/updater-install.test.ts:151` yarn installs the explicit V2 package version without a leading v — OB-003/D04 owner WP-11 — OpenCode update service is disconnected in OpenBots standalone mode.
- `test/updater-install.test.ts:160` vp force-installs a renamed V2 package that replaces the existing binary owner — OB-003/D04 owner WP-11 — OpenCode update service is disconnected in OpenBots standalone mode.
- `test/updater-install.test.ts:168` vp removes the package from its managed global store — OB-003/D04 owner WP-11 — Expected vp removal command
- `test/updater-install.test.ts:179` bun isolates and removes its install cache after exit 0 — OB-003/D04 owner WP-11 — expect(received).toStartWith(expected)&#10;&#10;Expected to start with: "C:\\Users\\Vineeth\\AppData\\Local\\Temp\\opencode-updater-dMXVZx\\cache\\update-"&#10;…
- `test/updater-install.test.ts:179` bun isolates and removes its install cache after exit 1 — OB-003/D04 owner WP-11 — expect(received).toStartWith(expected)&#10;&#10;Expected to start with: "C:\\Users\\Vineeth\\AppData\\Local\\Temp\\opencode-updater-Mt5ErN\\cache\\update-"&#10;…
- `test/updater-install.test.ts:199` bun ignores install cache cleanup failures — OB-003/D04 owner WP-11 — OpenCode update service is disconnected in OpenBots standalone mode.
- `test/updater-install.test.ts:207` curl uses the V2 installer and cleans its directory: download — OB-003/D04 owner WP-11 — expect(received).toStartWith(expected)&#10;&#10;Expected to start with: "C:\\Users\\Vineeth\\AppData\\Local\\Temp\\opencode-updater-fWQEZM\\cache\\update-"&#10;…
- `test/updater-install.test.ts:207` curl uses the V2 installer and cleans its directory: install — OB-003/D04 owner WP-11 — expect(received).toStartWith(expected)&#10;&#10;Expected to start with: "C:\\Users\\Vineeth\\AppData\\Local\\Temp\\opencode-updater-Lx4hnt\\cache\\update-"&#10;…
- `test/updater-install.test.ts:207` curl uses the V2 installer and cleans its directory: success — OB-003/D04 owner WP-11 — expect(received).toStartWith(expected)&#10;&#10;Expected to start with: "C:\\Users\\Vineeth\\AppData\\Local\\Temp\\opencode-updater-92MZN5\\cache\\update-"&#10;…
- `test/updater-install.test.ts:253` install failures expose stderr and process errors do not report success — OB-003/D04 owner WP-11 — expect(received).toBe(expected)&#10;&#10;Expected: "registry denied access"&#10;Received: "OpenCode update service is disconnected in OpenBots standalone mode."…
- `test/updater-install.test.ts:266` method detection identifies an unknown installation using the V2 package — OB-003/D04 owner WP-11 — expect(received).toEqual(expected)&#10;&#10;- [&#10;-   [&#10;-     "npm",&#10;-     "list",&#10;-     "-g",&#10;-     "--depth=0",&#10;-     "@openbots/cli",&#…
- `test/updater-install.test.ts:266` method detection identifies bun using the V2 package — OB-003/D04 owner WP-11 — expect(received).toBe(expected)&#10;&#10;Expected: "bun"&#10;Received: undefined&#10;
- `test/updater-install.test.ts:266` method detection identifies npm using the V2 package — OB-003/D04 owner WP-11 — expect(received).toBe(expected)&#10;&#10;Expected: "npm"&#10;Received: undefined&#10;
- `test/updater-install.test.ts:266` method detection identifies pnpm using the V2 package — OB-003/D04 owner WP-11 — expect(received).toBe(expected)&#10;&#10;Expected: "pnpm"&#10;Received: undefined&#10;
- `test/updater-install.test.ts:266` method detection identifies vp using the V2 package — OB-003/D04 owner WP-11 — expect(received).toBe(expected)&#10;&#10;Expected: "vp"&#10;Received: undefined&#10;
- `test/updater-install.test.ts:266` method detection identifies yarn using the V2 package — OB-003/D04 owner WP-11 — expect(received).toBe(expected)&#10;&#10;Expected: "yarn"&#10;Received: undefined&#10;
- `test/updater-install.test.ts:291` method detection tolerates unavailable package managers — OB-003/D04 owner WP-11 — expect(received).toBe(expected)&#10;&#10;Expected: "yarn"&#10;Received: undefined&#10;
- `test/updater-install.test.ts:312` Homebrew Core installs check and upgrade the Core formula — OB-003/D04 owner WP-11 — OpenCode update service is disconnected in OpenBots standalone mode.
- `test/updater-install.test.ts:328` Homebrew tap installs of opencode-beta use the published tap formula — OB-003/D04 owner WP-11 — OpenCode update service is disconnected in OpenBots standalone mode.
- `test/updater-install.test.ts:328` Homebrew tap installs of opencode-v2 use the published tap formula — OB-003/D04 owner WP-11 — OpenCode update service is disconnected in OpenBots standalone mode.
- `test/updater-install.test.ts:414` windows keeps a second link to the running binary in the cache while the installer runs — OB-003/D04 owner WP-11 — OpenCode update service is disconnected in OpenBots standalone mode.
- `test/updater-install.test.ts:438` windows releases the link when the installer fails — OB-003/D04 owner WP-11 — expect(received).toBe(expected)&#10;&#10;Expected: "registry denied access"&#10;Received: "OpenCode update service is disconnected in OpenBots standalone mode."…
- `test/updater-install.test.ts:453` windows keeps the uninstall link in the temporary directory, not the removed cache — OB-003/D04 owner WP-11 — Expected bun removal command
- `test/updater-install.test.ts:471` windows links the curl binary before the installer replaces it — OB-003/D04 owner WP-11 — OpenCode update service is disconnected in OpenBots standalone mode.
- `test/updater-install.test.ts:524` windows leaves a source checkout's runtime alone — OB-003/D04 owner WP-11 — OpenCode update service is disconnected in OpenBots standalone mode.
- `test/updater-install.test.ts:550` Node distribution honors the compile-time CLI name — OB-003/D04 owner WP-11 — &#10;test\updater-install.test.ts:&#10;578 |         (command) => ({&#10;579 |           stdout: Buffer.from(command.command === "npm" ? "@openbots/cli-node@2.3…

## Known failures

None.

## Failure ownership

| Defect | Owner | Cases | Targets |
| --- | --- | --- | --- |
| OB-003/D01 | WP-02 | 30 | @openbots/core#test |
| OB-003/D02 | WP-03 | 6 | @openbots/core#test |
| OB-003/D03 | WP-03 | 1 | @openbots/desktop#test |
| OB-003/D04 | WP-11 | 29 | @openbots/cli#test |
| OB-003/D05 | WP-20 | 14 | @openbots/core#test |
| OB-003/D06 | WP-20 | 5 | @openbots/core#test |
| OB-003/D07 | WP-19 | 1 | @openbots/cli#test |
| OB-003/D08 | WP-27 | 1 | @openbots/app#test:unit |
| OB-003/D09 | WP-27 | 1 | @openbots/app#test:unit |
| OB-003/D10 | WP-27 | 1 | @openbots/cli#test |
| OB-003/D11 | WP-27 | 1 | @openbots/client#test |
| OB-003/D12 | WP-27 | 1 | @openbots/client#test |
| OB-003/D13 | WP-27 | 1 | @openbots/schema#test |
| OB-003/D14 | WP-27 | 1 | @opencode/script#test |


## Skipped cases

| Package | File | Cases | Condition | Reason |
| --- | --- | --- | --- | --- |
| @openbots/ai | test/provider/anthropic-messages.recorded.test.ts | 1 | recorded runner skips scenarios with no cassette | the recorded Anthropic messages scenario is skipped without a recorded fixture |
| @openbots/ai | test/provider/compaction.recorded.test.ts | 3 | recorded runner skips scenarios with no cassette | recorded-cassette compaction scenarios are skipped without a recorded fixture |
| @openbots/ai | test/provider/golden.recorded.test.ts | 24 | recorded runner skips scenarios with no cassette | recorded-cassette golden scenarios are skipped without a recorded fixture |
| @openbots/cli | test/acp/lifecycle.subprocess.test.ts | 1 | process.platform === "win32" ? test.skip : test | subprocess lifecycle is not exercised on Windows |
| @openbots/cli | test/service-lifecycle.test.ts | 7 | process.platform === "win32" ? test.skip : test | service lifecycle is not exercised on Windows |
| @openbots/cli | test/updater-install.test.ts | 2 | process.platform === "win32" ? it.live.skip : it.live | the unix-only install cases are skipped on Windows |
| @openbots/client | test/promise-service.test.ts | 2 | test.skipIf(process.platform === "win32") / test.skipIf(!catchesSigterm) | cases need a non-Windows host or SIGTERM delivery |
| @openbots/client | test/service.test.ts | 2 | test.skipIf(process.platform === "win32") / test.skipIf(!catchesSigterm) | cases need a non-Windows host or SIGTERM delivery |
| @openbots/core | test/config/config.test.ts | 1 | process.platform === "win32" \|\| process.getuid?.() === 0 ? it.live.skip : it.live | permission cases need non-Windows ownership semantics |
| @openbots/core | test/database.test.ts | 2 | describe.skipIf(process.platform === "win32") | owner-only file permissions cannot be exercised on this platform |
| @openbots/core | test/effect/cross-spawn-spawner.test.ts | 1 | mode === "SIGKILL" && process.platform === "win32" ? fx.live.skip : fx.live | SIGKILL handling is skipped on Windows |
| @openbots/core | test/environment.test.ts | 10 | describe block "GNU exec environment" gated on the host exec environment | the GNU exec environment suite is not exercised on this host |
| @openbots/core | test/filesystem/watcher.test.ts | 1 | process.env.CI ? describe.skip : describe / process.platform !== "win32" ? describe : describe.skip | native watcher and symlink cases are gated on CI and on non-Windows platforms |
| @openbots/core | test/location-layer.test.ts | 5 | process.platform === "win32" ? it.live.skip : it.live | cases need unix file semantics or a non-Windows platform |
| @openbots/core | test/mcp.test.ts | 1 | process.platform === "win32" ? testEffect(hostEnvironmentLayer).live.skip : ... | the case needs a non-Windows host environment |
| @openbots/core | test/npm.test.ts | 1 | test.skipIf(win) | symlinked cache resolution is not exercised on Windows |
| @openbots/core | test/pty/pty-session.test.ts | 6 | process.platform === "win32" ? it.live.skip : it.live | PTY sessions are not supported by the Windows host |
| @openbots/core | test/session-move.test.ts | 1 | process.platform === "win32" \|\| process.getuid?.() === 0 ? ...skip : ... | the case needs non-Windows ownership semantics |
| @openbots/core | test/shell-scan/arithmetic.test.ts | 10 | test.skipIf(!executable).each(...) | arithmetic evaluation cases need the shell executable under test |
| @openbots/core | test/shell-scan/bash-safety.test.ts | 141 | test.skipIf(!executable).each(...) | cases need the shell executable under test, which this host does not provide |
| @openbots/core | test/shell-scan/bash-syntax.test.ts | 82 | test.skipIf(!executable) / .skipIf(!bash) | cases need bash/zsh executables that are absent on this host |
| @openbots/core | test/shell-scan/compound-parity.test.ts | 73 | .skipIf(!executable) | compound-command parity needs an executable shell family that is absent here |
| @openbots/core | test/shell-scan/oracle.test.ts | 709 | describe.skipIf(process.platform === "win32") | the real-shell soundness and directory oracles need a unix shell |
| @openbots/core | test/shell-scan/parity-regressions.test.ts | 7 | .skipIf(!executable) | regression parity cases need the shell executable under test |
| @openbots/core | test/shell-scan/powershell-runtime.test.ts | 1 | test.skipIf(!pwsh) | PowerShell Core (pwsh) is not installed, so the real-parser PowerShell oracle cannot run |
| @openbots/core | test/sqlite-bundle.test.ts | 2 | describe.skipIf(process.platform === "win32") | Bun.build panics inside bun test on Windows, so the bundle conditions are skipped |
| @openbots/core | test/tool-shell.test.ts | 63 | isWindows \|\| !Bun.which("sh") ? permissionIt.live.skip : ... | permission and signal cases are gated on unix shells (sh/bash/pwsh) and Windows semantics |
| @openbots/core | test/vcs-hg.test.ts | 6 | Bun.which("hg") ? describe : describe.skip | Mercurial (hg) is not installed on this host |
| @openbots/server | test/persistent-pty.test.ts | 4 | binary !== undefined && existsSync(binary) ? it.live : it.live.skip | the persistent-PTY smoke case needs a PTY binary path that Windows does not provide |
| @openbots/server | test/pty-transport.test.ts | 1 | process.platform === "win32" ? it.live.skip : it.live | the PTY websocket transport is not exercised on Windows |
| @openbots/server | test/vcs.test.ts | 1 | Bun.which("hg") ? describe : describe.skip | Mercurial (hg) is not installed on this host |
| @openbots/tui | test/app-lifecycle.test.tsx | 2 | test.skipIf(process.platform === "win32") | the lifecycle cases need a non-Windows terminal path |
| @openbots/tui | test/client-mcp.test.tsx | 3 | test.skipIf(process.platform === "win32") | terminal MCP cases need a non-Windows terminal path |
| @openbots/tui | test/editor.test.ts | 1 | test.skipIf(process.platform === "win32") | the editor case needs a unix editor script path |
| @openbots/tui | test/mini/footer.view.test.tsx | 6 | test.skipIf(process.platform === "win32") and two unconditional test.skip | footer view cases are Windows-gated or explicitly parked |
| @openbots/tui | test/mini/scrollback.surface.test.ts | 1 | test.skipIf(process.platform === "win32") | the replayed scrollback rendering case is deferred on Windows |
| @openbots/tui | test/session-wheel-focus.test.tsx | 3 | test.skipIf(process.platform === "win32") | wheel-focus cases need a non-Windows terminal path |


## Not run, skipped and execution errors

None.

## Warnings

- @openbots/cli#test: junit holds 347 case(s) but the console ran 1; junit holds 31 failure(s) but the console reported 1
- @openbots/desktop#test: junit holds 131 case(s) but the console ran 133; junit holds 1 failure(s) but the console reported 3

## Raw output

- `@openbots/ai#test`: raw\_openbots_ai_test.xml, raw\_openbots_ai_test.log
- `@openbots/app#test:browser`: raw\_openbots_app_test_browser.xml, raw\_openbots_app_test_browser.log
- `@openbots/app#test:unit`: raw\_openbots_app_test_unit.xml, raw\_openbots_app_test_unit.log
- `@openbots/cli#test`: raw\_openbots_cli_test.xml, raw\_openbots_cli_test.log
- `@openbots/client#test`: raw\_openbots_client_test.xml, raw\_openbots_client_test.log
- `@openbots/codemode#test`: raw\_openbots_codemode_test.xml, raw\_openbots_codemode_test.log
- `@openbots/core#test`: raw\_openbots_core_test.xml, raw\_openbots_core_test.log
- `@openbots/desktop#test`: raw\_openbots_desktop_test.xml, raw\_openbots_desktop_test.log
- `@openbots/function#test`: raw\_openbots_function_test.xml, raw\_openbots_function_test.log
- `@openbots/gui-extensions#test`: raw\_openbots_gui-extensions_test.xml, raw\_openbots_gui-extensions_test.log
- `@openbots/http-recorder#test`: raw\_openbots_http-recorder_test.xml, raw\_openbots_http-recorder_test.log
- `@openbots/httpapi-codegen#test`: raw\_openbots_httpapi-codegen_test.xml, raw\_openbots_httpapi-codegen_test.log
- `@openbots/latex#test`: raw\_openbots_latex_test.xml, raw\_openbots_latex_test.log
- `@openbots/merman#test`: raw\_openbots_merman_test.xml, raw\_openbots_merman_test.log
- `@openbots/plugin-browser#test`: raw\_openbots_plugin-browser_test.xml, raw\_openbots_plugin-browser_test.log
- `@openbots/plugin#test`: raw\_openbots_plugin_test.xml, raw\_openbots_plugin_test.log
- `@openbots/protocol#test`: raw\_openbots_protocol_test.xml, raw\_openbots_protocol_test.log
- `@openbots/schema#test`: raw\_openbots_schema_test.xml, raw\_openbots_schema_test.log
- `@openbots/sdk#test`: raw\_openbots_sdk_test.xml, raw\_openbots_sdk_test.log
- `@openbots/server#test`: raw\_openbots_server_test.xml, raw\_openbots_server_test.log
- `@openbots/session-ui#test`: raw\_openbots_session-ui_test.xml, raw\_openbots_session-ui_test.log
- `@openbots/simulation#test`: raw\_openbots_simulation_test.xml, raw\_openbots_simulation_test.log
- `@openbots/theme#test`: raw\_openbots_theme_test.xml, raw\_openbots_theme_test.log
- `@openbots/tui#test`: raw\_openbots_tui_test.xml, raw\_openbots_tui_test.log
- `@openbots/ui#test`: raw\_openbots_ui_test.xml, raw\_openbots_ui_test.log
- `@openbots/util#test`: raw\_openbots_util_test.xml, raw\_openbots_util_test.log
- `@opencode/changelog#test`: raw\_opencode_changelog_test.xml, raw\_opencode_changelog_test.log
- `@opencode/console-app#test`: raw\_opencode_console-app_test.xml, raw\_opencode_console-app_test.log
- `@opencode/script#test`: raw\_opencode_script_test.xml, raw\_opencode_script_test.log
- `@opencode/stats-app#test`: raw\_opencode_stats-app_test.xml, raw\_opencode_stats-app_test.log
- `@opencode/stats-core#test`: raw\_opencode_stats-core_test.xml, raw\_opencode_stats-core_test.log
- `@opencode/update#test`: raw\_opencode_update_test.xml, raw\_opencode_update_test.log
