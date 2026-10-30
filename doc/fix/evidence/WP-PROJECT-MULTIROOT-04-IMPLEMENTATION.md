# WP-PROJECT-MULTIROOT-04 — Workspace Synchronization, Recovery & End-to-End Validation

**Verdict: PARTIAL.** The security gate from §2 still holds — ISO-3 Phase 02B/02C do not exist, so
no filesystem, agent, shell or MCP access was widened. Within that limit this phase closed the one
genuine lifecycle gap: **a project's folders had no availability state and no way to reconnect a
folder that moved or came back.** That work is metadata and UI only.

## 1. Repository state

| Item | Value |
| --- | --- |
| Branch | `main` |
| HEAD | `de084ea chnages` |
| Modified before this phase | `packages/core/test/project-folders.test.ts` (Phase 02), three evidence docs from Phases 01–03 |
| Concurrent edits | the `@opentunnel` removal in `packages/cli` (see §11) — untouched here |

No reset, stash, clean, commit, push or branch switch. Nothing owned by another phase or thread was
modified.

## 2. Prerequisite verification (§2)

| Requirement | Status | Basis |
| --- | --- | --- |
| WP-PROJECT-MULTIROOT-01 | PASS | persistence + removal-on-disk tests |
| WP-PROJECT-MULTIROOT-02 | PASS | agent context, discovery, search, read/write split |
| WP-PROJECT-MULTIROOT-03 | **BLOCKED** | §2 gate held; no execution change |
| WP-17 ISO-3 remediation | **BLOCKED** | only 02A exists; no session/project ownership check |
| Filesystem containment | PASS | `FileAccess.resolve` against stored roots; escape cases |
| Persistence/recovery | PASS | `project_v2.roots` + `default_root`, reopened-database test |

Because ISO-3 is incomplete, this phase stayed inside §2's allowance: *"implement only
independently safe UI or metadata changes."* Availability state is observation, and reconnection is
the same association edit the dialog already performed — neither adds reach.

## 3. Files changed

| File | Change |
| --- | --- |
| `packages/app/src/settings/workspaces/folder-availability.ts` | new — server-backed availability probe |
| `packages/app/src/settings/workspaces/project-folders.ts` | availability state, `checkOf`, `refreshChecks`, `reconnect` |
| `packages/app/src/settings/workspaces/project-folders-view.tsx` | warning label, `data-availability`, Reconnect action |
| `packages/app/src/settings/workspaces/project.tsx` | labels + reconnect handler wiring |
| `packages/app/src/settings/workspaces/project-model.ts` | probe from the server, refresh after load |
| `packages/app/src/settings/workspaces/project-folder-missing.tsx` | icon name fix (see §5) |
| `packages/app/src/settings/workspaces/project.css` | `.project-folders-warning` |
| `packages/app/src/project-first/sidebar.tsx` | dialog probes, warnings, reconnect |
| `packages/app/src/runtime/i18n/en.ts` | `folderUnavailable`, `reconnect` |
| `packages/app/src/settings/workspaces/project-folders.test.ts` | 6 new cases |
| `packages/app/test-browser/project-folders-view.test.tsx` | 1 new case, labels, passthrough |
| `packages/core/test/project-folders.test.ts` | untouched by this phase (Phase 02 case) |

No production access rule, route, schema, permission or protocol file was modified.

## 4. Folder lifecycle (§4)

The lifecycle needed no new service. It is already a derivation over stored rows:

```
project_v2.roots (stored, ordered)  ──►  ProjectRoots.forSession(session)
        │                                        │
        └── default_root ── primary folder       └── FileAccess.resolve(path, context)
                                                     → target.root = owning folder
```

Nothing about availability is persisted. A missing folder is still associated, still listed, and
still owned by the project; only its indicator changes. Startup loads metadata and does **not** scan
or probe: the probe runs when a folder-editing surface opens.

## 5. Folder availability (§5)

States exposed to the UI: `available`, `missing`, `unavailable`, or *unknown* when no probe has
answered (no badge is rendered for unknown — the UI never guesses).

The probe is `packages/app/src/settings/workspaces/folder-availability.ts`, built on the existing
`fs.list` route because it is the only cheap reachable call that answers "can this directory be
read". Its entries are discarded; no file contents enter the editor.

