# Architecture patterns

Complete Mermaid blocks. Remove every component the user did not ask for, and relabel anything you
did not verify.

## Layered API

```mermaid
flowchart TB
  subgraph edge["Edge"]
    cdn["CDN"]
    gw["API Gateway"]
  end
  subgraph app["Application"]
    api["REST controllers"]
    svc["Domain services"]
    repo["Repositories"]
  end
  subgraph data["Data"]
    db[("PostgreSQL")]
    cache[("Redis")]
  end
  cdn --> gw
  gw -->|HTTPS/JSON| api
  api --> svc
  svc --> repo
  repo -->|SQL| db
  svc -->|cache-aside| cache
```

## Spring Boot microservices with Kafka

```mermaid
flowchart LR
  client(["Client"]) -->|HTTPS| gw["Spring Cloud Gateway"]
  gw -->|/orders| orders["Orders service"]
  gw -->|/billing| billing["Billing service"]
  gw -->|/inventory| inventory["Inventory service"]
  orders -->|JDBC| pg[("PostgreSQL")]
  billing -->|JDBC| pg
  inventory -->|Lettuce| redis[("Redis")]
  orders -->|"order.created"| kafka[["Kafka"]]
  kafka --> billing
  kafka --> inventory
```

A gateway that fans out to services is a `flowchart LR`; the service internals belong in a separate
diagram.

## Event-driven pipeline

```mermaid
flowchart LR
  producer["Order API"] -->|"order.created"| topic[["orders"]]
  topic --> consumer["Fulfilment consumer"]
  consumer -->|write| db[("PostgreSQL")]
  consumer -.->|"order.failed (retry)"| retry[["orders.retry"]]
  retry --> consumer
```

Dashed edges are retries or compensations; say so in a line below the diagram.

## AWS serverless

```mermaid
flowchart LR
  user(["Client"]) -->|HTTPS| cf["CloudFront"]
  cf --> api["API Gateway"]
  api --> fn["Lambda: orders"]
  fn -->|"objects"| s3[("S3")]
  fn -->|SQL| rds[("RDS")]
  fn -->|"events"| sqs[["SQS"]]
```

Only draw services the user named. Do not add IAM, VPC or monitoring unless asked.

## Database architecture

```mermaid
erDiagram
  TENANT ||--o{ PROJECT : owns
  PROJECT ||--o{ SESSION : contains
  SESSION ||--o{ MESSAGE : holds
  TENANT {
    uuid id PK
    string name
  }
  PROJECT {
    uuid id PK
    uuid tenant_id FK
    string directory
  }
```

## Authentication and authorization flow

```mermaid
sequenceDiagram
  autonumber
  participant U as User
  participant A as Auth service
  participant S as Resource service
  U->>A: credentials
  A-->>U: access token + refresh token
  U->>S: request with Bearer token
  S->>S: verify signature and expiry
  S->>S: check role claim
  alt authorized
    S-->>U: 200
  else missing role
    S-->>U: 403
  end
```

## CI/CD pipeline

```mermaid
flowchart LR
  push["push / pull request"] --> lint["lint"]
  push --> typecheck["typecheck"]
  lint --> build["build"]
  typecheck --> build
  build --> test["unit tests"]
  build --> e2e["E2E tests"]
  test --> publish{"main?"}
  e2e --> publish
  publish -->|yes| deploy["deploy"]
  publish -->|no| stop["stop"]
```

## Agent orchestration

```mermaid
flowchart TB
  prompt(["User request"]) --> router["Router"]
  router -->|single step| agent["Agent"]
  router -->|decompose| planner["Planner"]
  planner --> a1["Agent: research"]
  planner --> a2["Agent: implement"]
  planner --> a3["Agent: verify"]
  a1 --> merge["Result merge"]
  a2 --> merge
  a3 --> merge
  merge --> reply(["Reply"])
  agent --> tools["Tool runtime"]
  merge --> tools
```

## MCP and UTCP integration

```mermaid
flowchart LR
  agent["Agent"] -->|tool call| host["MCP host"]
  host -->|stdio| local[["Local MCP server"]]
  host -->|HTTP| remote[["Remote MCP server"]]
  agent -->|UTCP manifest| utcp["UTCP loader"]
  utcp -->|HTTP| api[["External HTTP tool"]]
```

Draw `agent -> host -> server` in the direction a call actually travels; the server never calls the
agent unless the protocol says so.

## Multi-provider AI routing

```mermaid
flowchart LR
  request(["Completion request"]) --> router["Provider router"]
  router -->|primary, healthy| p1["Provider A"]
  router -.->|fallback| p2["Provider B"]
  p1 -->|usage| meter["Usage and cost"]
  p2 -->|usage| meter
  meter --> ledger[("Usage store")]
```

Dashed edges mark fallback paths, not failures.

## Legend convention

When a diagram mixes states, either suffix the label or add one line under the block:

```text
Plain: existing · `(new)`: proposed · `(optional)`: optional · `(assumed)`: not verified
```
