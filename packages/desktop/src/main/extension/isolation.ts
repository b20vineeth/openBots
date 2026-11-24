export * as Isolation from "./isolation.js"

/**
 * Whether installed extension code may execute.
 *
 * An installed archive is untrusted: its bundle is only as safe as the boundary it runs behind. The
 * desktop main process is not that boundary. A verified Windows AppContainer runtime sets this to
 * `available` after its own self-test; every other platform, or any failed check, stays blocked and
 * the archive is refused instead of being run unsandboxed.
 */
export type Status =
  | { readonly available: true; readonly mode: "process"; readonly reason?: undefined }
  | { readonly available: false; readonly mode: "blocked"; readonly reason: string }

let current: Status = {
  available: false,
  mode: "blocked",
  reason:
    "Installed extensions are not executed until an isolated runtime verifies its execution boundary.",
}

/** The current boundary. */
export function status(): Status {
  return current
}

/** Records a verified process boundary. Only the runtime that passed its self-test calls this. */
export function set(status: { readonly available: true; readonly mode: "process" }) {
  current = { available: status.available, mode: status.mode }
}

/** Keeps installed execution disabled with an actionable reason. */
export function block(reason: string) {
  current = { available: false, mode: "blocked", reason }
}

/** Whether installed archives may run now. */
export function available() {
  return current.available
}
