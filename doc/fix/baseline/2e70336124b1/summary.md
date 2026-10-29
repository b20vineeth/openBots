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

- `scripts/windows-installer.test.ts:7` installer grants sandbox access without changing unrelated permissions — Executable not found in $PATH: "pwsh"
- `src/settings/theme/theme.test.ts:33` useTheme exposes colorScheme, mode, and themeId — Theme context must be used within a context provider
- `src/shell/state/layout.test.ts:13` project overview has its own layout route — Invalid server route
- `test/acp/additional-directories.test.ts:48` load and resume replace ACP grants and keep other session rules and metadata — Internal error: Internal service failure
- `test/config/config.test.ts:95` excludes home-level claude and agents directories when global is disabled — expect(received).toHaveLength(expected)&#10;&#10;Expected length: 2&#10;Received length: 3&#10;
- `test/config/config.test.ts:1269` deduplicates global ecosystem directories found during upward discovery — expect(received).toEqual(expected)&#10;&#10;  [&#10;    "C:\Users\Vineeth\AppData\Local\Temp\oc-H9WuQP\tmp\opencode-core-test-Eu9yzW\global\home\.claude",&#10;+…
- `test/config/provider.test.ts:638` matches native configuration for migrated built-in provider routes — expect(received).toEqual(expected)&#10;&#10;  {&#10;    "body": undefined,&#10;    "capabilities": {&#10;      "input": [&#10;        "text",&#10;        "image…
- `test/config/reload.test.ts:57` loads skills when ../.claude appears after startup — expect(received).toEqual(expected)&#10;&#10;- []&#10;+ [&#10;+   {&#10;+     "content": &#10;+ "&#10;+ # /graphify&#10;+ &#10;+ Turn any folder of files into a …
- `test/config/reload.test.ts:57` loads skills when .agents appears after startup — expect(received).toEqual(expected)&#10;&#10;- []&#10;+ [&#10;+   {&#10;+     "content": &#10;+ "&#10;+ # /graphify&#10;+ &#10;+ Turn any folder of files into a …
- `test/config/reload.test.ts:57` loads skills when home/.agents appears after startup — expect(received).toEqual(expected)&#10;&#10;- []&#10;+ [&#10;+   {&#10;+     "content": &#10;+ "&#10;+ # /graphify&#10;+ &#10;+ Turn any folder of files into a …
- `test/config/reload.test.ts:57` loads skills when home/.claude appears after startup — expect(received).toEqual(expected)&#10;&#10;- []&#10;+ [&#10;+   {&#10;+     "content": &#10;+ "&#10;+ # /graphify&#10;+ &#10;+ Turn any folder of files into a …
- `test/effect.test.ts:194` session methods retain decoded Effect inputs and outputs — Missing key&#10;  at ["total"]
- `test/event-manifest.test.ts:102` derives durable definitions from explicit definition durability — expect(received).toEqual(expected)&#10;&#10;  [&#10;    "session.agent.selected.1",&#10;    "session.archived.1",&#10;    "session.compaction.ended.1",&#10;    …
- `test/highlights.test.ts:6` parses the v2.0.27 release notes — ENOENT: no such file or directory, open 'D:\app\proj\opencode-dev\CHANGELOG.md'
- `test/model-free.test.ts:30` opencode catalog with OPENCODE_DISABLE_FREE_MODELS=1 — expect(received).toBe(expected)&#10;&#10;Expected: "Model unavailable: opencode/big-pickle"&#10;Received: "Model unavailable: opencode/big-pickle. OpenCode host…
- `test/model-free.test.ts:30` opencode catalog with OPENCODE_DISABLE_FREE_MODELS=true — expect(received).toBe(expected)&#10;&#10;Expected: "Model unavailable: opencode/big-pickle"&#10;Received: "Model unavailable: opencode/big-pickle. OpenCode host…
- `test/model-free.test.ts:30` opencode-go catalog with OPENCODE_DISABLE_FREE_MODELS=1 — expect(received).toBe(expected)&#10;&#10;Expected: "Model unavailable: opencode-go/big-pickle"&#10;Received: "Model unavailable: opencode-go/big-pickle. OpenCod…
- `test/model-free.test.ts:30` opencode-go catalog with OPENCODE_DISABLE_FREE_MODELS=true — expect(received).toBe(expected)&#10;&#10;Expected: "Model unavailable: opencode-go/big-pickle"&#10;Received: "Model unavailable: opencode-go/big-pickle. OpenCod…
- `test/models.test.ts:359` get() recovers from a corrupted KV entry by fetching a fresh catalog — Remote models.opencode.ai catalog sync is disabled in OpenBots.
- `test/models.test.ts:376` get() still populates the catalog when the KV cache write fails — Remote models.opencode.ai catalog sync is disabled in OpenBots.
- `test/models.test.ts:395` uses the default models URL when the configured URL is empty — Remote models.opencode.ai catalog sync is disabled in OpenBots.
- `test/models.test.ts:406` get() is single-flight under concurrent calls — Remote models.opencode.ai catalog sync is disabled in OpenBots.
- `test/models.test.ts:442` refresh(true) fetches via HttpClient and updates the cache — expect(received).toEqual(expected)&#10;&#10;  [&#10;    {&#10;      "environment": [&#10;-       "BETA_API_KEY",&#10;+       "ACME_API_KEY",&#10;      ],&#10;  …
- `test/models.test.ts:486` refresh(false) fetches when the KV entry is stale — test timed out
- `test/models.test.ts:523` refresh publishes Refreshed globally across locations — test timed out
- `test/models.test.ts:566` refresh(false) stays quiet when the fetched body matches the cached digest — expect(received).toBe(expected)&#10;&#10;Expected: 1&#10;Received: 0&#10;
- `test/models.test.ts:601` refresh(false) republishes once for legacy cache entries without a digest — test timed out
- `test/models.test.ts:632` refresh swallows HTTP errors and leaves cache intact — expect(received).toBeGreaterThanOrEqual(expected)&#10;&#10;Expected: >= 1&#10;Received: 0&#10;
- `test/node-assets.test.ts:6` collects each SEA asset key once — ENOENT: no such file or directory, stat 'D:\app\proj\opencode-dev\packages\ui\src\assets\audio\bip-bop-03.mp3'
- `test/plugin/provider-chatgpt.test.ts:395` registers a new ChatGPT agent on first sign-in with a loopback callback — expect(received).toMatchObject(expected)&#10;&#10;  {&#10;-   "agent_name_hint": "OpenCode",&#10;+   "agent_name_hint": "OpenBots Editor",&#10;    "client_id": …
- `test/plugin/provider-opencode.test.ts:1702` closes a rejected hosted search response without waiting for its body — Timed out waiting for value
- `test/plugin/supervisor.test.ts:206` keeps policy enforcement and the Console connection through plugin removals: * — expect(received).toBe(expected)&#10;&#10;Expected: "active"&#10;Received: undefined&#10;
- `test/plugin/supervisor.test.ts:206` keeps policy enforcement and the Console connection through plugin removals: opencode.config.policy,opencode.provider.opencode,opencode.config.agent — expect(received).toBe(expected)&#10;&#10;Expected: "active"&#10;Received: undefined&#10;
- `test/promise.test.ts:4` exposes every standard HTTP API group — expect(received).toEqual(expected)&#10;&#10;  [&#10;    "server",&#10;    "location",&#10;    "agent",&#10;    "plugin",&#10;    "session",&#10;    "message",&#…
- `test/ripgrep.test.ts:90` glob honors hidden=false before limit=1 — ripgrep rg.exe was not found in a packaged resource, on PATH, or in the verified cache at C:\Users\Vineeth\AppData\Local\Temp\oc-H9WuQP\.cache\opencode\bin\ripg…
- `test/ripgrep.test.ts:90` glob honors hidden=false before limit=10 — ripgrep rg.exe was not found in a packaged resource, on PATH, or in the verified cache at C:\Users\Vineeth\AppData\Local\Temp\oc-H9WuQP\.cache\opencode\bin\ripg…
- `test/ripgrep.test.ts:90` glob honors hidden=true before limit=10 — ripgrep rg.exe was not found in a packaged resource, on PATH, or in the verified cache at C:\Users\Vineeth\AppData\Local\Temp\oc-H9WuQP\.cache\opencode\bin\ripg…
- `test/ripgrep.test.ts:90` glob honors hidden=undefined before limit=1 — ripgrep rg.exe was not found in a packaged resource, on PATH, or in the verified cache at C:\Users\Vineeth\AppData\Local\Temp\oc-H9WuQP\.cache\opencode\bin\ripg…
- `test/ripgrep.test.ts:90` glob honors hidden=undefined before limit=10 — ripgrep rg.exe was not found in a packaged resource, on PATH, or in the verified cache at C:\Users\Vineeth\AppData\Local\Temp\oc-H9WuQP\.cache\opencode\bin\ripg…
- `test/ripgrep.test.ts:118` globs files as an array — ripgrep rg.exe was not found in a packaged resource, on PATH, or in the verified cache at C:\Users\Vineeth\AppData\Local\Temp\oc-H9WuQP\.cache\opencode\bin\ripg…
- `test/ripgrep.test.ts:134` greps files with include filtering — ripgrep rg.exe was not found in a packaged resource, on PATH, or in the verified cache at C:\Users\Vineeth\AppData\Local\Temp\oc-H9WuQP\.cache\opencode\bin\ripg…
- `test/ripgrep.test.ts:158` keeps ignored files out of catch-all find results — ripgrep rg.exe was not found in a packaged resource, on PATH, or in the verified cache at C:\Users\Vineeth\AppData\Local\Temp\oc-H9WuQP\.cache\opencode\bin\ripg…
- `test/ripgrep.test.ts:179` never includes git metadata — ripgrep rg.exe was not found in a packaged resource, on PATH, or in the verified cache at C:\Users\Vineeth\AppData\Local\Temp\oc-H9WuQP\.cache\opencode\bin\ripg…
- `test/ripgrep.test.ts:211` excludes protected directory trees from catch-all find results — ripgrep rg.exe was not found in a packaged resource, on PATH, or in the verified cache at C:\Users\Vineeth\AppData\Local\Temp\oc-H9WuQP\.cache\opencode\bin\ripg…
- `test/ripgrep.test.ts:235` returns a bounded preview for matches on oversized lines — ripgrep rg.exe was not found in a packaged resource, on PATH, or in the verified cache at C:\Users\Vineeth\AppData\Local\Temp\oc-H9WuQP\.cache\opencode\bin\ripg…
- `test/ripgrep.test.ts:270` cancels a search that is still running — test timed out
- `test/ripgrep.test.ts:317` cancels while results are streaming to the caller — test timed out
- `test/ripgrep.test.ts:355` cancels one of two concurrent searches — test timed out
- `test/ripgrep.test.ts:411` cancels repeatedly with one service instance — test timed out
- `test/ripgrep.test.ts:456` completes a fresh search after a cancellation — test timed out
- `test/ripgrep.test.ts:490` releases children acquired during startup and cut short by the limit — test timed out
- `test/ripgrep.test.ts:525` completes normal searches and reaps their children — ripgrep rg.exe was not found in a packaged resource, on PATH, or in the verified cache at C:\Users\Vineeth\AppData\Local\Temp\oc-H9WuQP\.cache\opencode\bin\ripg…
- `test/ripgrep.test.ts:541` leaves no unhandled rejection after a cancellation — test timed out
- `test/tool-search.test.ts:72` glob honors hidden=false before limit=1 — expect(received).toBe(expected)&#10;&#10;Expected: "completed"&#10;Received: "error"&#10;
- `test/tool-search.test.ts:72` glob honors hidden=false before limit=10 — expect(received).toBe(expected)&#10;&#10;Expected: "completed"&#10;Received: "error"&#10;
- `test/tool-search.test.ts:72` glob honors hidden=true before limit=10 — expect(received).toBe(expected)&#10;&#10;Expected: "completed"&#10;Received: "error"&#10;
- `test/tool-search.test.ts:72` glob honors hidden=undefined before limit=1 — expect(received).toBe(expected)&#10;&#10;Expected: "completed"&#10;Received: "error"&#10;
- `test/tool-search.test.ts:72` glob honors hidden=undefined before limit=10 — expect(received).toBe(expected)&#10;&#10;Expected: "completed"&#10;Received: "error"&#10;
- `test/tool-search.test.ts:109` bounds omitted glob and grep limits — expect(received).toEqual(expected)&#10;&#10;- {&#10;-   "count": 100,&#10;-   "truncated": true,&#10;- }&#10;+ undefined&#10;&#10;- Expected  - 4&#10;+ Received…
- `test/tool-search.test.ts:167` handles explicit grep file and directory paths — expect(received).toMatchObject(expected)&#10;&#10;  {&#10;-   "metadata": {&#10;-     "matches": 1,&#10;-     "truncated": false,&#10;+   "error": {&#10;+     "…
- `test/tool-search.test.ts:207` reports no grep matches — expect(received).toMatchObject(expected)&#10;&#10;  {&#10;-   "content": [&#10;-     {&#10;-       "text": "No matches found",&#10;-       "type": "text",&#10;-…
- `test/tool-search.test.ts:227` reports invalid grep regex details — expect(received).toMatchObject(expected)&#10;&#10;  {&#10;    "error": {&#10;-     "type": "tool.execution",&#10;+     "message": "ripgrep rg.exe was not found …
- `test/tool-search.test.ts:247` requires external_directory approval for external grep files and directories — expect(received).toBe(expected)&#10;&#10;Expected: "completed"&#10;Received: "error"&#10;
- `test/tool-search.test.ts:336` requires external_directory approval for an explicit external glob path — expect(received).toBe(expected)&#10;&#10;Expected: "completed"&#10;Received: "error"&#10;
- `test/updater-install.test.ts:151` npm installs the explicit V2 package version without a leading v — OpenCode update service is disconnected in OpenBots standalone mode.
- `test/updater-install.test.ts:151` pnpm installs the explicit V2 package version without a leading v — OpenCode update service is disconnected in OpenBots standalone mode.
- `test/updater-install.test.ts:151` vp installs the explicit V2 package version without a leading v — OpenCode update service is disconnected in OpenBots standalone mode.
- `test/updater-install.test.ts:151` yarn installs the explicit V2 package version without a leading v — OpenCode update service is disconnected in OpenBots standalone mode.
- `test/updater-install.test.ts:160` vp force-installs a renamed V2 package that replaces the existing binary owner — OpenCode update service is disconnected in OpenBots standalone mode.
- `test/updater-install.test.ts:168` vp removes the package from its managed global store — Expected vp removal command
- `test/updater-install.test.ts:179` bun isolates and removes its install cache after exit 0 — expect(received).toStartWith(expected)&#10;&#10;Expected to start with: "C:\\Users\\Vineeth\\AppData\\Local\\Temp\\opencode-updater-dMXVZx\\cache\\update-"&#10;…
- `test/updater-install.test.ts:179` bun isolates and removes its install cache after exit 1 — expect(received).toStartWith(expected)&#10;&#10;Expected to start with: "C:\\Users\\Vineeth\\AppData\\Local\\Temp\\opencode-updater-Mt5ErN\\cache\\update-"&#10;…
- `test/updater-install.test.ts:199` bun ignores install cache cleanup failures — OpenCode update service is disconnected in OpenBots standalone mode.
- `test/updater-install.test.ts:207` curl uses the V2 installer and cleans its directory: download — expect(received).toStartWith(expected)&#10;&#10;Expected to start with: "C:\\Users\\Vineeth\\AppData\\Local\\Temp\\opencode-updater-fWQEZM\\cache\\update-"&#10;…
- `test/updater-install.test.ts:207` curl uses the V2 installer and cleans its directory: install — expect(received).toStartWith(expected)&#10;&#10;Expected to start with: "C:\\Users\\Vineeth\\AppData\\Local\\Temp\\opencode-updater-Lx4hnt\\cache\\update-"&#10;…
- `test/updater-install.test.ts:207` curl uses the V2 installer and cleans its directory: success — expect(received).toStartWith(expected)&#10;&#10;Expected to start with: "C:\\Users\\Vineeth\\AppData\\Local\\Temp\\opencode-updater-92MZN5\\cache\\update-"&#10;…
- `test/updater-install.test.ts:253` install failures expose stderr and process errors do not report success — expect(received).toBe(expected)&#10;&#10;Expected: "registry denied access"&#10;Received: "OpenCode update service is disconnected in OpenBots standalone mode."…
- `test/updater-install.test.ts:266` method detection identifies an unknown installation using the V2 package — expect(received).toEqual(expected)&#10;&#10;- [&#10;-   [&#10;-     "npm",&#10;-     "list",&#10;-     "-g",&#10;-     "--depth=0",&#10;-     "@openbots/cli",&#…
- `test/updater-install.test.ts:266` method detection identifies bun using the V2 package — expect(received).toBe(expected)&#10;&#10;Expected: "bun"&#10;Received: undefined&#10;
- `test/updater-install.test.ts:266` method detection identifies npm using the V2 package — expect(received).toBe(expected)&#10;&#10;Expected: "npm"&#10;Received: undefined&#10;
- `test/updater-install.test.ts:266` method detection identifies pnpm using the V2 package — expect(received).toBe(expected)&#10;&#10;Expected: "pnpm"&#10;Received: undefined&#10;
- `test/updater-install.test.ts:266` method detection identifies vp using the V2 package — expect(received).toBe(expected)&#10;&#10;Expected: "vp"&#10;Received: undefined&#10;
- `test/updater-install.test.ts:266` method detection identifies yarn using the V2 package — expect(received).toBe(expected)&#10;&#10;Expected: "yarn"&#10;Received: undefined&#10;
- `test/updater-install.test.ts:291` method detection tolerates unavailable package managers — expect(received).toBe(expected)&#10;&#10;Expected: "yarn"&#10;Received: undefined&#10;
- `test/updater-install.test.ts:312` Homebrew Core installs check and upgrade the Core formula — OpenCode update service is disconnected in OpenBots standalone mode.
- `test/updater-install.test.ts:328` Homebrew tap installs of opencode-beta use the published tap formula — OpenCode update service is disconnected in OpenBots standalone mode.
- `test/updater-install.test.ts:328` Homebrew tap installs of opencode-v2 use the published tap formula — OpenCode update service is disconnected in OpenBots standalone mode.
- `test/updater-install.test.ts:414` windows keeps a second link to the running binary in the cache while the installer runs — OpenCode update service is disconnected in OpenBots standalone mode.
- `test/updater-install.test.ts:438` windows releases the link when the installer fails — expect(received).toBe(expected)&#10;&#10;Expected: "registry denied access"&#10;Received: "OpenCode update service is disconnected in OpenBots standalone mode."…
- `test/updater-install.test.ts:453` windows keeps the uninstall link in the temporary directory, not the removed cache — Expected bun removal command
- `test/updater-install.test.ts:471` windows links the curl binary before the installer replaces it — OpenCode update service is disconnected in OpenBots standalone mode.
- `test/updater-install.test.ts:524` windows leaves a source checkout's runtime alone — OpenCode update service is disconnected in OpenBots standalone mode.
- `test/updater-install.test.ts:550` Node distribution honors the compile-time CLI name — &#10;test\updater-install.test.ts:&#10;578 |         (command) => ({&#10;579 |           stdout: Buffer.from(command.command === "npm" ? "@openbots/cli-node@2.3…

## Known failures

None.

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
