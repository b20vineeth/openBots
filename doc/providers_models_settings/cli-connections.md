# Provider connections, CLI detection, and model discovery

Completion report for the AI Providers redesign: explicit authentication-method choice, detected CLI
providers, a per-connection model browser, and persisted model selection.

This build **connects** provider CLIs for sign-in status and model *catalog* browsing. It does not
route chat execution through a CLI; API/OAuth execution is unchanged.

## Dependency map

```
@openbots/schema/cli   (new)  states, info, auth, login, models, login attempts
        │
        ├── @openbots/core/cli      (new)  adapters, PATH resolution, probes, login processes
        │         │
        │         └── @openbots/server/handlers/cli.ts  (new)
        │                     ▲
        └── @openbots/protocol/groups/cli.ts (new) ─────┘   /api/cli …
                      │
                      └── generated client (`bun run generate` from `packages/client`)
                                  │
@openbots/app ────────────────────┴── providers/cli/{state,presentation,selection,dialog,models,section}
                                       providers/models/browser.tsx
                                       settings/providers/{providers,connect-menu}.tsx
```

No runtime edge points the wrong way: Schema has no imports from Core/Protocol/Server; Client runtime
code uses only generated Protocol types; Core owns process control, the Server owns HTTP, and the
renderer never spawns a process or reads credential files.

## Stage A — provider cards and authentication choice

`packages/app/src/settings/providers/providers.tsx`, `connect-menu.tsx`

- Disconnected card: icon, name, description, and a **Connect** split button with a chevron.
- The menu offers only what the integration exposes: `Connect with CLI` (only when an adapter exists
  for that provider), `Connect with API Key`, and `Connect with account` for each advertised `oauth`
  method. A provider with no methods falls back to the existing single Connect action, so
  unsupported methods never appear as choices.
- Connected API/OAuth card: `check-circle-2` "Connected" indicator, `layers` **View Models**, and the
  existing account menu (`settings-2`) which already handles manage/rename/disconnect. Both icon
  buttons carry `aria-label` and a `Tooltip`, so they work for pointer, keyboard, and screen reader.
- No navigation, tab, or project-header changes were introduced.

## Stage B — CLI detection and authentication adapters

`packages/core/src/cli.ts`, `packages/schema/src/cli.ts`, `packages/server/src/handlers/cli.ts`

Fixed adapter set (`codex`, `claude`, `gemini`, `copilot`). A client can only name one of these IDs;
executable names and arguments come from the adapter table, never from request data.

| CLI | Provider | Executable | Version probe | Auth-status probe | Login |
| --- | --- | --- | --- | --- | --- |
| OpenAI Codex CLI | `openai` | `codex` | `--version` | `login status` | `login --device-auth`, verified by re-probing |
| Anthropic Claude Code | `anthropic` | `claude` | `--version` | `auth status` (JSON `authMethod`) | `auth login`, verified by re-probing |
| Google Gemini CLI | `google` | `gemini` | `--version` | none documented | terminal only (`gemini`), cannot verify |
| GitHub Copilot CLI | `github-copilot` | `copilot` | `version` | none documented | `login --device-code`, cannot verify |

Detection and probing rules:

- Executables resolve by scanning `PATH`/`PATHEXT` for a bare name. Paths, `..`, and shell metacharacters
  are rejected, and nothing is ever executed through a shell.
- Version and auth probes run in parallel with a 4s timeout and 8 KB output caps; a probe that cannot
  run reports `error` rather than "signed out".
- Login runs as a child process with `stdin: ignore`, a 10-minute timeout, and an 8 KB combined-output
  cap. Success is established by re-running the CLI's own documented auth-status command. Without such
  a command the attempt finishes as **unverified** and the UI says so.
- Attempts live in an in-process map with a generation-scoped `Scope`. Cancel closes the scope, which
  terminates the child process. Pending attempts expire after 10 minutes; finished ones are retained
  for 1 minute; a scrub runs every 30 seconds.
