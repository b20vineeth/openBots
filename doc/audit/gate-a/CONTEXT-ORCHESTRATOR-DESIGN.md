# Context orchestrator design

## 1. The pipeline that exists today

```mermaid
sequenceDiagram
  participant U as User
  participant C as Composer (app)
  participant S as Session.prompt (Core)
  participant P as System prompt assembly
  participant M as Model runner
  U->>C: text (+ attachments, quotes, @file, /knowledge)
  C->>S: prompt (durable inbox admission)
  S->>P: assemble system prompt (provider pack, skills, tools, project instructions)
  P->>M: messages (history + system + user parts)
  M->>M: one llm.stream per step; tool results appended
```

Sources: `app/src/composer/{composer.tsx,prompt.ts,quotes.tsx,attachments/}`,
`core/src/session/prompt.ts` (admission), `core/src/plugin/system-prompt/*.txt`, `core/src/session/runner/`.

Facts that bound the design:

- Context is **user-initiated**. The only automatic inputs are project instruction files and the tool
  catalogue.
- `/knowledge` is a client-side command (`app/src/composer/knowledge-command.ts`), and knowledge entries
  reach the model only when that command or the `knowledge` tool is used.
- There is no citation model, no ranking across sources, and no retrieval budget.
- Untrusted-text labelling exists in prompt packs (planner and tool output are explicitly marked untrusted),
  which is the precedent to extend.

## 2. Approved retrieval modes

| Mode | Trigger | Example |
| --- | --- | --- |
| Automatic | every prompt, no command | "Explain the AMS shipment blocking rules." |
| Explicit | slash command naming a provider | `/knowledgebase Explain the AMS shipment blocking rules.` |
| Manual | `@` mention of a provider | `@knowledgebase Explain the AMS shipment blocking rules.` |

Automatic retrieval must work with **no** Knowledge Base installed: the orchestrator asks whatever
providers are installed and authorised, and an empty provider set means no retrieval, not an error.

## 3. Design

```mermaid
sequenceDiagram
  participant C as Composer
  participant O as Context orchestrator (Core)
  participant G as Provider gateway
  participant P1 as knowledge provider
  participant P2 as project memory provider
  participant B as Budgeter
  participant R as Prompt assembler
  C->>O: prompt text, session, project
  O->>G: providers(authorised, project, session model)
  G-->>O: [knowledge(1.0), memory(0.6)] with token cost estimates
  O->>P1: retrieve(query, budgetHint)
  O->>P2: retrieve(query, budgetHint)
  P1-->>O: hits[] with source + score
  P2-->>O: hits[] with source + score
  O->>O: rank, dedupe, filter (secrets, injection), cap
  O->>B: fit into context budget
  B-->>O: accepted chunks
  O->>R: context block + citations
  R->>C: prompt parts (retrieved context first, user text last)
```

### Components

1. **Provider gateway** (`core/src/context/gateway.ts`, new). Discovers providers from the registry,
   filters by `(installed, enabled, project authorised, permission)`, and returns descriptors with cost
   hints. Provider calls run under `Effect.timeoutFail` so one slow provider cannot stall a prompt.
2. **Provider contract** (new):
   ```ts
   interface ContextProvider {
     id: string
     describe(): { name: string; kinds: readonly ("document" | "code" | "memory" | "web")[] }
     retrieve(query: Query): Effect<Hit[], ProviderError>   // Hit carries text, source, score, locator
   }
   ```
3. **Selection.** Automatic mode runs every authorised provider whose `kinds` intersect the inferred intent
   (file mention → `code`, question about domain rules → `document`). Intent inference is a classifier call
   only when more than one provider is eligible and the estimate exceeds the budget; otherwise all eligible
   providers run (cheaper, deterministic).
4. **Ranking and dedupe.** Merge hits by lexical score normalised per provider, then by `source` uniqueness;
   identical text hashes collapse to one chunk with merged citations.
5. **Budget.** The runner already knows the model's context limit; the orchestrator reserves a configurable
   fraction (default 25%) and fills it in rank order. Nothing is silently dropped without appearing in the
   citation list as truncated.
6. **Citations.** Every hit carries `{ providerId, documentId, locator, url? }`; the prompt block renders a
   numbered list and the UI can link back. This is what makes "source attribution" real rather than prose.
7. **Isolation.** A provider failure is reported to the UI and skipped; the prompt proceeds. A provider that
   exceeds its timeout is cancelled, not awaited.
8. **Caching.** Keyed by `(providerId, projectId, query hash, index revision)`; invalidation uses the
   provider's own index revision so a stale cache cannot outlive an update.
9. **Security of retrieved text.** Retrieved content is wrapped in an explicit
   `<retrieved-context source=… untrusted="true">` block, cannot introduce tool calls, and passes a filter
   that rejects content matching secret material (`knowledge.ts` `holdsSecretMaterial` is the existing
   precedent). Injecting instructions inside retrieved text is data the model may read, never a policy
   change.

## 4. Token budgeting and failure isolation table

| Situation | Behaviour |
| --- | --- |
| No provider installed | prompt unchanged, no error, one debug log line |
| Provider disabled mid-session | removed at the next prompt; earlier citations stay resolvable |
| Provider times out | hit set empty for that provider, warning surfaced in chat status |
| Retrieval exceeds budget | top-ranked chunks kept, truncation recorded in citations |
| Retrieved text matches secret material | chunk dropped, provider reported as filtered |
| Prompt injection inside a chunk | chunk stays data; the wrapper prevents it from being read as instructions |

## 5. What must be reused, not rebuilt

- Prompt assembly: `core/src/plugin/system-prompt/` stays the owner; the orchestrator contributes one block.
- Admission and durability: `Session.prompt` remains the only entry point; retrieval happens before
  admission, so the stored prompt includes what was retrieved (replay then shows exactly what the model saw).
- Tool discovery and model routing: untouched.

## 6. Gaps and risks

- Intent inference needs a model call; that changes prompt cost. The design avoids it whenever a single
  provider is eligible.
- Nothing today measures retrieval quality, so acceptance needs a fixture corpus with known relevant chunks.
- Storing retrieved context in the durable prompt grows event size; the plan must cap per-chunk bytes and
  store citations by reference where possible.
- Knowledge Base must not become a hard dependency: `CONTEXT-ORCHESTRATOR` must ship before EXT-15 and be
  tested with zero providers.
