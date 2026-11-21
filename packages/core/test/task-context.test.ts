import { describe, expect, test } from "bun:test"
import { Schema } from "effect"
import { Agent } from "@openbots/schema/agent"
import { Project } from "@openbots/schema/project"
import { SessionMessage } from "@openbots/schema/session-message"
import { TaskPlan } from "@openbots/schema/task-plan"
import { TaskResult } from "@openbots/schema/task-result"
import { Permission } from "../src/permission"
import { TaskContext } from "../src/session/task-context"

const workspace = { projectID: "prj_alpha", directory: "/work/alpha" }
const planID = TaskPlan.ID.make("plan-exchange")
const id = (value: string) => TaskPlan.TaskID.make(value)

const task = (name: string, dependencies: readonly string[] = [], agent = "build"): TaskPlan.Task => ({
  id: id(name),
  description: `Task ${name}`,
  objective: `Complete ${name}`,
  type: "other",
  agent: Agent.ID.make(agent),
  capabilities: [],
  dependencies: dependencies.map(id),
  expectedOutput: "A short report",
  status: "pending",
  access: "read",
})

const plan = (tasks: readonly TaskPlan.Task[], request = "Investigate auth, then fix it"): TaskPlan.Plan => ({
  id: planID,
  request,
  tasks: [...tasks],
})

const result = (taskID: string, overrides: Partial<TaskResult.Result> = {}): TaskResult.Result => ({
  planID,
  taskID: id(taskID),
  agent: Agent.ID.make("build"),
  status: "completed",
  summary: `summary of ${taskID}`,
  evidence: [],
  changedFiles: [],
  warnings: [],
  conflicts: [],
  ...overrides,
})

/** Renders the prompt one task would receive, using its own dependency declaration. */
const render = (
  value: TaskPlan.Plan,
  name: string,
  dependencies: readonly TaskResult.Result[],
  extra: { readonly permissions?: Permission.Ruleset } = {},
) =>
  TaskContext.render({
    plan: value,
    task: value.tasks.find((candidate) => candidate.id === id(name))!,
    workspace,
    dependencies,
    ...extra,
  })