- Output is never returned raw: `redact` strips ANSI escapes, control characters, and token-shaped
  values, and `safeUrl` drops credential-shaped query parameters (`code`, `token`, `access_token`,
  `secret`, …) from a device-flow URL before it reaches the renderer.
- Nothing reads `~/.codex`, `~/.claude`, Copilot, or Gemini credential files, and no browser session
  cookie is reused.

### Connection states

`not_installed`, `not_authenticated`, `connecting` (renderer-only while an attempt is pending),
`connected`, `expired`, `error`, `unsupported_version`, `unverified`.

The schema has no boolean shortcut; precedence lives in `connectionStatus` so a missing executable,
an unsupported subcommand, an expired session, and a failed probe stay distinct.

## Stage C — model discovery

`packages/app/src/providers/cli/models.tsx`, `packages/app/src/providers/models/browser.tsx`

- **Connected API/OAuth providers** reuse the existing live catalog (`/api/provider` + `/api/model`).
  The browser is scoped to the provider, refreshes both catalogs on open and on Refresh, and shows
  model name, ID, context window, capabilities, default indicator, and the active selection. Selecting
  writes through the existing `useModels` store (`setVisibility` + recent), i.e. the same persistence
  chat execution already reads. No static list is fabricated.
- **CLI providers** call `/api/cli/:id/models`. Every entry is `connection: "cli"`,
  `availability: "unverified"`, `source: "catalog"` with a catalog version and source URL, because none
  of the four vendors documents a machine-readable model list. The dialog shows a persistent
  "Unverified catalog" badge and a note explaining that account-level availability was not verified.
- Search (name/ID/provider) and capability chips (text, reasoning, vision, tool calling, structured
  output) filter both browsers. Chips only appear for capabilities actually present in the data, and
  context windows/capabilities stay blank when the source does not report them.
- Both browsers expose Refresh, loading, error, and empty states. CLI Refresh re-issues the request;
  API Refresh re-syncs the provider and model catalogs.

## Stage D — selection and persistence

- CLI selection: `providers/cli/selection.ts` — a client-global persisted record
  (`cli-model-selection.v1`) keyed by CLI ID. It records a preference only, which is why it does not
  feed session execution.
- API selection: unchanged existing path (`useModels` recent/visibility), so chat keeps resolving the
  same model. CLI-backed execution is deliberately not wired into that path.

## Stage E — integration points touched

- `packages/protocol/src/api.ts`, `client.ts`, `openapi.json` and `packages/client/src/**/generated/*`
  regenerated with `bun run generate` after the group landed.
- `packages/server/src/handlers.ts`, `routes.ts`, `api.ts` register `server.cli`.
- `packages/openbots/ui/src/icons/icon/additional-icons.ts` adds `plug`, `key-round`, `layers`,
  `settings-2`, `check-circle-2`, `alert-circle`, `refresh-cw` (`terminal` already existed).
- `packages/app/src/runtime/i18n/en.ts` gains the CLI and browser strings; styling lives in
  `packages/app/src/providers/cli/cli.css` and uses only `--ob-*` tokens, so light and dark follow the
  theme without component-level color forks.

