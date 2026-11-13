---
name: diagram-generator
description: Use when the user asks for a diagram, flowchart, sequence diagram, UML class diagram, state diagram, entity relationship diagram, mind map, Gantt chart, user journey, Git graph, requirement diagram, timeline or quadrant chart. Produces one validated Mermaid block that OpenBots renders inline with zoom, source view and SVG/PNG export.
---

# Diagram Generator

Produce diagrams the user can read at a glance and that OpenBots can render without error.

## What to return

Return a short sentence saying what the diagram shows, then **exactly one** fenced block:

````text
```mermaid
%% title: Sign in flow
flowchart LR
  A[User] --> B[Sign in]
```
````

Rules:

- One diagram per request. If the user asks for several, answer each in its own block, in the order asked.
- The block is the deliverable. Do not repeat the diagram as prose, and do not add a second copy as an image.
- The first line is `%% title: <short title>`, which names the panel the user sees.
- The next line must declare the type (`flowchart LR`, `sequenceDiagram`, `erDiagram`, …).
- Use `\n` for line breaks inside labels, never `<br/>`. HTML labels are disabled by the renderer.

## Choose the type

| The user asks about | Block starts with |
| --- | --- |
| steps, decisions, process, flow | `flowchart TD` or `flowchart LR` |
| messages between participants over time | `sequenceDiagram` |
| types, fields, inheritance | `classDiagram` |
| states and transitions | `stateDiagram-v2` |
| tables, keys, relationships | `erDiagram` |
| ideas radiating from one topic | `mindmap` |
| schedule, phases, tasks | `gantt` |
| user experience stages | `journey` |
| commits, branches, merges | `gitGraph` |
| requirements and their links | `requirementDiagram` |
| chronological events | `timeline` |
| items placed on two axes | `quadrantChart` |

Pick the simplest type that answers the question. A process is a flowchart even when the user says "diagram"; a schema is an ER diagram even when the user says "architecture".

See `references/diagram-types.md` for a working snippet of each type before writing an unfamiliar one.

## Limits the renderer enforces

The block is rejected, and the user sees the refusal with their source, when:

- the first line is not one of the supported types above;
- the source is larger than 40,000 characters or longer than 500 lines of content;
- it contains a directive (`%%{ ... }%%`) — these can change the renderer's own security settings;
- it contains a `click` handler or a `javascript:` URL;
- it contains embedded HTML such as `<script>` or `<br/>`.

Stay well inside the size limits: past roughly 40 nodes a diagram stops being readable. Split the request into two diagrams and say why.

## Write diagrams that render

- Quote any label containing `(`, `)`, `[`, `]`, `{`, `}`, `:`, `,` or `;` — `A["Retry (max 3)"]`.
- Keep node ids free of spaces and punctuation: `apiGateway`, not `API Gateway`.
- Prefer `flowchart LR` for pipelines and `TD` for decisions.
- Group with `subgraph name["Label"] ... end` instead of long chains of nodes.
- Do not set colours, themes, `classDef`, `linkStyle` or `style` unless the user asked for styling; the diagram must follow the app's light and dark theme.
- Keep edge labels short: `A -->|timeout| B`.
- In sequence diagrams, declare participants once with `participant` when the order matters.

## Content honesty

- Never invent a component, endpoint, table or service the user did not describe.
- When the diagram is derived from a repository, read the code first and diagram only what exists. Say which files you read.
- When part of the request is a guess, mark it: append `(assumed)` to that label rather than presenting it as fact.

## When rendering fails

OpenBots reports the validation error and keeps the source visible. Then:

1. Fix only the reported problem — the unknown type, the unquoted label, the removed directive.
2. Return one corrected block, with one sentence saying what changed.
3. If the second attempt also fails, return the Mermaid source as a plain `text` block and explain the limitation instead of trying again. Never loop.

## Examples

Flowchart with a decision:

````text
```mermaid
flowchart TD
  A[Submit registration] --> B{Email valid?}
  B -->|no| C["Show field error"]
  C --> A
  B -->|yes| D[Send verification mail]
  D --> E[Account pending]
```
````

Sequence diagram:

````text
```mermaid
sequenceDiagram
  participant C as Client
  participant A as API
  participant D as Database
  C->>A: POST /orders
  A->>D: insert order
  D-->>A: order id
  A-->>C: 201 Created
```
````

Entity relationship:

````text
```mermaid
erDiagram
  USER ||--o{ ORDER : places
  ORDER ||--|{ ORDER_LINE : contains
  USER {
    uuid id PK
    string email
  }
```
````
