import { describe, expect, it } from "bun:test"
import { Effect } from "effect"
import { SessionID } from "@openbots/schema/session-id"
import { ProjectID } from "@openbots/schema/project-id"
import { BrowserSecurityController, isValidTransition } from "../src/security.js"

describe("BrowserSecurityController", () => {
  const sessionA = SessionID.make("ses_00000000000000000000000001")
  const sessionB = SessionID.make("ses_00000000000000000000000002")
  const projectA = ProjectID.make("proj_00000000000000000000000001")
  const projectB = ProjectID.make("proj_00000000000000000000000002")

  it("creates a browser session associated with project and chat", () => {
    const controller = new BrowserSecurityController()
    const instance = controller.getOrCreate(sessionA, projectA)

    expect(instance.sessionID).toBe(sessionA)
    expect(instance.projectID).toBe(projectA)
    expect(instance.ownership).toBe("AI_CONTROL")
    expect(instance.partition).toContain("openbots-browser-chat-")
    expect(instance.generation).toBe(1)
    expect(instance.disposed).toBe(false)
  })

  it("prevents cross-project browser access", () => {
    const controller = new BrowserSecurityController()
    controller.getOrCreate(sessionA, projectA)

    expect(() => {
      controller.getOrCreate(sessionA, projectB)
    }).toThrow("Cross-project access denied")

    const authResult = Effect.runSyncExit(
      controller.authorizeOperation({
        sessionID: sessionA,
        projectID: projectB,
        caller: "agent",
        operation: "navigate",
      }),
    )
    expect(authResult._tag).toBe("Failure")
  })

  it("prevents cross-chat browser access", () => {
    const controller = new BrowserSecurityController()
    controller.getOrCreate(sessionA, projectA)

    const authResult = Effect.runSyncExit(
      controller.authorizeOperation({
        sessionID: sessionB,
        caller: "agent",
        operation: "navigate",
      }),
    )
    expect(authResult._tag).toBe("Failure")
  })

  it("manages valid ownership state transitions and generation bumps", () => {
    const controller = new BrowserSecurityController()
    const instance = controller.getOrCreate(sessionA, projectA)

    expect(isValidTransition("AI_CONTROL", "USER_CONTROL")).toBe(true)
    expect(isValidTransition("USER_CONTROL", "AI_CONTROL")).toBe(true)
    expect(isValidTransition("AI_CONTROL", "STOPPED")).toBe(true)
    expect(isValidTransition("USER_CONTROL", "STOPPED")).toBe(true)
    expect(isValidTransition("STOPPED", "AI_CONTROL")).toBe(true)
    expect(isValidTransition("STOPPED", "USER_CONTROL")).toBe(true)

    // AI_CONTROL -> USER_CONTROL
    Effect.runSync(controller.transition(sessionA, "USER_CONTROL"))
    expect(instance.ownership).toBe("USER_CONTROL")
    expect(instance.generation).toBe(2)

    // USER_CONTROL blocks AI operations
    const aiBlocked = Effect.runSyncExit(
      controller.authorizeOperation({
        sessionID: sessionA,
        caller: "agent",
        operation: "click",
      }),
    )
    expect(aiBlocked._tag).toBe("Failure")

    // User can still operate in USER_CONTROL
    const userAllowed = Effect.runSyncExit(
      controller.authorizeOperation({
        sessionID: sessionA,
        caller: "user",
        operation: "click",
      }),
    )
    expect(userAllowed._tag).toBe("Success")

    // USER_CONTROL -> STOPPED
    Effect.runSync(controller.transition(sessionA, "STOPPED"))
    expect(instance.ownership).toBe("STOPPED")
    expect(instance.generation).toBe(3)

    // STOPPED blocks AI operations
    const aiStopped = Effect.runSyncExit(
      controller.authorizeOperation({
        sessionID: sessionA,
        caller: "agent",
        operation: "scroll",
      }),
    )
    expect(aiStopped._tag).toBe("Failure")

    // STOPPED -> AI_CONTROL resumes
    Effect.runSync(controller.transition(sessionA, "AI_CONTROL"))
    expect(instance.ownership).toBe("AI_CONTROL")

    const aiResumed = Effect.runSyncExit(
      controller.authorizeOperation({
        sessionID: sessionA,
        caller: "agent",
        operation: "snapshot",
      }),
    )
    expect(aiResumed._tag).toBe("Success")
  })

  it("cancels pending operations on takeover and rejects stale generation tokens", () => {
    const controller = new BrowserSecurityController()
    const instance = controller.getOrCreate(sessionA, projectA)

    const abort = new AbortController()
    controller.registerPending(sessionA, "req_1", abort)

    // Transitioning ownership to USER_CONTROL must abort pending
    Effect.runSync(controller.transition(sessionA, "USER_CONTROL"))
    expect(abort.signal.aborted).toBe(true)

    // Return to AI
    Effect.runSync(controller.transition(sessionA, "AI_CONTROL"))

    // Attempting an action with the old generation token (1) must fail
    const staleResult = Effect.runSyncExit(
      controller.authorizeOperation(
        {
          sessionID: sessionA,
          caller: "agent",
          operation: "click",
        },
        1, // stale token
      ),
    )
    expect(staleResult._tag).toBe("Failure")

    // Current token succeeds
    const freshResult = Effect.runSyncExit(
      controller.authorizeOperation(
        {
          sessionID: sessionA,
          caller: "agent",
          operation: "click",
        },
        instance.generation,
      ),
    )
    expect(freshResult._tag).toBe("Success")
  })

  it("enforces navigation restrictions and security boundaries", () => {
    const controller = new BrowserSecurityController()

    // HTTP / HTTPS allowed
    expect(Effect.runSync(controller.validateNavigation("https://example.com/login"))).toBe(
      "https://example.com/login",
    )
    expect(Effect.runSync(controller.validateNavigation("http://localhost:3000"))).toBe("http://localhost:3000/")
    expect(Effect.runSync(controller.validateNavigation("about:blank"))).toBe("about:blank")

    // Disallowed schemes
    expect(Effect.runSyncExit(controller.validateNavigation("file:///etc/passwd"))._tag).toBe("Failure")
    expect(Effect.runSyncExit(controller.validateNavigation("javascript:alert(1)"))._tag).toBe("Failure")
    expect(Effect.runSyncExit(controller.validateNavigation("data:text/html,test"))._tag).toBe("Failure")

    // Embedded credentials rejected
    expect(Effect.runSyncExit(controller.validateNavigation("https://user:pass@example.com"))._tag).toBe("Failure")
  })

  it("disposes sessions cleanly and idempotently", () => {
    const controller = new BrowserSecurityController()
    controller.getOrCreate(sessionA, projectA)
    controller.getOrCreate(sessionB, projectA)

    controller.dispose(sessionA)
    expect(controller.get(sessionA)).toBeUndefined()
    expect(controller.get(sessionB)).toBeDefined()

    // Idempotent
    expect(() => controller.dispose(sessionA)).not.toThrow()

    // Dispose by project
    controller.disposeProject(projectA)
    expect(controller.get(sessionB)).toBeUndefined()
  })
})
