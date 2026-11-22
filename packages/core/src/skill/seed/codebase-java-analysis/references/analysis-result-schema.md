# Analysis result schema

One result per question. Serialize it as JSON in a fenced `json` block after a
short prose summary, so it can be copied into a ticket and diffed later.

```json
{
  "analysisID": "cja-2026-11-22-0001",
  "project": { "id": "prj_...", "path": "orders-service" },
  "type": "api-impact",
  "target": "GET /api/orders/{id}",
  "revision": { "branch": "main", "commit": "da534535" },
  "summary": "One or two sentences: the question and the answer.",
  "confirmed": [
    {
      "id": "F1",
      "title": "Missing null check before order total calculation",
      "severity": "high",
      "evidence": [
        { "path": "src/main/java/com/acme/OrderService.java", "line": 84, "symbol": "OrderService.total(Order)" }
      ],
      "detail": "The method dereferences order.getItems() without checking for null; ...",
      "recommendedAction": "Return an empty total or reject the request when items is null."
    }
  ],
  "inferred": [
    {
      "id": "I1",
      "title": "OrderRepository.save may be called twice per request",
      "reason": "Two implementations of OrderWriter exist; the injected one is selected at runtime.",
      "evidence": [{ "path": "src/main/java/com/acme/OrderWriter.java", "line": 12 }]
    }
  ],
  "affectedComponents": [
    { "component": "OrderController.create", "path": "src/main/java/com/acme/OrderController.java", "line": 41 },
    { "component": "OrderService.create", "path": "src/main/java/com/acme/OrderService.java", "line": 63 }
  ],
  "verification": "analyzed",
  "limitations": [
    "Lombok-generated accessors are not part of the Tree-sitter outline.",
    "No test covers OrderService.total; coverage was not measured."
  ]
}
```

## Field rules

- `analysisID`: unique for this run; include the date and a short counter.
- `type`: one of `repository-overview`, `symbol`, `call-flow`, `api`, `business-rule`,
  `defect`, `code-review`, `security`, `performance`, `change-impact`, `git-change`,
  `database`.
- `target`: the endpoint, symbol, stack trace frame, diff range or rule being
  analyzed — exactly as the user asked.
- `revision`: branch and commit from read-only Git output. Never invent a commit.
- `confirmed` vs `inferred`: confirmed requires a resolved reference or code that
  directly shows the behavior. Anything that depends on runtime wiring, reflection,
  configuration or unproven input goes in `inferred`, with the reason.
- `evidence`: at least one `path` + `line` for each finding. `line` is the
  declaration or the statement that matters, not the file start. `symbol` is
  optional but preferred.
- `severity`: `critical` (exploitable or data-destroying), `high` (wrong results,
  security exposure, production failure), `medium` (conditional failure or
  maintainability risk), `low` (style-level correctness), `info`.
- `recommendedAction`: the smallest correction or next diagnostic step. For
  analysis-only requests it is a recommendation, not an edit.
- `limitations`: what was not analyzed and why. An empty list means the analysis
  was complete, which is rarely true in a large repository.

## Verification ladder

Report exactly one, and only the highest state actually reached:

| State | Proof required |
| --- | --- |
| `analyzed` | Sources read and findings cited |
| `defect-identified` | A code path and precondition established |
| `correction-implemented` | An authorized edit exists (not a suggestion) |
| `build-passed` | `build_verify` reported exit 0 for the build command |
| `tests-passed` | `build_verify` reported exit 0 and discovered tests |
| `verified` | The failing case now passes, with the command and test named |
| `not-verified` | No command ran, or it was blocked/denied |

A script exit code, a green build or a modified file does not prove the defect is
fixed.
