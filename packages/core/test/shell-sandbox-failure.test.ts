import { describe, expect, test } from "bun:test"
import { failureReason } from "@openbots/core/shell/sandbox"

describe("launcher failure classification", () => {
  test("reports termination as a signal, not as an invalid response", () => {
    // A null exit code means the process was killed: this is what a caller deadline or a job
    // teardown produces, and it must not be mistaken for a launcher that answered with garbage.
    const reason = failureReason(null, "SIGTERM", "")

    expect(reason).toBe("launcher_terminated: signal SIGTERM")
    expect(reason).not.toContain("invalid_response")
  })

  test("keeps an unknown signal honest instead of guessing one", () => {
    expect(failureReason(null, null, "")).toBe("launcher_terminated: signal unknown")
  })

  test("classifies an exit without a response as an invalid response", () => {
    expect(failureReason(3, null, "")).toBe("launcher_invalid_response: exit 3")
    expect(failureReason(0, null, "")).toBe("launcher_invalid_response: exit 0")
  })

  test("carries the launcher's stderr so the reason is actionable", () => {
    expect(failureReason(4, null, "Unhandled exception\n")).toBe("launcher_invalid_response: exit 4 Unhandled exception")
    expect(failureReason(null, "SIGKILL", "job object closed\n")).toBe(
      "launcher_terminated: signal SIGKILL job object closed",
    )
  })

  test("does not fabricate a reason when there is no stderr", () => {
    expect(failureReason(3, null, "   \n ")).toBe("launcher_invalid_response: exit 3")
  })
})
