# Model Selection Lifecycle & Execution Trace

**Repository:** `D:\app\proj\openbots-dev`  
**Application:** OpenBots Editor  
**Mode:** READ-ONLY Architectural Audit  
**Citations:** Cited directly to exact file and line numbers

---

## 1. End-to-End Sequence Diagram

```mermaid
sequenceDiagram
    autonumber
    actor User as User / Developer
    participant UI as Model Selector Dialog<br/>(select-dialog.tsx)
    participant ClientSDK as Client Data Sync<br/>(providers.ts / models.tsx)
    participant ServerAPI as Sidecar HTTP API<br/>(handlers/model.ts)
    participant ModelSvc as Core Model.Service<br/>(packages/core/src/model.ts)
    participant Runner as Session Runner<br/>(session/runner/step.ts)
    participant Resolver as ModelResolver<br/>(model-resolver.ts)
    participant AIProvider as External AI Provider<br/>(Anthropic / OpenAI / Ollama)

    Note over User,UI: 1. Model Discovery & Selection
    User->>UI: Clicks Model Picker in Composer
    UI->>ClientSDK: Queries available models
    ClientSDK->>ServerAPI: GET /api/model (HTTP on loopback)
    ServerAPI->>ModelSvc: Model.Service.available()
    ModelSvc-->>ServerAPI: Returns normalized Model.Info array
    ServerAPI-->>ClientSDK: HTTP 200 JSON
    ClientSDK-->>UI: Groups by provider & popular status
    User->>UI: Selects "claude-3-7-sonnet"
    UI->>ClientSDK: Sets ModelSelection in store (persisted in SQLite)

    Note over User,Runner: 2. Prompt Submission & Execution
    User->>Runner: Submits Prompt in Session
    Runner->>Resolver: SessionRunnerModel.resolve(session, available)
    Resolver->>Resolver: Looks up selected Ref (providerID, modelID)
    Resolver->>Resolver: Fetches provider credentials from local storage
    Resolver->>Resolver: Constructs route-level LanguageModel instance
    Resolver-->>Runner: Returns Resolved Model object

    Note over Runner,AIProvider: 3. Inference Dispatch & Streaming
    Runner->>AIProvider: Direct HTTPS POST /v1/messages (Streaming SSE)
    AIProvider-->>Runner: Stream tokens & tool calls
    Runner->>User: Emits LLMEvent to UI (tokens rendered in real-time)
    Runner->>Runner: Records token counts & usage in session history
```

---

## 2. 12-Stage Lifecycle Execution Trace

### Stage 1: User Opens Model Selector
- **File & Function:** [`packages/app/src/providers/models/select-dialog.tsx#L67-L100`](file:///D:/app/proj/openbots-dev/packages/app/src/providers/models/select-dialog.tsx#L67-L100) — `ModelList` component initializes `createModelSelectorController`.

### Stage 2: Application Loads Available Providers
- **File & Function:** [`packages/app/src/providers/catalog/providers.ts#L22-L45`](file:///D:/app/proj/openbots-dev/packages/app/src/providers/catalog/providers.ts#L22-L45) — `useProviders` triggers `data.location.provider.sync()` and `data.location.model.sync()`.

### Stage 3: Retrieves Model Metadata
- **File & Function:** [`packages/server/src/handlers/model.ts#L10-L17`](file:///D:/app/proj/openbots-dev/packages/server/src/handlers/model.ts#L10-L17) — `ModelHandler` calls `Model.Service.available()`. Core decodes context limit, input/output modalities, release date, and cost.

### Stage 4: Models are Filtered & Displayed
- **File & Function:** [`packages/app/src/providers/models/select-dialog.tsx#L52-L65`](file:///D:/app/proj/openbots-dev/packages/app/src/providers/models/select-dialog.tsx#L52-L65) — Groups models by provider, sorting by popularity (`popularProviders`), and filters out deprecated or non-text models (`supportsText`).

### Stage 5: User Selects a Model
- **File & Function:** [`packages/app/src/providers/models/select-dialog.tsx#L71-L80`](file:///D:/app/proj/openbots-dev/packages/app/src/providers/models/select-dialog.tsx#L71-L80) — Calls `controller.select(model)`.

### Stage 6: Selected Provider & Model Persisted
- **File & Function:** [`packages/app/src/providers/models/selection.tsx#L35-L65`](file:///D:/app/proj/openbots-dev/packages/app/src/providers/models/selection.tsx#L35-L65) — Writes `{ providerID, modelID, variant }` to the reactive store, backed by local SQLite persistence.

### Stage 7: User Sends a Prompt
- **File & Function:** [`packages/core/src/session/prompt.ts#L25-L60`](file:///D:/app/proj/openbots-dev/packages/core/src/session/prompt.ts#L25-L60) — Session receives the user input and transitions the conversation to active step drain.

### Stage 8: Agent Engine Resolves Selected Provider
- **File & Function:** [`packages/core/src/session/runner/model.ts#L45-L70`](file:///D:/app/proj/openbots-dev/packages/core/src/session/runner/model.ts#L45-L70) — `SessionRunnerModel.resolve()` invokes `ModelResolver.resolve()`.

### Stage 9: Authentication Credentials Retrieved
- **File & Function:** [`packages/core/src/model-resolver.ts#L180-L225`](file:///D:/app/proj/openbots-dev/packages/core/src/model-resolver.ts#L180-L225) — `resolveCatalogModel()` fetches API keys from `Credential.Service` without passing secrets to the renderer.

### Stage 10: Inference Request Constructed & Sent
- **File & Function:** [`packages/core/src/session/runner/step.ts#L107-L125`](file:///D:/app/proj/openbots-dev/packages/core/src/session/runner/step.ts#L107-L125) — Calls `llm.stream(input.prepared.request, input.prepared.options)`, initiating direct HTTPS stream with the provider.

### Stage 11: Streaming Responses & Tool Calls Processed
- **File & Function:** [`packages/core/src/session/runner/step.ts#L110-L160`](file:///D:/app/proj/openbots-dev/packages/core/src/session/runner/step.ts#L110-L160) — Consumes SSE stream, publishing tokens to the bus (`createLLMEventPublisher`) and invoking tools on completion.

### Stage 12: Usage & Token Accounting Recorded
- **File & Function:** [`packages/core/src/session/runner/step.ts#L165-L195`](file:///D:/app/proj/openbots-dev/packages/core/src/session/runner/step.ts#L165-L195) — Calculates prompt, completion, and cache tokens; multiplies by catalog pricing; persists durable message record in SQLite.
