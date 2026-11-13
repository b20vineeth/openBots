# Mermaid type reference

Every snippet below is complete and renders as-is. The first non-comment line declares the type.

## Flowchart

```mermaid
flowchart LR
  A[Request] --> B{Authorized?}
  B -->|yes| C[Handle]
  B -->|no| D[401]
```

Directions: `TD` (top-down), `LR` (left-right), `BT`, `RL`. Shapes: `[rect]`, `(round)`, `{decision}`, `[(database)]`, `((circle))`, `>flag]`. Edges: `-->`, `---`, `-.->`, `==>`, and labels `-->|text|`.

Grouping:

```mermaid
flowchart TB
  subgraph client["Client"]
    ui[UI]
  end
  subgraph server["Server"]
    api[API]
  end
  ui --> api
```

## Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant U as User
  participant S as Service
  U->>S: request
  activate S
  S-->>U: response
  deactivate S
```

Arrows: `->>` call, `-->>` reply, `-x` failure, `-)` async. Blocks: `alt`/`else`/`end`, `loop`, `par`, `opt`, `critical`. Notes: `Note over U,S: text`.

## Class diagram

```mermaid
classDiagram
  class Repository {
    +String name
    +find(id) Entity
  }
  class SqlRepository {
    +find(id) Entity
  }
  Repository <|-- SqlRepository
```

Relationships: `<|--` inheritance, `*--` composition, `o--` aggregation, `-->` association, `..>` dependency. Visibility: `+` public, `-` private, `#` protected.

## State diagram

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Running: start
  Running --> Idle: stop
  Running --> Failed: error
  Failed --> [*]
```

Composite state:

```mermaid
stateDiagram-v2
  state Running {
    [*] --> Preparing
    Preparing --> Executing
    Executing --> [*]
  }
```

## Entity relationship

```mermaid
erDiagram
  COMPANY ||--o{ USER : employs
  USER ||--o{ ROLE_ASSIGNMENT : has
  ROLE ||--o{ ROLE_ASSIGNMENT : grants
  USER {
    uuid id PK
    string email UK
    timestamp created_at
  }
```

Cardinality: `||--||` one-to-one, `||--o{` one-to-many, `}o--o{` many-to-many. Keys: `PK`, `FK`, `UK`.

## Mind map

```mermaid
mindmap
  root((OpenBots))
    Runtime
      Sessions
      Tools
    UI
      Chat
      Themes
```

Indentation defines the tree. Shapes: `((circle))`, `[square]`, `(rounded)`, `))bang((`.

## Gantt

```mermaid
gantt
  title Phase 1
  dateFormat YYYY-MM-DD
  axisFormat %b %d
  section Build
  Skills        :a1, 2026-01-05, 10d
  Renderer      :a2, after a1, 6d
  section Verify
  Windows pass  :b1, after a2, 3d
```

A task needs an id, a start (`2026-01-05` or `after <id>`) and a duration (`10d`, `4h`) or end date.

## User journey

```mermaid
journey
  title First chat
  section Onboarding
    Open app: 4: User
    Pick project: 3: User
```

Each step is `text: score(1-5): actors`.

## Git graph

```mermaid
gitGraph
  commit id: "init"
  branch feature
  commit id: "work"
  checkout main
  merge feature
```

## Requirement diagram

```mermaid
requirementDiagram
  requirement login {
    id: 1
    text: The system authenticates a user
    risk: high
    verifymethod: test
  }
  element app {
    type: software
  }
  app - satisfies -> login
```

## Timeline

```mermaid
timeline
  title Release history
  2026-01 : Phase 1 verification
  2026-02 : Visualization
```

## Quadrant chart

```mermaid
quadrantChart
  title Effort against impact
  x-axis Low effort --> High effort
  y-axis Low impact --> High impact
  quadrant-1 Plan
  quadrant-2 Do first
  quadrant-3 Drop
  quadrant-4 Delegate
  Retry policy: [0.2, 0.8]
```

## What never belongs in a diagram block

- `%%{init: ...}%%` and any other directive
- `click A href "..."`, `click A call ...`
- `<script>`, `<br/>`, HTML in labels
- theme overrides such as `%%{init: {'theme':'dark'}}%%`, `classDef`, `linkStyle`

The renderer refuses these, and the diagram must follow the app's own light and dark theme.
