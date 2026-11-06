import { preferredNameSchema } from "@openbots/app/settings/preferred-name"
import { Result, Schema } from "effect"

/**
 * A pending flag alone does not mean a fresh install: restored tabs, a deep link or a user-added server all describe
 * someone with existing work, who must skip the welcome step and keep their current startup behavior.
 */
export function shouldStartFirstLaunchDraft(input: {
  initialUrl: string
  routeType: string
  tabs: number
  builtinServersOnly: boolean
  /**
   * The pending launch opened `/new-session` itself, so the draft route and the one tab it created are startup
   * state, not restored work. Without this the redirect hides the welcome step it exists to reach.
   */
  openedFirstDraft?: boolean
}) {
  const routeType = input.openedFirstDraft && input.routeType === "draft" ? "home" : input.routeType
  // Only the single draft this launch opened is discounted: any other tab is still someone's existing work.
  const tabs = input.openedFirstDraft ? Math.max(0, input.tabs - 1) : input.tabs

  return input.initialUrl === "/" && routeType === "home" && tabs === 0 && input.builtinServersOnly
}

export type WelcomeSubmissionResult =
  | { type: "invalid"; message: string }
  | { type: "save-failed"; message: string }
  | { type: "finish-failed" }
  | { type: "workspace-failed" }
  | { type: "completed"; directory: string | null }
  | { type: "busy" }

/**
 * The name is written through the existing profile settings before first launch is completed, so a failed save never
 * leaves an installation marked as onboarded. A single instance both persists and completes, which makes a second
 * click while the first submission is in flight a no-op instead of a duplicate project or draft.
 */
/**
 * Workspace initialization that remembers the directory it was asked to open. First-launch completion runs once, so a
 * failed draft must retry workspace creation only: retrying the whole submission would see an already-completed flag
 * and return no directory to open.
 */
export function createWorkspaceAttempt(open: (directory: string | null) => Promise<void>) {
  let pending: string | null | undefined

  async function run(directory: string | null) {
    pending = directory

    try {
      await open(directory)
      pending = undefined

      return true
    } catch {
      return false
    }
  }

  return {
    get pending() {
      return pending
    },
    run,
    async retry() {
      if (pending === undefined) return false

      return run(pending)
    },
  }
}

export function createWelcomeSubmission(deps: {
  saveName(value: string): Result.Result<string, string>
  flush(): void
  finish(createDefaultProject: boolean): Promise<string | null>
}) {
  let submitting = false

  return {
    get submitting() {
      return submitting
    },
    async submit(raw: string, createDefaultProject: boolean): Promise<WelcomeSubmissionResult> {
      if (submitting) return { type: "busy" }

      const decoded = Schema.decodeUnknownResult(preferredNameSchema)(raw)

      if (Result.isFailure(decoded)) return { type: "invalid", message: decoded.failure.message }

      submitting = true

      try {
        const stored = deps.saveName(decoded.success)

        if (Result.isFailure(stored)) return { type: "save-failed", message: stored.failure }
        deps.flush()

        try {
          const directory = await deps.finish(createDefaultProject)

          return { type: "completed", directory }
        } catch (error) {
          console.error("[desktop-onboarding] first launch completion failed", error)

          return { type: "finish-failed" }
        }
      } finally {
        submitting = false
      }
    },
  }
}