describe("TaskContext", () => {
  test("tells a task its own objective, the request, and its workspace without the parent conversation", () => {
    const value = plan([task("analyze-auth"), task("analyze-ui")], "Fix sign-in and the settings page")
    const prompt = render(value, "analyze-auth", [])

    expect(prompt.startsWith("You are a subagent spawned by another session.")).toBe(true)
    expect(prompt).toContain("Plan task analyze-auth of plan plan-exchange: Task analyze-auth")
    expect(prompt).toContain("Complete analyze-auth")
    expect(prompt).toContain("Fix sign-in and the settings page")
    expect(prompt).toContain("/work/alpha")
    expect(prompt).toContain("prj_alpha")
    expect(prompt).toContain("A short report")
    // Another task's objective is not part of this task's context.
    expect(prompt).not.toContain("Complete analyze-ui")
    expect(prompt).toContain("depends on no other task")
  })

  test("shares a dependency result with the task that declared it", () => {
    const value = plan([task("analyze-auth"), task("fix-auth", ["analyze-auth"])])
    const prompt = render(value, "fix-auth", [
      result("analyze-auth", {
        summary: "Sessions are signed with an unverified cookie.",
        changedFiles: ["src/auth/session.ts"],
        evidence: [
          { kind: "session", reference: "ses_analyze" },
          { kind: "file", reference: "src/auth/session.ts", note: "cookie issuance" },
        ],
        warnings: ["The test suite has no auth coverage."],
      }),
    ])

    expect(prompt).toContain("### analyze-auth — completed (agent build)")
    expect(prompt).toContain("Sessions are signed with an unverified cookie.")
    expect(prompt).toContain("Changed files: src/auth/session.ts")
    expect(prompt).toContain("session ses_analyze")
    expect(prompt).toContain("file src/auth/session.ts (cookie issuance)")
    expect(prompt).toContain("Warnings: The test suite has no auth coverage.")
  })

  test("shares the same result with every dependent task and nothing else", () => {
    const value = plan([task("analyze-auth"), task("fix-auth", ["analyze-auth"]), task("document", ["analyze-auth"])])
    const shared = [
      result("analyze-auth", { summary: "Auth trusts a client cookie." }),
      result("analyze-ui", { summary: "UI is fine." }),
    ]

    for (const dependent of ["fix-auth", "document"]) {
      const prompt = render(value, dependent, shared)
      expect(prompt).toContain("Auth trusts a client cookie.")
      // A result the task did not declare as a dependency never reaches its prompt.
      expect(prompt).not.toContain("UI is fine.")
    }
  })

  test("bounds a large result and omits what does not fit instead of copying it", () => {
    const value = plan([task("big"), task("also-big"), task("third"), task("join", ["big", "also-big", "third"])])
    const prompt = render(value, "join", [
      result("big", {
        summary: `first ${"x".repeat(20_000)}`,
        changedFiles: Array.from({ length: 60 }, (_, index) => `src/file-${index}.ts`),
        evidence: Array.from({ length: 20 }, (_, index) => ({
          kind: "url" as const,
          reference: `https://example.test/${index}`,
        })),
      }),
      result("also-big", { summary: `second ${"y".repeat(6_000)}` }),
      result("third", { summary: `third ${"z".repeat(6_000)}` }),
    ])

    // Each field is capped, and the block is capped, so the prompt stays small.
    expect(prompt.length).toBeLessThan(9_000)
    expect(prompt).toContain("src/file-19.ts")
    expect(prompt).not.toContain("src/file-20.ts")
    // Two bounded summaries fill the block; the third is named but not repeated.
    expect(prompt).toContain("second y")
    expect(prompt).toContain("third (result omitted for length)")
    expect(prompt).not.toContain("third z")
  })

  test("redacts credentials a task repeated in its summary", () => {
    const value = plan([task("scan"), task("report", ["scan"])])
    const prompt = render(value, "report", [
      result("scan", {
        summary: [
          "Found GITHUB_TOKEN ghp_abcdefghijklmnopqrstuvwxyz0123456789",
          "and AWS key AKIAIOSFODNN7EXAMPLE",
          "and a password=hunter2hunter2 in config",
        ].join(" "),
      }),
    ])

    expect(prompt).not.toContain("ghp_abcdefghijklmnopqrstuvwxyz0123456789")
    expect(prompt).not.toContain("AKIAIOSFODNN7EXAMPLE")
    expect(prompt).not.toContain("hunter2hunter2")
    expect(prompt).toContain("[redacted]")
  })

  test("carries one approved correction into a retry prompt, bounded and redacted", () => {
    const value = plan([task("fix")])
    const prompt = TaskContext.render({
      plan: value,
      task: value.tasks[0]!,
      workspace,
      correction: `Change src/server.ts. token ghp_abcdefghijklmnopqrstuvwxyz0123456789 ${"x".repeat(4_000)}`,
    })

    expect(prompt).toContain("Approved correction from an error investigation")
    expect(prompt).toContain("Change src/server.ts")
    expect(prompt).toContain("limited to that correction")
    expect(prompt).not.toContain("ghp_abcdefghijklmnopqrstuvwxyz0123456789")
    expect(prompt).toContain("[redacted]")
    // The correction is capped independently of its source.
    expect(prompt.length).toBeLessThan(4_000)
  })

  test("withholds file references the receiving agent may not read", () => {
    const value = plan([task("scan"), task("report", ["scan"])])
    const prompt = render(
      value,
      "report",
      [
        result("scan", {
          changedFiles: ["src/app.ts", "secret/key.ts"],
          evidence: [
            { kind: "file", reference: "src/app.ts" },
            { kind: "file", reference: "secret/key.ts" },
          ],
        }),
      ],
      { permissions: [{ action: "read", resource: "secret/**", effect: "deny" }] },
    )

    expect(prompt).toContain("src/app.ts")
    expect(prompt).not.toContain("secret/key.ts")
    expect(prompt).toContain("withheld by your permissions")
  })

  test("never shares a result from another project or another plan", () => {
    const value = plan([task("one"), task("two"), task("join", ["one", "two"])])
    const prompt = render(value, "join", [
      result("one", { projectID: Project.ID.make("prj_beta"), summary: "from another project" }),
      result("two", { planID: TaskPlan.ID.make("other-plan"), summary: "from another plan" }),
    ])

    expect(prompt).not.toContain("from another project")
    expect(prompt).not.toContain("from another plan")
    expect(prompt).toContain("one (belongs to another project)")
    expect(prompt).toContain("two (belongs to another plan)")
  })

  test("reports a dependency whose result is missing", () => {
    const value = plan([task("analyze"), task("fix", ["analyze"])])
    const prompt = render(value, "fix", [])

    expect(prompt).toContain("Not shared: analyze (no result was recorded).")
  })

  test("reads changed files from a child session's completed tool calls", () => {
    const messages = [
      assistant([
        tool("write", { path: "src/new.ts" }),
        tool("edit", { path: "src/app.ts" }),
        tool("patch", { patchText: patch("src/patch.ts", "src/moved.ts") }),
        tool("edit", { path: "src/app.ts" }),
        // A call that did not complete changed nothing, so it is not reported.
        tool("write", { path: "src/incomplete.ts" }, { status: "running" }),
        tool("read", { path: "src/read-only.ts" }),
      ]),
    ]

    expect(TaskContext.changes(messages)).toEqual(["src/new.ts", "src/app.ts", "src/patch.ts", "src/moved.ts"])
  })

  test("reads build and test evidence from a completed build verification", () => {
    const messages = [
      assistant([
        // The source change happened before the verification, so the result still describes it.
        tool("write", { path: "src/Calculator.java" }, { status: "completed" }, {}),
        tool(
          "build_verify",
          { directory: "." },
          { status: "completed" },
          {
            status: "failed",
            evidence: [
              {
                kind: "command",
                reference: "mvn -B verify",
                note: "maven, build, failed, failed_build, exit 1, 800ms",
                status: "failed",
              },
              {
                kind: "unit_test",
                reference: "maven: the mvn toolchain is not available",
                status: "not_run",
              },
            ],
          },
        ),
        // A verification that never finished produced nothing durable.
        tool("build_verify", { directory: "." }, { status: "running" }, { evidence: [] }),
      ]),
    ]

    expect(TaskContext.executions(messages)).toEqual([
      {
        kind: "command",
        reference: "mvn -B verify",
        note: "maven, build, failed, failed_build, exit 1, 800ms",
        status: "failed",
      },
      {
        kind: "unit_test",
        reference: "maven: the mvn toolchain is not available",
        status: "not_run",
      },
    ])
  })

  test("does not count a build that finished before a later source change", () => {
    const passed = { status: "passed", evidence: [{ kind: "unit_test", reference: "bun test" }] }
    const messages = [
      assistant([
        tool("build_verify", { directory: "." }, { status: "completed" }, passed),
        // The build now describes a tree the edit replaced, so it is not current verification.
        tool("write", { path: "src/calculator.ts" }),
      ]),
    ]

    expect(TaskContext.executions(messages)).toEqual([])
  })

  test("counts a verification that ran after the last source change", () => {
    const passed = { status: "passed", evidence: [{ kind: "unit_test", reference: "bun test" }] }
    const messages = [
      assistant([
        tool("build_verify", { directory: "." }, { status: "completed" }, passed),
        tool("edit", { path: "src/calculator.ts" }),
        tool("build_verify", { directory: "." }, { status: "completed" }, passed),
      ]),
    ]

    expect(TaskContext.executions(messages)).toEqual([{ kind: "unit_test", reference: "bun test" }])
  })

  test("keeps a passing build for a documentation-only change", () => {
    const passed = { status: "passed", evidence: [{ kind: "command", reference: "bun run build" }] }
    const messages = [
      assistant([
        tool("build_verify", { directory: "." }, { status: "completed" }, passed),
        tool("write", { path: "README.md" }),
        tool("edit", { path: "docs/architecture.mdx" }),
      ]),
    ]

    expect(TaskContext.executions(messages)).toEqual([{ kind: "command", reference: "bun run build" }])
  })

  test("keeps the corrected rerun and drops the stale failed attempt", () => {
    const evidence = [{ kind: "command", reference: "bun run build" }]
    const messages = [
      assistant([
        tool("build_verify", { directory: "." }, { status: "completed" }, { status: "failed", evidence: [{ ...evidence[0], status: "failed" }] }),
        tool("edit", { path: "src/broken.ts" }),
        tool("build_verify", { directory: "." }, { status: "completed" }, { status: "passed", evidence }),
      ]),
    ]

    // Only the rerun speaks for the tree that now exists; the earlier failure stays in the transcript.
    expect(TaskContext.executions(messages)).toEqual([{ kind: "command", reference: "bun run build" }])
  })

  test("reads durable Playwright runs from a child session's completed tool calls", () => {
    const run = {
      status: "failed",
      passed: 3,
      failed: 1,
      skipped: 0,
      total: 4,
      artifacts: 2,
      runFile: ".openbots/playwright/runs/exec_1/execution.json",
    }
    const messages = [
      assistant([
        tool("playwright_run_tests", { path: "e2e/login.spec.ts" }, { status: "completed" }, run),
        // The same run reported twice is still one evidence pointer.
        tool("playwright_run_tests", { path: "e2e/login.spec.ts" }, { status: "completed" }, run),
        // A run that persisted no result file cannot be re-read, so it is not evidence.
        tool("playwright_run_tests", { path: "e2e/other.spec.ts" }, { status: "completed" }, { status: "passed" }),
        // A run that never finished produced nothing durable.
        tool("playwright_run_tests", { path: "e2e/slow.spec.ts" }, { status: "running" }, run),
        // A run with no failures is recorded without the failed mark.
        tool(
          "playwright_run_tests",
          { path: "e2e/home.spec.ts" },
          { status: "completed" },
          {
            status: "passed",
            passed: 2,
            failed: 0,
            skipped: 1,
            total: 3,
            artifacts: 0,
            runFile: ".openbots/playwright/runs/exec_2/execution.json",
          },
        ),
      ]),
    ]

    expect(TaskContext.executions(messages)).toEqual([
      {
        kind: "e2e_test",
        reference: ".openbots/playwright/runs/exec_1/execution.json",
        note: "failed, 3/4 passed, 1 failed, 0 skipped, 2 artifacts",
        status: "failed",
      },
      {
        kind: "e2e_test",
        reference: ".openbots/playwright/runs/exec_2/execution.json",
        note: "passed, 2/3 passed, 0 failed, 1 skipped, 0 artifacts",
        status: "recorded",
      },
    ])
  })
})

