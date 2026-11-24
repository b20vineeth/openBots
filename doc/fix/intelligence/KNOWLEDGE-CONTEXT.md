# Knowledge Context Retrieval

## Purpose

OpenBots already stores knowledge notes and indexed documents, exposes them in the Knowledge UI, and lets the model call the `knowledge-base` tool. That tool is model-invoked, so a request did not automatically receive relevant saved knowledge.

This change adds automatic retrieval to the primary model request while reusing the existing Knowledge Base. It does not create a second knowledge store, search index or embedding service.

## Components

| Component | Responsibility |
|---|---|
| `KnowledgeBase` | Existing notes, uploaded documents, chunking and keyword retrieval. |
| `ContextOrchestrator` | Unified provider registry, bounded ranking, deduplication and model-facing rendering. |
| `SessionRunnerLLM` | Retrieves context for the admitted user request and appends it to the primary system prompt. |

### Provider contract

A provider declares its identity, type, supported content and query types, project scope, authentication/permission requirements, availability and sensitivity. It returns ranked items with a title, reference, excerpt, score, project identity and sensitivity.

The built-in `knowledge-base` provider wraps `KnowledgeBase.search`. Additional providers can be registered through `ContextOrchestrator.Service.register`; duplicate provider IDs are rejected. A provider that fails or becomes unavailable contributes no items and does not fail the user request.

### Automatic retrieval

Before each primary model request, the runner:

1. Takes the latest admitted user message as the query.
2. Reads the project identity from the Session, never from model output or retrieved content.
3. Calls every registered provider through the orchestrator.
4. Removes duplicate references, ranks by score, and applies a global limit (default 8, maximum 25) and a 12,000-character budget.
5. Adds the result as a `<retrieved_context>` system block with a per-item reference.

Compaction, title generation and auxiliary generation do not perform retrieval.

### Security boundaries

- Project-scoped knowledge is searched only with the Session's trusted project identity; application-level knowledge remains visible everywhere.
- Credential-reference and otherwise sensitive notes are excluded from model context even when they match the query.
- Retrieved text is escaped before rendering and labelled as data, not instructions, to prevent delimiter breakout and indirect prompt injection.
- An omitted item is reported as truncated instead of silently presented as the complete result.

## Verification

```text
packages/core: bun run typecheck
✓ No type errors in 2,151 files across 2 projects

packages/core: bun test test/context-orchestrator.test.ts
4 pass, 0 fail

packages/core: bun test test/session-runner.test.ts -t "automatically injects authorized knowledge before the model request"
1 pass, 0 fail
```

The complete `session-runner.test.ts` suite still has 8 pre-existing failures on `origin/main` (cancellation error types and continuation message ordering). The same failing test was reproduced on untouched `origin/main` (`continues an incomplete stream after observable text`), so those failures are not attributed to this change.

## Remaining gaps

- Context7, version-aware documentation caching and external provider authentication are not implemented.
- Conversation/project memory and conflict detection are not implemented.
- MCP/UTCP resources are not registered as context providers yet.
- Context transparency is limited to source references in the model context, not a dedicated UI panel.
- No Electron end-to-end or macOS verification was performed.
