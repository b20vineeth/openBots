# Declarative configuration design

Goal: an extension ships configuration that the host renders and executes, so a CRUD screen, a report
generator or a knowledge provider needs no TypeScript. Everything below is illustrative — Gate A forbids
implementation.

## 1. Format and validation

- One JSON file per concern under `ui/` and `config/` in the package (§`EXTENSION-SDK-PROPOSAL.md`), each
  validated by an Effect `Schema` at load time, the way `decodeManifest` validates a manifest today.
- No expressions. Where a value must be computed, the schema offers a **named function** from a fixed
  library (`concat`, `json.get`, `format.date`, `env.resolve`, `i18n`) with typed arguments. That keeps
  configuration non-executable while still useful.
- Any reference (`$ref`) must resolve inside the same package by JSON pointer; unresolvable references are
  an install error.
- Actions referenced by a button must be ids registered by the owning extension; a screen cannot call
  another extension's action unless that action is marked `"shared": true` and the caller holds the
  permission.

## 2. Screens, navigation, forms, tables

```jsonc
// ui/navigation.json
{ "entries": [{
  "id": "navigation.environment",
  "label": { "en": "Environment" },
  "icon": "settings",                 // IconName from the design system
  "order": 40,                        // between Browser and Settings
  "route": "/extensions/openbots.environment",
  "visible": { "permissions": ["storage.own"] }
}]}
```

```jsonc
// ui/screens.json (one screen)
{
  "id": "screens.environment",
  "title": { "en": "Environments" },
  "layout": "list-detail",
  "data": {
    "source": "storage.collection",
    "name": "profiles",
    "query": { "filter": { "project": "$context.projectId" }, "sort": [{ "field": "name", "dir": "asc" }] }
  },
  "list": {
    "title": "$row.name",
    "subtitle": "$row.variableCount",
    "empty": { "en": "No environments yet." }
  },
  "detail": {
    "form": {
      "sections": [
        { "title": { "en": "Identity" }, "fields": [
          { "field": "name", "label": { "en": "Name" }, "type": "text", "required": true, "maxLength": 64 }
        ]},
        { "title": { "en": "Variables" }, "fields": [
          { "field": "variables", "type": "keyValue",
            "value": { "type": "secret-ref | text" },
            "validation": [{ "rule": "pattern", "value": "^[A-Z][A-Z0-9_]*$" }] }
        ]}
      ]
    },
    "actions": [
      { "id": "save",   "label": { "en": "Save" },   "kind": "primary",   "run": "actions.environment.save" },
      { "id": "delete", "label": { "en": "Delete" }, "kind": "destructive", "run": "actions.environment.delete",
        "confirm": { "en": "Delete this environment?" } }
    ]
  }
}
```

Field types map to existing `session-ui`/settings components: `text`, `password`, `textarea`, `select`,
`switch`, `keyValue`, `file`, `secret-ref`, `number`, `date`. Tables add `columns`, `filters`, `pageSize`.

## 3. Action engine

```jsonc
// actions.json (declared by the extension, executed by the host)
{
  "actions.environment.save": {
    "input": { "type": "object", "required": ["name"] },
    "steps": [
      { "service": "storage.update", "as": "saved",
        "with": { "collection": "profiles", "id": "$input.id", "value": "$input" } },
      { "service": "notification.send",
        "with": { "level": "info", "text": { "en": "Environment saved." } } }
    ],
    "onError": { "notify": true }
  }
}
```

Supported step features and the existing machinery each reuses:

| Feature | Reuses |
| --- | --- |
| Sequential steps | `session/task-scheduler.ts` ordering, applied to an in-memory step list |
| Parallel block | `Effect.all` concurrency, gated by the same per-extension rate limit |
| Input/output mapping | named functions (§1), no expressions |
| Conditions | `"when": { "equals": ["$item.kind", "file"] }` |
| Validation | Effect `Schema` on each step's input |
| Timeout / cancellation | Effect scope interruption, exposed as `"timeoutMs"` |
| Retry | `"retry": { "attempts": 2, "on": ["Timeout", "HttpStatus"] }` |
| Approval | `"approval": { "resource": "files.write@$context.projectRoot" }` → `permission.ts` |
| History | step results persisted against the calling session's task, when one exists |
| To-Do / File Activity | `tasks.*` services and the existing activity projection |

## 4. Proof of low-code feasibility (documentation only)

### 4.1 A simple CRUD extension — configuration only