/** Messages are built from their encoded form, the same shape a stored transcript holds. */
type EncodedContent = Schema.Schema.Type<typeof SessionMessage.AssistantContentEncoded>

function assistant(content: readonly EncodedContent[]): SessionMessage.Info {
  return Schema.decodeUnknownSync(SessionMessage.Assistant)({
    id: "msg_1",
    type: "assistant",
    agent: "build",
    model: { providerID: "test", id: "test" },
    content,
    time: { created: 0 },
  })
}

function tool(
  name: string,
  input: Readonly<Record<string, unknown>>,
  state: { readonly status: "completed" | "running" } = { status: "completed" },
  metadata: Readonly<Record<string, Schema.Json>> = {},
): EncodedContent {
  return {
    type: "tool" as const,
    id: `tool_${name}`,
    name,
    state:
      state.status === "completed"
        ? {
            status: "completed" as const,
            input,
            content: [{ type: "text" as const, text: "ok" }],
            ...(Object.keys(metadata).length === 0 ? {} : { metadata }),
          }
        : { status: "running" as const, input, metadata: {} },
    time: { created: 0 },
  }
}

function patch(...paths: readonly string[]) {
  return [
    "*** Begin Patch",
    ...paths.map((path) => [`*** Add File: ${path}`, "+content"].join("\n")),
    "*** End Patch",
  ].join("\n")
}
