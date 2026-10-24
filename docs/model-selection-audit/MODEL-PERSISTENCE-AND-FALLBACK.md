# Model Persistence & Fallback Architecture

**Repository:** `D:\app\proj\opencode-dev`  
**Application:** OpenBots Editor  
**Mode:** READ-ONLY Architectural Audit  
**Citations:** Cited directly to exact file and line numbers

---

## 1. Scope of Model Selection Persistence

Model selection in OpenBots is persisted across three distinct scopes:

1. **Per-Session (Conversation):**
   - Implemented in [`packages/app/src/providers/models/selection.tsx#L35-L50`](file:///D:/app/proj/opencode-dev/packages/app/src/providers/models/selection.tsx#L35-L50).
   - Stored in the reactive store schema:
     ```ts
     const SessionsSchema = Schema.Record(
       Schema.String, // sessionID
       Schema.mutableKey(Persistence.fallback(Schema.UndefinedOr(StateSchema), () => undefined))
     )
     ```
   - Each conversation remembers the exact model and reasoning variant selected for it.
2. **Per-Workspace (Project):**
   - Stored under key `WORKSPACE_KEY = "__workspace__"` in `selection.tsx#L55`.
   - Newly opened sessions inherit the workspace's default selected model.
3. **Global Application Level:**
   - Fallback default model defined in `packages/core/src/model.ts#L274-L281`:
     ```ts
     default: Effect.fn("Model.default")(function* () {
       const value = yield* read()
       const requested = value.data.defaultModel
       const model = requested && value.byProvider.get(requested.providerID)?.get(requested.modelID)
       return model?.enabled ? model : value.available.find(supportsText)
     })
     ```

---

## 2. Survival Across Application Restart

- **Yes, model selections survive application restart.**
- In desktop mode, preferences are serialized into the local SQLite database (`userData/storage.db`) and settings file (`userData/opencode-store.json`).
- On restart, `ModelSelectionSchema` runs a schema migration (`packages/app/src/providers/models/selection.tsx#L40-L50`) to restore the previous session models.

---

## 3. What Happens if the Selected Model is Removed?

When a previously selected model is deprecated, removed from the catalog, or disabled:
1. `SessionRunnerModel.resolve()` is called in [`packages/core/src/session/runner/model.ts#L22-L35`](file:///D:/app/proj/opencode-dev/packages/core/src/session/runner/model.ts#L22-L35).
2. It detects that the requested `modelID` is no longer in `available()`.
3. It throws a typed error:
   ```ts
   export class ModelUnavailableError extends Schema.TaggedError<ModelUnavailableError>()(
     "SessionRunnerModel.ModelUnavailableError",
     { providerID: Provider.ID, modelID: Model.ID }
   )
   ```
4. **Fallback Behavior:**
   - Rather than executing an arbitrary model without user consent, the session pauses and prompts the user to select an available model from the dialog.

---

## 4. What Happens When Provider Authentication Expires?

- When an API key is revoked or an OAuth token expires:
  1. The direct HTTP call to the provider fails with `HTTP 401 Unauthorized`.
  2. The provider adapter wraps this into an `Integration.AuthorizationError`.
  3. The error is surfaced to the session timeline with an interactive banner: `"Authentication failed for <provider>. Click to re-enter credentials."`
  4. The user's prompt text and drafted attachments are preserved.

---

## 5. Automatic Model Switching Policy

- OpenBots does **NOT** silently switch models during an active conversation.
- If a provider has an outage or quota exhaustion, it reports the exact provider error.
- Silent model switching is intentionally avoided because different models have differing reasoning behaviors, system prompt adherence, and cost profiles.