### HTTP surface

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/cli?refresh=1` | Detect CLIs, versions, auth status |
| POST | `/api/cli/:cliID/login` | Start the documented login process |
| GET | `/api/cli/:cliID/login/:attemptID` | Poll an attempt |
| DELETE | `/api/cli/:cliID/login/:attemptID` | Cancel an attempt |
| GET | `/api/cli/:cliID/models` | Catalog for that CLI |

CLI routes are host-scoped (no `Location` query): they describe the machine running the server, and
no endpoint accepts a path, command, or environment value.

## Verification actually run

| Command | Result |
| --- | --- |
| `bun test test/cli.test.ts` (`packages/core`) | **10 pass** — version parsing, status precedence, redaction, `safeUrl`, PATH-only executable resolution |
| `bun test test/cli.test.ts` (`packages/server`) | **1 pass, 36 assertions** — list shape/order/statuses, no credential keys anywhere in the JSON, unverified catalog entries, unsupported Gemini login rejected (400), unknown CLI rejected (400) |
| `bun test --conditions=solid src/providers/cli/presentation.test.ts` (`packages/app`) | **4 pass** — search/capability filtering, status tone/icon mapping, absent context windows |
| `bun test test/models.test.ts test/provider.test.ts` (`packages/core`) | 14 pass, 10 fail — failures are the pre-existing "Remote models.opencode.ai catalog sync is disabled in OpenBots" guard, unrelated to this change |
| `bun run typecheck` (`app`, `core`, `protocol`, `client`, `server`) | Clean for `app`, `core`, `protocol`, `client`; `server` reports 67 errors, all in `test/*.test.ts` |
| `bun run build` (`packages/app`) | Exit 0 |
| `bun run check` (root) | Fails only on `@openbots/server#typecheck` with those same 67 test-file errors |

About the server test-file errors: they are the repository's existing `it.live(() => Effect.gen(...))`
signature mismatch under `bun check` and appear identically in files this change never touched
(`test/fetch.test.ts`, `test/config.test.ts`, `test/fs.test.ts`, …). They are not caused by the CLI
work, and the focused CLI test still passes at runtime.

### Not automated here

There is no DOM/component test harness in `packages/app`, and the four vendor CLIs are not installed
in this environment. So the following are implemented and type-checked but not exercised by a test:

- menu opening, hover tooltips, and screen-reader labels;
- a real CLI sign-in (Codex device flow, Claude browser flow, Copilot device code) and its status
  transition to Connected;
- mid-login cancellation against a live child process;
- an expired-session transition;
- Electron/browser visual checks in light and dark themes and narrow widths.

## Unsupported capabilities (explicit)

1. **Gemini authentication cannot be verified.** Google documents no non-interactive auth-status
   command, and OpenBots will not read `~/.gemini` credentials, so the row stays `unverified` and the
   dialog only offers terminal guidance. Because View Models is gated on `connected`, Gemini's catalog
   is not reachable in the UI. This is deliberate: a catalog is not account availability.
2. **GitHub Copilot authentication cannot be verified** for the same reason. Copilot also documents no
   machine-readable model list, so its catalog is empty and the browser explains that.
3. **No CLI model execution.** Modes, streaming, tool calling, cancellation, and session behavior still
   run through the API/OAuth providers. A CLI model selection is a stored preference; nothing claims it
   will be used for chat. Consequently "validate the selected model before execution" is enforced by the
   existing model resolver for API models and is not yet applicable to CLI models.
4. **No CLI sign-out.** OpenBots displays and verifies a CLI session but does not revoke a vendor
   credential; disconnecting an API provider still works through the existing account menu.
5. **Version support is capability-based, not semver-based.** A build is reported
   `unsupported_version` only when its documented subcommand is unrecognized. Vendors do not publish a
   stable minimum version for these commands, so no numeric allowlist is invented.
6. **Codex version parsing is best-effort** (`--version` is not documented); unknown output means an
   unknown version, not an unsupported CLI.
7. **Structured-output capability** is never populated, because no adapter's documented source reports
   it; the chip therefore does not appear for catalog models.
8. **One catalog entry per provider at most.** Codex and Gemini catalogs list only the identifiers their
   docs use in examples; they are not exhaustive product lineups and are labeled as unverified.

## Trying it

1. Start the server/desktop app, open **Settings → Providers**.
2. The **Local CLI providers** section lists all four adapters; a missing executable shows
   `Not installed` with install guidance behind **Learn more**.
3. With a CLI installed, choose **Connect → Connect with CLI** on the provider card or open the row.
   Complete the vendor sign-in, leave the dialog open, and the attempt re-probes the documented status
   command.
4. On `Connected`, use `layers` (or the dialog button) to browse the catalog; select a model to persist
   the preference.
5. API connections are unchanged: key/OAuth connect, model browsing, account management, and disconnect
   all use the pre-existing flows.
