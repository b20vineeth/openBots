# Data migration and backward-compatibility plan

Principle: extraction moves *code ownership*, not user data. Nothing is copied destructively, nothing is
deleted without an explicit user request, and every step is reversible by reinstalling the extension.

## 1. Data that exists today

| Data | Where | Owner after extraction |
| --- | --- | --- |
| Environment profiles and variable definitions | `kv` (profile documents), `schema/src/environment-profile.ts` | Core storage, extension UI |
| Secret values | `credential` table, `core/src/credential.ts` | Core, always |
| Knowledge documents and binaries | `document`, `blob` tables, `knowledge.json` v1 | Core storage, extension UI + index |
| Knowledge index metadata | none today | extension's own storage (`storage.own`), keyed by entry id |
| Picker/command preferences | app local storage / composer state | extension storage, imported once |
| Task and verification records | session task tables | Core, always |
| Historical chat prompts containing retrieved text | durable session events | Core, always |

## 2. Scenarios

| Scenario | Procedure | Data effect |
| --- | --- | --- |
| Existing installation upgrades to a build with extraction seams | no schema change; core screens keep reading through the service | none |
| Fresh installation with extensions preinstalled | extensions create their own storage namespace on first activation | new namespaces only |
| Install extension after using core screens | extension reads existing rows; imports picker preferences once | no copy, no delete |
| Disable extension | contributions removed; services keep resolving environment and knowledge | none |
| Uninstall extension | contributions removed; data retained | none; explicit delete offered separately |
| Reinstall | registers again, reads existing data, index rebuilt if stale | index regenerated |
| Migration failure | index build marked `stale`, retried next activation; core storage untouched | partial index only |
| Interrupted migration | same as failure; a lock row prevents two builders | partial index only |
| Version rollback | previous extension version directory retained by the manager; index format carries a version field | none |
| Explicit user-requested deletion | the extension's delete action calls the core service that removes rows, after confirmation | deletes only what the user selected |

## 3. Ordering and compatibility guarantees

1. **Seams before screens.** `EXT-04` (services), `EXT-07` (registry), `EXT-10`/`EXT-11` (context) land before
   `EXT-14`/`EXT-15`; the core screens stay until the extensions pass verification on Windows and macOS.
2. **Dual read.** During transition both the core screen and the extension read the same service; there is no
   second store to reconcile.
3. **No destructive migration.** No step deletes rows, rewrites ids or moves blobs. If a future index requires
   a data change, it must be an additive column with a backfill that can be re-run.
4. **API compatibility.** `protocol/src/groups/environment.ts` and `groups/knowledge.ts` keep their shapes;
   extraction adds fields, never removes them, so older clients keep working.
5. **Historical citations.** A chat that quoted retrieved text keeps working because the prompt is stored;
   new citations are additive metadata.
6. **Agents and workflows.** The `knowledge` tool and environment resolution stay in Core, so prompts and
   scripts referencing them are unaffected.

## 4. Migration failure handling

- Every migration step is idempotent and keyed by a version row (the `extension` table already stores
  versions).
- A failed step leaves the previous state valid and records the error for the extension's diagnostics panel.
- A lock prevents concurrent activation from running the same migration twice.
- Rollback restores the retained previous version; if the new version wrote index data, its format version
  makes the old version ignore rather than misread it.

## 5. Verification obligations

| Test | Expectation |
| --- | --- |
| Upgrade from current `main` with existing environment profiles and knowledge documents | screens and tools behave identically |
| Uninstall then chat | tools, environment resolution, attachments unaffected |
| Reinstall after uninstall | same profiles, same documents, index rebuilt |
| Kill the index build mid-way | no data loss, retry succeeds |
| Delete one document explicitly | only that document and its chunks disappear |
| Two projects, one document each | provider returns only the caller's project |

## 6. Open questions

- Whether `knowledge.json` v1 (file-backed) is still written on fresh installs or only migrated from — the
  service writes rows, but the legacy document path remains in the code (`knowledge.ts`), and dual sources
  must not diverge. **Needs confirmation before EXT-15.**
- Where picker preferences currently persist (`NOT VERIFIED`), which decides whether an import step is needed.
- Whether the manager retains previous extension versions today — it does not, so rollback needs that added
  in EXT-13.
