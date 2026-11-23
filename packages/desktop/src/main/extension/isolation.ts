export * as Isolation from "./isolation.js"

/**
 * Whether installed extension code may execute.
 *
 * An installed archive is untrusted: its bundle is only as safe as the boundary it runs behind. The
 * desktop main process is not that boundary, because a bundle evaluated there can require Electron
 * and Node builtins and reach the machine without any capability check. Until a verified separate
 * process with an OS restriction and a capability-scoped SDK bridge exists, installed main entries
 * are refused instead of being run unsandboxed. Built-ins ship inside the app and are unaffected.
 */
export type Status =
  | { readonly available: true; readonly mode: "process"; readonly reason?: undefined }
  | { readonly available: false; readonly mode: "blocked"; readonly reason: string }

const blocked: Status = {
  available: false,
  mode: "blocked",
  reason:
    "Installed extensions are not executed in this build: no verified process boundary is available, and running them in the desktop main process would grant unrestricted Electron and Node access.",
}

/** The current boundary. A future isolated runner replaces this answer only after it verifies itself. */
export function status(): Status {
  return blocked
}
