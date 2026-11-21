export * as BuildExecutable from "./executable.js"

import { FSUtil } from "@openbots/util/fs-util"
import { containsDirectory } from "@openbots/util/path"
import { Effect } from "effect"
import path from "node:path"
import type { Plan, Platform, Stack } from "../build.js"
import { Runtime } from "../process/runtime.js"
import { which } from "../util/which.js"
import { canonical } from "./collect.js"

/**
 * Resolves the program a plan runs, without changing what the plan asked for.
 *
 * A declared project wrapper is used only when its canonical path is inside the project and it is
 * runnable on this platform. Everything else must come from the caller's toolchain discovery, so a
 * missing runtime is reported instead of being replaced by another package manager or an install.
 */

export type Resolution =
  | {
      readonly state: "ready"
      readonly stack: Stack
      /** Absolute program path, from the project wrapper or toolchain discovery. */
      readonly executable: string
      /** Absolute working directory the command runs in. */
      readonly cwd: string
    }
  | { readonly state: "missing"; readonly stack: Stack; readonly executable: string }
  | { readonly state: "rejected"; readonly stack: Stack; readonly executable: string; readonly reason: string }

export interface Input {
  readonly plan: Plan
  /** The authorized project root; every path this resolves is checked against it. */
  readonly root: string
  readonly platform: Platform
  readonly fs: FSUtil.Interface
  /** Toolchain discovery. Defaults to the PATH lookup the shell runtime already uses. */
  readonly lookup?: (name: string) => string | undefined
}

export const resolve = Effect.fn("BuildExecutable.resolve")(function* (input: Input) {
  const rejected = (reason: string): Resolution => ({
    state: "rejected",
    stack: input.plan.stack,
    executable: input.plan.executable,
    reason,
  })

  // A root that cannot be canonicalized cannot bound anything, so it is refused instead of being
  // compared lexically against paths that may still name symlinks.
  const root = yield* canonical(input.fs, input.root)
  if (root === undefined) return rejected("project root could not be canonicalized")

  const cwd = yield* inside(input.fs, root, input.plan.build?.cwd ?? input.plan.root)
  if (cwd.state === "outside") return rejected("working directory escapes the project")
  if (cwd.state === "absent") return rejected("working directory does not exist")

  if (!input.plan.wrapper) {
    // A sandboxed command can only run a toolchain from a directory it may be granted, and the host
    // PATH often names a machine-wide install that cannot be granted at all. The confined runtime's
    // own discovery prefers a per-user install, so the planned command names a program the sandbox
    // can actually execute; the PATH lookup remains the fallback where no such discovery exists.
    const located = input.lookup === undefined ? Runtime.locate() : undefined
    return find(
      input.plan,
      cwd.path,
      input.lookup ?? ((name: string) => located?.get(name as Runtime.Name) ?? which(name) ?? undefined),
    )
  }

  const name = input.plan.executable.replace(/^\.\//, "")
  // A wrapper is a file at the project root, never a path: a separator would let the plan name a
  // program anywhere on the machine while still calling itself a project wrapper.
  if (name.includes("/") || name.includes("\\")) return rejected("wrapper must be a file name inside the project")
  if (input.platform === "win32" && !/\.(cmd|bat)$/i.test(name))
    return rejected("Windows cannot run a POSIX wrapper")
  // The converse is refused for the same reason: a `.cmd` file is not a program on a POSIX host, so
  // handing it to an exec call would fail late and be misreported as the project's build failing.
  if (input.platform !== "win32" && /\.(cmd|bat)$/i.test(name))
    return rejected("this platform cannot run a Windows wrapper")

  const wrapper = yield* inside(input.fs, root, name)
  if (wrapper.state === "outside") return rejected("wrapper resolves outside the project")
  if (wrapper.state === "absent") return rejected("declared wrapper is missing")
  const file = yield* input.fs.isFile(wrapper.path)
  if (!file) return rejected("declared wrapper is missing")

  return { state: "ready", stack: input.plan.stack, executable: wrapper.path, cwd: cwd.path } satisfies Resolution
})

/** Resolves every plan in order, so a caller reports missing toolchains separately from outcomes. */
export const resolveAll = Effect.fn("BuildExecutable.resolveAll")(function* (input: {
  readonly plans: ReadonlyArray<Plan>
  readonly root: string
  readonly platform: Platform
  readonly fs: FSUtil.Interface
  readonly lookup?: (name: string) => string | undefined
}) {
  return yield* Effect.forEach(
    input.plans,
    (plan) =>
      resolve({
        plan,
        root: input.root,
        platform: input.platform,
        fs: input.fs,
        ...(input.lookup === undefined ? {} : { lookup: input.lookup }),
      }),
    { concurrency: 1 },
  )
})

function find(plan: Plan, cwd: string, lookup: (name: string) => string | undefined): Resolution {
  const executable = lookup(plan.executable)
  if (executable === undefined) return { state: "missing", stack: plan.stack, executable: plan.executable }

  // Discovery hands back a program on PATH. Anything else would be an unaudited path pretending to be
  // a toolchain, so it is refused rather than run relative to the workspace.
  if (!path.isAbsolute(executable))
    return {
      state: "rejected",
      stack: plan.stack,
      executable: plan.executable,
      reason: "resolved executable is not an absolute path",
    }
  return { state: "ready", stack: plan.stack, executable, cwd }
}

/**
 * Where `relative` lands: inside the project, outside it, or nowhere at all.
 *
 * The lexical check runs first so a path that visibly leaves the project is reported as an escape, and
 * the canonical check runs second so a path that only *appears* to stay inside through a symlink is
 * still refused. An unresolvable path is neither, and a caller must not treat it as either.
 */
const inside = Effect.fnUntraced(function* (fs: FSUtil.Interface, root: string, relative: string) {
  if (path.isAbsolute(relative) || relative.length === 0) return { state: "outside" } as const
  const lexical = path.resolve(root, relative)
  if (!containsDirectory(root, lexical)) return { state: "outside" } as const
  const target = yield* canonical(fs, lexical)
  if (target === undefined) return { state: "absent" } as const
  if (!containsDirectory(root, target)) return { state: "outside" } as const

  return { state: "inside", path: target } as const
})