`manifest.json` + `navigation.json` + `screens.json` + `actions.json` from §2–§3, plus
`config/storage.json`:

```jsonc
{ "collections": { "profiles": { "fields": {
  "name": { "type": "text", "required": true },
  "variables": { "type": "json" },
  "scope": { "type": "enum", "values": ["global", "project"] }
}}}}
```

TypeScript required: **none**. Everything is a screen, a form and three actions over `storage.*`.

### 4.2 Environment Manager — mostly configuration, one custom seam

Configuration covers the list/detail screens, variable key/value editor, save/delete/duplicate actions, the
sidebar entry and the settings page. TypeScript remains for exactly three things, each because no
configuration could satisfy it:

1. **Secret write path** — values must go through the credential service and never return; a
   configuration step can call `secrets.write` but the masking rule needs host code.
2. **Environment injection at process start** — merging a profile into a shell's environment happens in
   Core (`process/environment.ts`), which the extension configures through one service call.
3. **Import/export format** — versioned file parser with secret redaction.

### 4.3 Knowledge Base — configuration for the surface, code for ingestion

Configuration: navigation entry, document list, upload drop zone, filters, the `/knowledge` command
declaration, `@knowledge` mention provider declaration, provider settings. TypeScript: text extraction per
file type, chunking, indexing, ranking, citation assembly — all of which need libraries and long-running
work, so it stays an extension with a `main` bundle.

### 4.4 File-analysis and report-generation extension — the end-to-end proof

Declarative declaration (no code):

```jsonc
{
  "commands.analysis.report": {
    "slash": { "name": "report", "args": "path" },
    "steps": [
      { "service": "files.read", "as": "doc", "with": { "path": "$args.path" } },
      { "service": "context.retrieve", "as": "knowledge",
        "with": { "query": "$args.path", "budget": 2000, "automatic": true } },
      { "service": "prompts.render", "as": "prompt",
        "with": { "template": "prompts/analysis.md",
                  "variables": { "document": "$steps.doc.text", "knowledge": "$steps.knowledge.citations" } } },
      { "service": "ai.generate", "as": "answer",
        "with": { "prompt": "$steps.prompt.text", "model": "$context.model" } },
      { "service": "files.write", "as": "written",
        "with": { "path": "$args.path.report.md", "content": "$steps.answer.text" },
        "approval": { "resource": "files.write@$context.projectRoot" } },
      { "service": "tasks.report", "with": { "title": "Analyse $args.path", "state": "completed",
        "evidence": [{ "kind": "file", "reference": "$steps.written.path" }] } },
      { "service": "notification.send", "with": { "level": "success", "text": { "en": "Report ready." } } }
    ]
  }
}
```

Mapping to the brief's nine capabilities:

| Capability | Handled by |
| --- | --- |
| Read a project file | `files.read` (configuration) |
| Retrieve relevant knowledge automatically | `context.retrieve` with `automatic: true` (configuration; ranking lives in the orchestrator) |
| Render a reusable prompt template | `prompts.render` over `prompts/analysis.md` (configuration + template file) |
| Invoke the configured model | `ai.generate` with `$context.model` (configuration; no provider choice is overridden) |
| Write the result | `files.write` with approval (configuration) |
| Update task progress | `tasks.report` (configuration; Core owns the durable state) |
| Record File Activity | the existing activity projection picks up the write — no step needed (Core) |
| Notify the user | `notification.send` (configuration) |
| Retrieval, ranking, citations | orchestrator (custom TypeScript, Core/infrastructure) |
| Prompt template quality, report formatting | the template file and JSON only |

Custom TypeScript required: none for the extension, provided the orchestrator and services exist. That is
the concrete feasibility claim of Gate A.

## 5. What configuration must never do

- Reference JavaScript by path, `eval`, `new Function`, or a template expression language.
- Name an arbitrary filesystem path outside the project without an approval.
- Obtain a secret value; only a reference the host resolves while performing an operation.
- Register a route outside its own namespace or claim another extension's ids.
- Bypass a permission: a step inherits the caller's grants, and a denied step fails the action.

## 6. Minimal schema for EXT-02 (scope of the first implementation)

`navigation.json`, `screens.json` (list-detail, form, table, keyValue, filter, confirm), `actions.json`
(sequential, conditions, mapping, approval, retry, timeout), `config/storage.json` (named collections with
field schemas). That set covers §4.1 completely and two thirds of §4.2 and §4.3.
