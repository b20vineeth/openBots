# Project-first implementation status audit

**Date:** 2026-10-26  
**Evidence basis:** repository implementation inspected directly; documentation and typechecks were not treated as UI evidence.

| Area | Status | Implementation evidence |
| --- | --- | --- |
| ProjectV2 persistence and CRUD | PARTIAL | `project_v2` schema, migration, Core service, and Core tests exist. The service is not registered in the Server runtime and no ProjectV2 HTTP API or generated client exists. |
| Project-to-conversation ownership | NOT STARTED | `session_v2` has only the legacy, directory-derived `project_id`; Session schema/events/create/list do not carry a ProjectV2 ID. |
| Existing session migration | NOT STARTED | No nullable ProjectV2 ownership column or migration/backfill exists. Legacy sessions remain intact but cannot be grouped under ProjectV2. |
| Project-first sidebar | NOT STARTED | The application uses the existing home project/session surfaces and tab shell; there is no ProjectV2 sidebar tree. |
| Nested conversation navigation | NOT STARTED | No ProjectV2 conversation routes or nested navigation state exist. |
| Project creation dialog | NOT STARTED | No frontend calls or dialog exist for ProjectV2 creation. |
| Project overview | NOT STARTED | No ProjectV2 overview route/component exists; the existing home/welcome experience remains. |
| Shared project context | NOT STARTED | ProjectV2 instructions are persisted but are not resolved into Session execution or prompts. |
| Legacy Session tab removal | NOT STARTED | `useTabs`, session tab avatars, New Session navigation, and the existing shell tab system remain active. |
| Electron visual verification | NOT STARTED | Existing screenshot helpers predate the ProjectV2 UI. No evidence shows the required Project-first UI at 1440x900 or 1280x800. |

## Boundary findings

- ProjectV2 roots are metadata today; they do not grant filesystem permission.
- A safe ownership migration must keep legacy sessions unassigned until an explicit association is made. Inferring ProjectV2 ownership from a directory alone is ambiguous because multiple ProjectV2 records may share the same root.
- Conversation creation may accept an explicit ProjectV2 ID only after the backend verifies that the selected location is within that project's configured roots. Folderless projects can retain an empty roots list and use the existing implicit local placement without turning the project record into a filesystem grant.
- Session messages, execution state, permissions, attachments, and IDs can remain untouched by adding an independent nullable ownership key to `session_v2`.

## Test-instruction note

The repository's `AGENTS.md` references `.openbots/skills/unit-tests`, but that skill is not present in this checkout. Existing Core test conventions are used as the fallback.

## Completion update

| Area | Status | Verified implementation evidence |
| --- | --- | --- |
| ProjectV2 persistence and CRUD | COMPLETE | ProjectV2 Core service is registered in Server, exposed through authorized HTTP routes, and represented in the generated Effect and Promise clients. Core CRUD tests pass. |
| Project-to-conversation ownership | COMPLETE | Sessions persist a nullable `project_v2_id`, creation and reassignment validate ProjectV2 boundaries, forks inherit ownership, and list queries isolate by ProjectV2. Original Session IDs and message storage are unchanged. |
| Existing session migration | COMPLETE | The additive migration leaves existing Sessions unassigned. Unassigned legacy Sessions remain visible and can be explicitly assigned or unassigned without rewriting their history. |
| Project-first sidebar | COMPLETE | The desktop shell renders Projects, Create Project, persisted expand/collapse state, nested conversations, per-project New Conversation, and an unassigned legacy section. |
| Nested conversation navigation | COMPLETE | Project and conversation routes switch independently and active selection is rendered. Two conversations under one project were created and switched in Electron. |
| Project creation dialog | COMPLETE | The sidebar dialog creates folderless ProjectV2 records through the generated authorized API and opens them in the sidebar. |
| Project overview | COMPLETE | A project overview route shows metadata, shared instructions, recent conversations, and New Conversation. The root landing screen is now a project chooser rather than the legacy generic welcome. |
| Shared project context | COMPLETE | Session execution resolves the owning ProjectV2 and supplies its instructions as bounded model system context. Project preference permissions are inherited only when Session permissions are not explicitly supplied. |
| Legacy Session tab removal | COMPLETE | Horizontal Session tabs and generic titlebar New Session action are removed from the normal desktop layout. The existing conversation composer, agent/model controls, tools, permissions, and session body remain. |
| Electron visual verification | PARTIAL | Real Electron verification covered creation, two conversations, switching, restart restoration, unassigned legacy access, composer preservation, and light-theme layouts at 1280x800 and 1440x900. The normal view contains no horizontal Session tab strip or legacy welcome screen. Dark-theme interaction, a live paid/provider execution, and full keyboard traversal remain manual verification items. |

## Verification notes

- Project root validation rejects conversation placement outside configured roots. Folderless projects retain implicit-local placement without deriving ownership from filesystem paths.
- Durable Session events and the nullable foreign key preserve messages, attachments, execution state, and permissions while enforcing ProjectV2 list/create isolation.
- The focused App layout test is currently blocked by the repository's Bun/Solid test transform (`jsxDEV` export mismatch); App typechecking and the repository-wide check pass.
