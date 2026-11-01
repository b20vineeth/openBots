import { describe, expect, test } from "bun:test"
import type { TaskRow } from "@openbots/client/promise"
import { NONE, projectAgents, sessionOf } from "./agents"
import { AGENT_SESSION, AGENT_TIME, agentRow } from "./fixtures"

const project = (rows: readonly TaskRow[], since?: number) =>
  projectAgents({ rows, parentSessionID: AGENT_SESSION, ...(since === undefined ? {} : { since }) })

describe("projectAgents", () => {
  test("lists only the subagents this conversation started, active work first", () => {
    const rows = [
      agentRow({ id: "ses_b", title: "Finished", state: "completed", startedAt: AGENT_TIME, completedAt: AGENT_TIME + 5 }),
      agentRow({ id: "ses_a", title: "Working", state: "running", startedAt: AGENT_TIME + 10 }),
      agentRow({ id: "ses_c", title: "Waiting", state: "queued" }),
      // Another conversation's child, and a shell this one ran: neither is an agent here.
      agentRow({ id: "ses_x", title: "Elsewhere", state: "running", parent: "ses_other" }),
      { ...agentRow({ id: "sh_1", title: "bun test", state: "running" }), type: "shell" as const },
    ]

    const agents = project(rows)

    expect(agents.rows.map((row) => row.id)).toEqual(["ses_a", "ses_c", "ses_b"])
    expect(agents).toMatchObject({ total: 3, running: 1, queued: 1, completed: 1, failed: 0, cancelled: 0 })
    expect(agents.state).toBe("running")
  })

  test("keeps a previous turn's finished agents out of the card but not its live ones", () => {
    const rows = [
      agentRow({ id: "ses_old", title: "Old", state: "completed", startedAt: AGENT_TIME, completedAt: AGENT_TIME + 5 }),
      agentRow({ id: "ses_live", title: "Live", state: "running", startedAt: AGENT_TIME + 100 }),
      // A queued agent has no start time yet; it still belongs to the turn it waits in.
      agentRow({ id: "ses_wait", title: "Waiting", state: "queued" }),
    ]

    expect(project(rows, AGENT_TIME + 50).rows.map((row) => row.id)).toEqual(["ses_live", "ses_wait"])
  })

  test("reports a stopped run as stopped rather than completed", () => {
    const rows = [
      agentRow({ id: "ses_a", title: "Done", state: "completed", startedAt: AGENT_TIME, completedAt: AGENT_TIME + 5 }),
      agentRow({ id: "ses_b", title: "Stopped", state: "cancelled", startedAt: AGENT_TIME, completedAt: AGENT_TIME + 9 }),
    ]

    expect(project(rows).state).toBe("cancelled")
    // A failure after a success is still a failed batch.
    expect(
      project([rows[0]!, agentRow({ id: "ses_c", title: "Broke", state: "failed", startedAt: AGENT_TIME })]).state,
    ).toBe("failed")
  })

  test("a conversation without children reports nothing and no running work", () => {
    expect(project([])).toEqual(NONE)
    expect(sessionOf(agentRow({ id: "ses_a", title: "Task", state: "running" }))).toBe("ses_a")
  })
})
