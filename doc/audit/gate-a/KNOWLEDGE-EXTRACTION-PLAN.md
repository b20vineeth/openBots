# Knowledge Base extraction plan

## 1. What exists

| Layer | Path | Detail |
| --- | --- | --- |
| Document model | `core/src/knowledge.ts` | `knowledge.json` v1: `entries[]`, `createEntry`, `updateEntry`, `visible(document, projectID)`, `holdsSecretMaterial`, `unsafeContent` |
| Service | `core/src/knowledge-base.ts` | `@openbots/KnowledgeBase`, `MAX_UPLOAD_BYTES` = 20 MiB, `Filter`, `SearchInput`, `layer`, `node` |
| Text extraction | `core/src/knowledge-text.ts` | file → text, encoding handling (`knowledge-text-encoding.test.ts`) |
| Agent tool | `core/src/tool/plugin/knowledge.ts` | writes/searches entries from an agent turn |
| Wire | `schema/src/knowledge.ts`, `protocol/src/groups/knowledge.ts`, `server/src/handlers/knowledge.ts` | CRUD/search API |
| UI | `app/src/knowledge/{screen.tsx,model.ts,picker.tsx,context.ts}`, `app/src/composer/knowledge-command.ts` | screen, picker, `/knowledge` command |
| Storage | `document`, `blob` tables; no vector table anywhere in `packages` | text and binaries only |
| Tests | `knowledge.test.ts`, `knowledge-base-upload.test.ts`, `knowledge-store.test.ts`, `knowledge-text-encoding.test.ts`, `schedule-knowledge-text.test.ts`, `app/src/knowledge/model.test.ts`, `app/src/composer/knowledge-command.test.ts` | unit level |

## 2. Retrieval reality check

- Search is over stored text (`SearchInput { query, projectID?, limit? }`); ranking is lexical/substring.
- **No embeddings**: no vector table, no embedding call in `packages/ai`. "Semantic search" is
  `NOT IMPLEMENTED`, and any plan promising hybrid retrieval must build it, not reuse it.
- Citations are not modelled; the `/knowledge` command injects text into the prompt without source anchors.

## 3. Retain in core

| Capability | Why |
| --- | --- |
| `knowledge` tool contract | agents already call it; removing it breaks prompts and tests |
| Untrusted-content filters (`holdsSecretMaterial`, `unsafeContent`) | security primitives used by other surfaces |
| Project scoping (`visible`) | isolation primitive |
| Document/blob storage | data ownership stays with the platform; the extension uses a scoped service |
| Context provider contract (from EXT-10/EXT-11) | must exist so KB is optional |

## 4. Extract into `openbots.knowledge`

- Screens: document list, upload, detail, filters (declarative; §4.3 of `DECLARATIVE-CONFIGURATION-DESIGN.md`).
- `/knowledge` command and `@knowledge` mention declarations.
- Indexing pipeline: extraction per file type, chunking, index maintenance, background sync.
- Ranking, hybrid search, citations.
- Provider settings UI.

Everything above moves into the extension's own bundles; only the storage access and the provider
registration go through Core.

## 5. Migration plan (documents, metadata, settings, citations)

1. **No data move for v1.** The extension reads the existing `document`/`blob` rows through
   `KnowledgeService`; a copy would double storage and break project scoping if it drifted.
2. **Metadata.** Entry ids, project ids and timestamps are already durable; the extension adds
   `indexed_at`, `chunk_count`, `source_hash` in its own collection (`storage.own`), keyed by entry id.
3. **Settings.** Picker preferences and command defaults live in the extension's storage; if a core setting
   exists today, read it once at first activation and record the imported value.
4. **Citations.** New: each chunk stores `entryId + locator`; a historical chat that cited text as plain
   prompt content remains readable because the prompt is durable and unchanged.
5. **Interrupted migration.** The index is rebuildable from `document` rows; a failed build leaves a partial
   index marked `stale` and retries on next activation. Nothing deletes source documents.
6. **Rollback.** Disable the extension: `/knowledge` contributions disappear, the `knowledge` tool keeps
   working against the same rows, so chat behaviour degrades to today's, not to broken.
7. **Explicit deletion** only by user request, through the same service the core screens call today.

## 6. Compatibility: normal operation without the extension

| Surface | Without `openbots.knowledge` |
| --- | --- |
| Chat, tools, attachments, project files | unaffected |
| `knowledge` agent tool | still registered (Core) — it is a core tool, not an extension contribution |
| `/knowledge` command | gone with the extension; the automatic orchestrator simply has no provider |
| Context retrieval | no provider → no retrieved block, no error |

The decision to keep the `knowledge` tool in Core is deliberate: removing it would change agent behaviour
for users who never install the extension.

## 7. New work this plan implies

- Chunking and an index (either reuse SQLite FTS5 for keyword or add a vector store — a dependency decision
  that Gate A does not make); `NOT VERIFIED` whether `effect-drizzle-sqlite` exposes FTS5 today.
- Provider registration through the context gateway, with a token budget.
- Background sync as a scheduled task (exists: `schedule.ts`) rather than a bespoke loop.

## 8. Risks

- **Search quality regression** if the extension replaces lexical search with embeddings without a fallback;
  keep keyword search as the default and add hybrid only behind a verified fixture corpus.
- **Large uploads** (20 MiB cap) plus chunk storage can grow the database quickly; needs a quota and a
  visible usage figure before extraction ships.
- **Secret material in documents** — the existing filters are the only guard; they must be applied at
  ingestion *and* at retrieval.
- **Citations** require chunk provenance; storing only merged text would make citations unverifiable.

## 9. Acceptance criteria

- Uninstalled: chat, file access, attachments and the `knowledge` tool behave exactly as today (knowledge,
  knowledge-base-upload, knowledge-store, knowledge-text suites green).
- Installed: every current screen function available, plus citations and automatic retrieval.
- Disable/reinstall cycles preserve documents and index metadata; no destructive migration.
- No document content containing secret material reaches a prompt (test with a fixture secret).
