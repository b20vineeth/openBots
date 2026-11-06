/**
 * The startup phases a window can be in. One owner drives each transition: preparation reports initializing and
 * restoring, the first-launch flow reports onboarding and workspace creation, and readiness or a failure settles the
 * machine. A transition that is not listed is ignored, so a late callback cannot move a revealed window backwards.
 */
export type StartupPhase =
  | "initializing"
  | "restoring"
  | "onboarding"
  | "creating-workspace"
  | "ready"
  | "recoverable-error"

const transitions: Record<StartupPhase, readonly StartupPhase[]> = {
  initializing: ["restoring", "onboarding", "ready", "recoverable-error"],
  restoring: ["onboarding", "ready", "recoverable-error"],
  onboarding: ["creating-workspace", "ready", "recoverable-error"],
  "creating-workspace": ["onboarding", "ready", "recoverable-error"],
  ready: ["recoverable-error"],
  "recoverable-error": ["ready"],
}

export function canTransition(from: StartupPhase, to: StartupPhase) {
  return from === to || transitions[from].includes(to)
}