Two limits are stated rather than hidden:

1. **The server collapses missing and denied.** `packages/server/src/handlers/fs.ts` maps *every*
   listing failure to `FileNotFoundError`, so a permission-denied folder and a deleted folder are
   indistinguishable from the client. The badge therefore reads "Folder unavailable" — true for both
   — and `unavailable` is reserved for transport/location failures. Distinguishing them would need a
   route change, which this phase did not make.
2. **Probes are anchored to the project location.** The dialog passes `location.directory` = the
   project's first root and the probed path as an absolute `path`, so probing never boots a location
   for a folder the project does not own. If that anchor is itself gone, every folder reports
   unavailable instead of a guess.

Also fixed: `project-folder-missing.tsx` asked for `Icon name="warning"`, which is not in the icon
catalog, so the missing-workspace banner silently rendered the fallback `plus` glyph. It now uses
`outline-hexagonal-warning`, the same symbol as the new per-folder badge.

## 6. Reconnection (§6)

`reconnect(directory, chosen)` in the draft model, and the matching handler in the sidebar dialog:

- opens the existing native directory picker;
- rejects a relative path (`invalid`) and a path already associated with another row (`duplicate`);
- replaces the path **in place**, preserving row order;
- carries the primary marker with the row, so a reconnected primary stays primary;
- keeps the change pending until Save Changes — nothing is persisted by reconnecting;
- drops the stale availability answer for the old path, so a "Folder unavailable" badge cannot linger
  next to a freshly chosen folder.

The old directory is never renamed, deleted or rewritten. Conversation history is not touched: it
belongs to the project, not to a folder.

## 7. Watcher lifecycle (§8)

There is **no watcher for project source folders**. `packages/core/src/filesystem/watcher.ts`
(parcel/watcher with an `fs.watch` fallback) is subscribed only by config, instruction, skill and
plugin-source modules — configuration files, not project roots. Consequently:

- nothing registers a watcher per root, so duplicates, drive disconnection handling and shutdown
  release do not apply to project folders;
- a removed folder cannot leave a stale watcher behind;
- the editor has no filesystem-driven refresh of folder contents to invalidate.

That also means the "file explorer / indexing" capability promised by §11 of the earlier phase still
does not exist here; it remains a separate dependency, not something this phase could regress.

## 8. Cache invalidation (§12)

- `ProjectRoots.forSession` has **no cache**: it reads the session row, then the project row, on every
  call. A removed root therefore disappears on the next call (Phase 01 case 14).
- The agent prompt is rebuilt from the stored row on every step, so a stale snapshot cannot outlive a
  save.
- The only cache this phase added is the UI's own availability map. It is keyed by folder, dropped
  when the draft changes mid-flight (`refreshChecks` compares a snapshot and discards a mismatched
  answer), and recomputed after a successful save because the server may canonicalise paths.
- Search results are never an authorization source — each tool re-resolves roots from stored state.

## 9. Project switching (§9)

Unchanged and already exercised: Phase 02 case 29 seeds two projects with one session each and
asserts disjoint folder sets in both directions, stable on repeat. The availability work adds no
cross-project state: the dialog's checks live in that dialog's scope and are discarded on close, and
a probe in flight for a previous dialog is ignored via a run counter.

## 10. Conversation restoration (§10)

Restoration was already storage-driven and is untouched: sessions keep `project_v2_id` and their own
location; a folder's absence changes no row. A missing folder is never recreated and sessions are
never moved. The new badge is the only surface that reports the condition, and it is read-only.

## 11. Security results

- No new route, protocol field, permission rule or schema. `fs.list` already existed and already
  accepted absolute paths.
- The probe reads no file contents and writes nothing; a failed probe has no side effect.
- Reconnection is a draft mutation validated the same way `add` is (absolute path, duplicate check,
  editable + not-saving guards) and persisted only through the existing `projectV2.update` call.
- Availability is **not** authorization: `FileAccess` still decides access from stored roots, so a
  folder shown as `available` grants nothing and one shown `missing` loses nothing.
- Nothing was done about the standing blocker: a caller holding the owner credential still reaches
  any session, and therefore its project, because ISO-3 02B is missing.

## 12. Performance

