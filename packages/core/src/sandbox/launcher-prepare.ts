/**
 * The one place a launcher is prepared. It reuses an artifact the driver already verifies, rebuilds one
 * whose manifest, hash, source digest or protocol no longer holds, and names the reason when nothing
 * works. Classification is derived from the driver's own failure reasons — `WindowsSandboxDriver.verify`
 * is the authority on what is wrong with an artifact — so this module never inspects bytes itself.
 *
 * Verification is also the readiness contract: an artifact counts as prepared only when the driver has
 * proved its identity, protocol version, one-shot confinement self-test and, where supported, the relay.
 * Starting a process is not evidence of sandbox readiness.
 */

export type LauncherFailureCategory =
  | "missing"
  | "manifest"
  | "integrity"
  | "stale"
  | "protocol"
  | "permission"
  | "execution_refused"
  | "timeout"
  | "readiness"
  | "unsupported"
  | "unknown"

export type LauncherFailure = {
  readonly category: LauncherFailureCategory
  /** The driver's reason, unchanged, so a report and the product name the same thing. */
  readonly reason: string
  readonly message: string
  /** Whether a rebuild of the same source can plausibly fix this artifact. */
  readonly rebuildable: boolean
}

export type Preparation =
  | { readonly status: "verified"; readonly rebuilt: boolean }
  | { readonly status: "blocked"; readonly rebuilt: boolean; readonly failure: LauncherFailure }
  | { readonly status: "unsupported"; readonly detail: string }

const BUILD = "`bun run --cwd packages/core build:sandbox-launcher`"

/** How long to wait for a concurrent build before reporting the artifact as unusable. */
const CONCURRENT_ATTEMPTS = 60
const CONCURRENT_DELAY_MS = 1_000
/** How often a running build proves it still owns its lock. */
const HEARTBEAT_MS = 15_000

/**
 * Names what the driver reported. Only a spawn code names a cause: `EACCES`/`EPERM` are permission
 * failures, while `EUNKNOWN` is an unexplained refusal from CreateProcess and is reported as exactly
 * that. Windows code integrity and Smart App Control commonly produce it, but claiming a policy block
 * without the operating system's own record would be a guess, so the message asks for that evidence
 * instead of asserting it.
 */
export function classifyLauncherFailure(reason: string): LauncherFailure {
  const blocked = /^launcher_blocked(?::(\w+))?$/.exec(reason)
  if (blocked !== null) {
    const code = blocked[1] ?? "unknown"
    if (code === "EACCES" || code === "EPERM")
      return {
        category: "permission",
        reason,
        rebuildable: true,
        message: `Windows refused to start the launcher (${code}). The file is not executable for this user: check its permissions and whether a scanner is holding it open, then rebuild with ${BUILD}.`,
      }
    return {
      category: "execution_refused",
      reason,
      rebuildable: true,
      message: `Windows refused to start the launcher (${code}) without naming a reason. Rebuild with ${BUILD}; if it persists, check the Microsoft-Windows-CodeIntegrity/Operational log for an image block before concluding that application control is the cause.`,
    }
  }
  const byReason: Readonly<Record<string, LauncherFailure>> = {
    launcher_missing: {
      category: "missing",
      reason,
      rebuildable: true,
      message: `The AppContainer launcher is not provisioned. Build it with ${BUILD}.`,
    },
    manifest_missing: {
      category: "manifest",
      reason,
      rebuildable: true,
      message: `The launcher has no manifest, so nothing proves what it contains. Rebuild with ${BUILD}.`,
    },
    manifest_invalid: {
      category: "manifest",
      reason,
      rebuildable: true,
      message: `The launcher manifest is unreadable or incomplete. Rebuild with ${BUILD}.`,
    },
    launcher_source_unrecorded: {
      category: "manifest",
      reason,
      rebuildable: true,
      message: `The launcher manifest does not record the source it was built from, so it cannot be trusted in a checkout. Rebuild with ${BUILD}.`,
    },
    hash_mismatch: {
      category: "integrity",
      reason,
      rebuildable: true,
      message: `The launcher does not match the hash in its manifest. Rebuild with ${BUILD}; do not replace the recorded hash by hand.`,
    },
    launcher_stale: {
      category: "stale",
      reason,
      rebuildable: true,
      message: `The launcher was built from different source than the checkout contains. Rebuild with ${BUILD}.`,
    },
    protocol_unsupported: {
      category: "protocol",
      reason,
      rebuildable: true,
      message: `The launcher speaks a protocol this build cannot drive. Rebuild with ${BUILD}.`,
    },
    launcher_timeout: {
      category: "timeout",
      reason,
      rebuildable: true,
      message: `The launcher did not answer its self-test in time. Rebuild with ${BUILD}; if it persists the host is refusing or stalling confined process creation.`,
    },
  }
  const known = byReason[reason]
  if (known !== undefined) return known
  if (reason === "not_windows")
    return { category: "unsupported", reason, rebuildable: false, message: "The launcher runs on Windows only." }
  if (reason.startsWith("self_test_") || reason.startsWith("stream_"))
    return {
      category: "readiness",
      reason,
      rebuildable: true,
      message: `The launcher started but did not prove confinement (${reason}). Rebuild with ${BUILD}; a build that cannot pass its own allow/deny self-test is not a sandbox.`,
    }
  return {
    category: "unknown",
    reason,
    rebuildable: true,
    message: `The launcher could not be verified (${reason}). Rebuild with ${BUILD} and report the reason if it persists.`,
  }
}

