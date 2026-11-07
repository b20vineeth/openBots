import { createSignal } from "solid-js"
import type { RequirementClarification } from "@openbots/client/promise"
import { useServerSDK } from "@/runtime/server/client"
import { showToast } from "@/shell/notifications/toast"

/**
 * The clarification a conversation currently owes the gate.
 *
 * The panel reads the server's derived view rather than reconstructing readiness locally, so what it
 * shows and what the planner obeys cannot disagree. Answers carry the version the user was looking
 * at, and a refused answer leaves the stored specification untouched.
 */
export type ClarificationAnswer = {
  readonly questionID: string
  readonly values: ReadonlyArray<string>
  readonly skipped: boolean
}

export function createRequirementRequest(input: {
  readonly sessionID: () => string | undefined
  readonly connected: () => boolean
}) {
  const serverSDK = useServerSDK()
  const [state, setState] = createSignal<RequirementClarification | undefined>()
  const [loading, setLoading] = createSignal(false)
  const [failed, setFailed] = createSignal(false)
  const [busy, setBusy] = createSignal(false)

  const load = async () => {
    const sessionID = input.sessionID()
    if (!sessionID || !input.connected()) return
    setLoading(true)
    setFailed(false)
    try {
      const result = await serverSDK.api.requirement.get({ sessionID })
      setState(result.data ?? undefined)
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }

  const answer = async (answers: ReadonlyArray<ClarificationAnswer>) => {
    const current = state()
    if (current === undefined || busy()) return
    setBusy(true)
    try {
      const result = await serverSDK.api.requirement.answer({
        sessionID: current.sessionID,
        specID: current.specID,
        expectedVersion: current.version,
        answers: answers.map((item) => ({ ...item, values: [...item.values] })),
      })
      setState(result.data)
      return result.data
    } catch (error) {
      // A stale version is refused rather than overwriting a newer decision; reloading is what tells
      // the user which questions are actually still open.
      void load()
      showToast({
        title: "Clarification could not be recorded",
        description: error instanceof Error ? error.message : String(error),
      })
    } finally {
      setBusy(false)
    }
  }

  const cancel = async () => {
    const current = state()
    if (current === undefined || busy()) return
    setBusy(true)
    try {
      const result = await serverSDK.api.requirement.cancel({ sessionID: current.sessionID, specID: current.specID })
      setState(result.data)
    } catch (error) {
      showToast({
        title: "Clarification could not be cancelled",
        description: error instanceof Error ? error.message : String(error),
      })
    } finally {
      setBusy(false)
    }
  }

  /** A cancelled specification stays visible for review but never asks anything again. */
  const pending = () => {
    const view = state()
    return view !== undefined && view.state !== "cancelled" && !view.executable
  }

  return { state, loading, failed, busy, load, answer, cancel, pending }
}
