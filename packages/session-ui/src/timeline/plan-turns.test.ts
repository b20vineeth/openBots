import { describe, expect, test } from "bun:test"
import type { SessionMessageInfo } from "@openbots/client/promise"
import { Timeline } from "./projection"

const user = (id: string, text: string, at: number) =>
  ({ id, type: "user", text, time: { created: at } }) satisfies SessionMessageInfo

const synthetic = (id: string, text: string, at: number) =>
  ({ id, type: "synthetic", text, time: { created: at } }) satisfies SessionMessageInfo

const assistant = (id: string, text: string, at: number) =>
  ({
    id,
    type: "assistant",
    agent: "build",
    model: { id: "model", providerID: "provider" },
    content: [{ type: "text", text }],
    time: { created: at, completed: at + 1 },
  }) satisfies SessionMessageInfo

const idle = (id: string, at: number) =>
  ({ id, type: "idle", outcome: "succeeded", time: { created: at } }) satisfies SessionMessageInfo

const announced = (planID: string) => `<task-plan id="${planID}" tasks="2">\nA proposed decomposition.`

const settled = (planID: string) => `<task-plan-result plan="${planID}" state="completed">\nDone.`

describe("plan ownership by turn", () => {
  test("binds a plan to the turn that announced it, not to a later follow-up", () => {
    const result = Timeline.constructSessionMessageRows(
      [
        user("msg_ask", "Create the employee API, then add tests.", 1),
        synthetic("msg_plan", announced("plan_a"), 2),
        assistant("msg_reply", "Plan recorded.", 3),
        idle("msg_idle", 4),
        user("msg_follow", "Thanks, what does the endpoint return?", 5),
        assistant("msg_follow_reply", "JSON.", 6),
        idle("msg_follow_idle", 7),
      ],
      true,
      { type: "idle" },
    )

    expect(result.planIDsByUserMessageID.get("msg_ask")).toEqual(["plan_a"])
    // The follow-up turn owns no plan, so it renders no checklist of its own.
    expect(result.planIDsByUserMessageID.get("msg_follow")).toBeUndefined()
  })

  test("keeps one entry per plan when the announcement and its result repeat it", () => {
    const result = Timeline.constructSessionMessageRows(
      [
        user("msg_ask", "Create the employee API, then add tests.", 1),
        synthetic("msg_plan", announced("plan_a"), 2),
        assistant("msg_reply", `${settled("plan_a")}\n\nThe work is finished.`, 3),
        idle("msg_idle", 4),
      ],
      true,
      { type: "idle" },
    )

    expect(result.planIDsByUserMessageID.get("msg_ask")).toEqual(["plan_a"])
  })

  test("keeps two legitimate plans in the turns that produced them", () => {
    const result = Timeline.constructSessionMessageRows(
      [
        user("msg_first", "Create the employee API, then add tests.", 1),
        synthetic("msg_first_plan", announced("plan_a"), 2),
        assistant("msg_first_reply", "Plan recorded.", 3),
        idle("msg_first_idle", 4),
        user("msg_second", "Add pagination, then document it.", 5),
        synthetic("msg_second_plan", announced("plan_b"), 6),
        assistant("msg_second_reply", "Second plan recorded.", 7),
        idle("msg_second_idle", 8),
      ],
      true,
      { type: "idle" },
    )

    expect(result.planIDsByUserMessageID.get("msg_first")).toEqual(["plan_a"])
    expect(result.planIDsByUserMessageID.get("msg_second")).toEqual(["plan_b"])
  })

  test("attributes a plan announcement that arrives after an assistant step to the same turn", () => {
    const result = Timeline.constructSessionMessageRows(
      [
        user("msg_ask", "Investigate, then fix the retry path.", 1),
        assistant("msg_step", "Checking the retry path.", 2),
        synthetic("msg_plan", announced("plan_c"), 3),
        assistant("msg_reply", "Plan recorded.", 4),
        idle("msg_idle", 5),
      ],
      true,
      { type: "idle" },
    )

    expect(result.planIDsByUserMessageID.get("msg_ask")).toEqual(["plan_c"])
  })
})