/**
 * Prepares the launcher through the driver's verification. A verified artifact is left alone: rebuilding
 * it on every gate run would produce a new binary each time for no gain, and on Windows a newly written
 * image is re-evaluated by application control. Anything else is rebuilt once and verified again, under a
 * lock so two gates cannot compile over each other.
 */
export async function prepareLauncher(input: {
  readonly platform: string
  readonly verify: () => Promise<{ readonly enforced: boolean; readonly reason?: string }>
  readonly build: () => Promise<{ readonly ok: boolean; readonly output: string }>
  readonly lock: {
    readonly acquire: () => Promise<"acquired" | "busy">
    readonly release: () => Promise<void>
    readonly refresh?: () => Promise<void>
  }
  /** How long to wait for another builder before reporting the artifact unusable. */
  readonly wait?: { readonly attempts: number; readonly delayMs: number }
}): Promise<Preparation> {
  if (input.platform !== "win32") return { status: "unsupported", detail: `no launcher on ${input.platform}` }

  const first = await input.verify()
  if (first.enforced) return { status: "verified", rebuilt: false }

  const failure = classifyLauncherFailure(first.reason ?? "unknown")
  if (!failure.rebuildable) return { status: "blocked", rebuilt: false, failure }

  const held = await input.lock.acquire()
  if (held === "busy") {
    // Someone else is compiling. Their artifact is only usable if it verifies, so wait on the driver
    // rather than on the lock: a partial write never becomes the answer, and a concurrent build that
    // finishes during the wait is reused instead of reported as contended.
    const wait = input.wait ?? { attempts: CONCURRENT_ATTEMPTS, delayMs: CONCURRENT_DELAY_MS }
    for (let attempt = 0; attempt < wait.attempts; attempt++) {
      const concurrent = await input.verify()
      if (concurrent.enforced) return { status: "verified", rebuilt: false }
      await new Promise((resolve) => setTimeout(resolve, wait.delayMs))
    }
    const concurrent = await input.verify()
    if (concurrent.enforced) return { status: "verified", rebuilt: false }
    return {
      status: "blocked",
      rebuilt: false,
      failure: {
        category: "unknown",
        reason: concurrent.reason ?? failure.reason,
        rebuildable: false,
        message: `Another launcher build holds the lock and the artifact still does not verify (${concurrent.reason ?? failure.reason}).`,
      },
    }
  }

  // A build that runs longer than the recovery window keeps proving it is alive; liveness, not the
  // clock, is what protects a lock (see launcher-lock.ts).
  const heartbeat = input.lock.refresh === undefined ? undefined : setInterval(() => void input.lock.refresh?.(), HEARTBEAT_MS)
  try {
    const built = await input.build()
    if (!built.ok)
      return {
        status: "blocked",
        rebuilt: false,
        failure: {
          category: "missing",
          reason: "build_failed",
          rebuildable: false,
          message: `The launcher did not build: ${built.output.trim().slice(0, 400)}`,
        },
      }
    const second = await input.verify()
    if (second.enforced) return { status: "verified", rebuilt: true }
    return { status: "blocked", rebuilt: true, failure: classifyLauncherFailure(second.reason ?? "unknown") }
  } finally {
    if (heartbeat !== undefined) clearInterval(heartbeat)
    await input.lock.release()
  }
}
