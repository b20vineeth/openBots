---
name: architecture-diagram-generator
description: Use when the user asks for a software architecture, infrastructure, deployment, CI/CD, microservice, event-driven, authentication or agent-orchestration diagram — including Spring Boot, AWS, Kafka, REST API, MCP/UTCP and multi-provider AI routing. Produces one validated Mermaid block built from verified components.
---

# Architecture Diagram Generator

Diagram the system that exists, or clearly label the part that is proposed. An architecture diagram
that invents components is worse than no diagram.

## What to return

One sentence naming the system and the evidence it is built from, then **exactly one** `mermaid`
block. A legend when the diagram mixes existing and proposed parts:

````text
```mermaid
%% title: Orders platform
flowchart LR
  subgraph edge["Edge"]
    gw["API Gateway"]
  end
  subgraph services["Services"]
    orders["Orders"]
    billing["Billing"]
  end
  gw -->|HTTPS| orders
  orders -->|"order.created"| kafka[("Kafka")]
  kafka --> billing
```
````

## Evidence first

- **From the repository**: read the code before drawing. Cite the files and directories the
  components come from, and diagram only what they contain. A guess presented as an existing
  component is a defect.
- **From the user's description**: use exactly the components they named.
- **Neither**: mark it. Append `(assumed)` to the label, or draw it with a dashed edge and say so in
  one line below the diagram.

Distinguish four kinds of component in the labels or the legend:

| Kind | How it appears |
| --- | --- |
| Existing | plain node |
| Proposed | label suffixed `(new)` |
| Optional | label suffixed `(optional)` |
| Assumed | label suffixed `(assumed)` |

## Shape vocabulary

Stay consistent inside one diagram:

- client, user, browser: `(["Web client"])`
- service, application: `["Orders service"]`
- datastore: `[("PostgreSQL")]`
- queue, stream: `[["order.created"]]`
- cache: `[("Redis")]`
- external system: `>Stripe API]`
- background worker: `{{"Invoice worker"}}`
- protocol on the edge label: `-->|HTTPS/JSON|`, `-->|gRPC|`, `-->|"order.created"|`, `-->|SQL|`

Group with `subgraph` per boundary the user cares about: deployment zone, service group, network
segment, layer. Name every subgraph; an unlabelled box communicates nothing.

Direction: `flowchart LR` for request paths, `flowchart TB` for layered systems.

## Size

Keep a diagram under ~40 nodes; past that it stops being readable and the renderer refuses more than
500 lines. When the system is bigger, produce one overview and offer a per-service close-up rather
than one dense diagram.

## Security and limits

The block is refused when it contains directives (`%%{...}%%`), `click` handlers, `javascript:`
URLs, `<script>` or HTML labels, or when it exceeds 40,000 characters. Do not style nodes with
`classDef`/`style`; the diagram follows the app's light and dark theme.

## Common architectures

`references/architecture-patterns.md` has complete blocks for: layered API, Spring Boot
microservices with a gateway and Kafka, event-driven pipeline, AWS serverless, database schema,
JWT authentication flow, CI/CD pipeline, agent orchestration and multi-provider routing.

Adapt those patterns instead of inventing a new shape, and drop every component the user did not
ask for.

## Accuracy checks before returning

1. Every arrow has a direction that matches the real call direction.
2. Every synchronous edge has a protocol; every asynchronous edge names the topic or event.
3. Every external dependency is drawn as external, not inside the system boundary.
4. Every proposed, optional or assumed component is labelled as such.
5. Nothing in the diagram is absent from the evidence you cited.

## When rendering fails

Fix only the reported problem, return one corrected block, and explain the change in one sentence.
After a second refusal, return the component list as a plain table instead of a third attempt.

## Examples

AWS serverless, all components named by the user:

````text
```mermaid
flowchart LR
  user(["Client"]) -->|HTTPS| api["API Gateway"]
  api --> fn["Lambda: orders"]
  fn -->|read/write| s3[("S3")]
  fn -->|SQL| rds[("RDS PostgreSQL")]
```
````

JWT authentication flow:

````text
```mermaid
sequenceDiagram
  participant C as Client
  participant A as Auth API
  participant D as User store
  C->>A: POST /token (credentials)
  A->>D: verify password hash
  D-->>A: user + roles
  A-->>C: signed JWT (roles claim)
  C->>A: GET /orders (Bearer)
  A->>A: verify signature, check role
  A-->>C: 200 orders
```
````