- Probes: one directory listing per folder, in parallel, once per opened dialog. No startup probe, no
  recursive scan, no index, no new dependency.
- Cost is proportional to the number of entries in each root's top level; a very large directory makes
  its own probe slower. A dedicated stat-style route would remove that, and is the natural follow-up.
- 4 GB target: **NOT VERIFIED.** No measurement was taken, and none is claimed.

## 13. Verification

All commands run from `packages/app` unless noted; exit status preserved with `pipefail`.

| Check | Command | Result |
| --- | --- | --- |
| Folder + sidebar unit tests | `bun test --conditions=solid --isolate --preload ../openbots/ui/test/solid-jsx.ts --preload ./happydom.ts src/settings/workspaces src/project-first` | **53 pass / 0 fail**, 134 assertions, exit 0 |
| Edit Project view (DOM) | `bun test --conditions=browser --isolate --preload ../openbots/ui/test/solid-jsx.ts --preload ./happydom.ts ./test-browser/project-folders-view.test.tsx` | **11 pass / 0 fail**, 41 assertions, exit 0 |
| Typecheck (app) | `bun typecheck` | no errors in **1,641 files**, exit 0 |
| Lint (changed files) | `bunx oxlint <10 changed files>` (repo root) | **0 errors**; `require-readable-spacing` warnings only, in the same dense style as the surrounding file |
| Full repo check | `bun run check` (repo root) | **FAIL**, unrelated: `@openbots/cli#typecheck` — `Cannot find module '@opentunnel/client/effect'` and Effect type errors in `packages/cli/test/*`. 33/34 turbo tasks succeeded; `@openbots/app#typecheck` passed. The cli package is unmodified here and this matches the in-progress `@opentunnel` removal (`2c90427`). |

New tests cover: per-folder reported state and order; an answer discarded when the draft changed
while probing; reconnect preserving position and primary status; reconnect refusing a duplicate; a
re-check after save; a surface with no probe rendering no badge; and a DOM case where an unreachable
row shows the label plus Reconnect while a reachable row stays quiet.

## 14. Remaining blockers

1. **ISO-3 Phase 02B** — no server-side session/project ownership; every execution-level gap in
   Phase 03 traces back to this.
2. **No revocation of in-flight work** — removing a folder denies the next call; a running tool call
   keeps the authority it started with.
3. **Availability cannot distinguish missing from denied** without a route change.
4. **Probe cost** scales with the target directory's top-level entry count.
5. **Electron runtime and macOS** — NOT VERIFIED. Verification here is unit plus DOM-level; no
   packaged application was launched.

## 15. Final report

- IMPLEMENTATION: **PARTIAL** (safe subset complete; access-related work still gated)
- PHASE 01: **PASS**
- PHASE 02: **PASS**
- PHASE 03: **BLOCKED**
- ISO-3 AUTHORIZATION: **BLOCKED**
- MULTI-ROOT PERSISTENCE: **PASS**
- FOLDER AVAILABILITY: **PASS** (with the missing/denied caveat above)
- FOLDER RECONNECTION: **PASS** (unit + DOM; native picker itself not exercised)
- FOLDER REMOVAL REVOCATION: **PASS** for new operations (Phase 01 case 14)
- WATCHER LIFECYCLE: **NOT APPLICABLE** — no project-root watcher exists to manage
- CACHE INVALIDATION: **PASS**
- PROJECT SWITCHING: **PASS** (Phase 02 case 29)
- CONVERSATION RESTORATION: **PASS** (storage-driven, unchanged)
- ACTIVE OPERATION CANCELLATION: **FAIL / BLOCKED** — no revocation-triggered cancellation
- LIGHT/DARK THEMES: **PASS** — badge uses `--v2-state-fg-warning`, themed in both default schemes; not visually inspected
- ELECTRON RUNTIME: **NOT VERIFIED**
- FOCUSED TESTS: **64 passed / 0 failed** (53 unit + 11 DOM)
- TYPECHECK: **PASS**
- LINT: **PASS** (0 errors)
- FILES CHANGED: the table in §3, plus this document
- REMAINING BLOCKERS: items 1–5 above
- ISO-3 STATUS: **OPEN**
- WP-17A RELEASE STATUS: **NOT READY**

**Stopped here.** No further work package was started.
