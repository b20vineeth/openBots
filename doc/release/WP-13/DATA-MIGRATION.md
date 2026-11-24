# Data migration

## Existing migration layers

| Layer | Implementation | Properties |
| --- | --- | --- |
| Desktop profile directory | `packages/desktop/src/main/lifecycle/profile-migration.ts` | Copies app-state entries to the new identity, leaves the legacy directory untouched, stages each entry, writes a `profile-migration.json` marker, resumes an interrupted copy, never overwrites an in-use destination |
| Desktop SQLite journal | `packages/desktop/src/main/storage/migration.ts` + `migration.gen.ts` | Ordered statement batches, one transaction, `migration(id, time_completed)` history, rolls back on failure, adopts pre-journal drafts tables |
| Project/session data | Core/server SQLite migrations | Run by the backend on open; not re-implemented by WP-13 |
| Legacy `.dat` state | `packages/desktop/src/main/storage/legacy.ts` | Imported into the current state store |

The profile migration currently maps `ai.openbots.desktop.dev` → `ai.openbot.desktop.dev` and the beta equivalent.
Production `com.openbots.editor` has no predecessor.

## WP-13 identity target

WP-13 requires `ai.openbots.desktop` / `.dev` / `.beta`. The shipped identities are `ai.openbot.desktop.*` and
`com.openbots.editor`. Applying the target is a second identity migration, not a rename:

- the Electron `userData` directory is derived from the app ID;
- installer/uninstall registration and single-instance locking use it;
- existing users have data under the current IDs;
- the earlier migration already used `ai.openbots.desktop.*` as its legacy source.

A naive change would show an empty profile or mix two generations. The approved migration must:

1. choose a new stable destination (or define precedence when `ai.openbots.desktop.*` already exists);
2. copy current and older profiles without overwriting;
3. write an idempotent marker and preserve rollback data;
4. migrate installer registration and protocol registration;
5. be tested on an installed previous build, including downgrade limitations.

**Status: BLOCKED** pending that design and an installed upgrade test. No identity was changed.

## Upgrade preservation

Binaries and user data are separate: the installer replaces the application directory; the profile lives under
Electron `appData`. Uninstall preserves the profile. SQLite migrations are transactional and recorded. No migration
deletes project source files.

## Backup and recovery

The desktop migration does not create a full backup. It copies entries and leaves the legacy profile intact, which
is the rollback source. If a migration fails, the next launch resumes or the user can point the app at the legacy
profile. Do not promise automatic downgrade after a destructive schema change; none is implemented.

## Verification

Unit tests cover profile migration (idempotence, interrupted resume, destination-in-use) and the storage journal is
covered by the desktop storage tests. An installed previous→new upgrade with real projects, credentials, scheduler
entries, extensions and artifacts was **NOT EXECUTED**.
