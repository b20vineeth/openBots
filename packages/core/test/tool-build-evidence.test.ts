import { describe, expect, test } from "bun:test"
import type { BuildExecute } from "../src/build/execute.js"
import { BuildTool } from "../src/tool/plugin/build.js"

/**
 * Durable evidence built from one `build_verify` run.
 *
 * The defect this covers: a command that started and was then blocked (cancelled, unstartable, found
 * no tests) produced an execution record and a second record from its own check, so one run appeared
 * twice in File Activity and the task report. A command the planner refused never started, so it has
 * no execution record and must still be reported once, as `not_run`.
 */

const execution = (input: {
  readonly id: string
  readonly kind: "build" | "test"
  readonly index: number
  readonly status: "passed" | "failed" | "blocked" | "not_run" | "running"
  readonly classification: BuildExecute.Classification
}): BuildExecute.Execution => ({
  id: input.id,
  kind: input.kind,
  index: input.index,
  stack: "bun",
  command: "bun test",
  cwd: "D:/project",
  timeout: 1_000,
  status: input.status,
  classification: input.classification,
  duration: 12,
  output: "",
  at: 1,
})

const check = (input: { readonly id: string; readonly method: "build" | "test"; readonly status: "blocked" | "failed" }) => ({
  planID: "plan-1" as never,
  id: input.id,
  method: input.method,
  expected: "the command runs",
  actual: "bun test",
  status: input.status,
  mandatory: true,
  at: 1,
})

describe("build evidence", () => {
  test("records a blocked execution once, not once per record it produced", () => {
    const cancelled = execution({ id: "run-1", kind: "test", index: 2, status: "blocked", classification: "cancelled" })
    const evidence = BuildTool.evidenceOf({
      executions: [cancelled],
      checks: [check({ id: "build-test-2", method: "test", status: "blocked" })],
    })

    expect(evidence).toHaveLength(1)
    expect(evidence[0]).toMatchObject({ kind: "unit_test", reference: "bun test", status: "not_run" })
  })

  test("still records a command the planner refused, which never produced an execution", () => {
    const evidence = BuildTool.evidenceOf({
      executions: [],
      checks: [check({ id: "build-build-0", method: "build", status: "blocked" })],
    })

    expect(evidence).toHaveLength(1)
    expect(evidence[0]).toMatchObject({ status: "not_run", reference: "bun test" })
  })

  test("keeps legitimate retries of the same command as separate runs", () => {
    const first = execution({ id: "run-a", kind: "test", index: 0, status: "failed", classification: "failed_tests" })
    const second = execution({ id: "run-b", kind: "test", index: 0, status: "passed", classification: "passed" })
    const evidence = BuildTool.evidenceOf({ executions: [first, second], checks: [] })

    expect(evidence).toHaveLength(2)
    expect(evidence.map((item) => item.status)).toEqual(["failed", "recorded"])
    expect(evidence[0]?.note).toContain("run run-a")
    expect(evidence[1]?.note).toContain("run run-b")
  })
})
