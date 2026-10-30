export * as Protection from "./protection.js"

/**
 * Protected-path and uncommitted-work policy for model-driven mutations.
 *
 * Every tool that can change a file asserts here before it writes, so one rule
 * set covers `write`, `edit` and `patch`. The policy comes from workspace
 * config; the uncommitted baseline is the repository's own working-tree state,
 * captured before the first mutation of the session.
 *
 * Protected paths are refused, not asked for, unless the workspace opts into
 * approval: an unattended run auto-approves permission requests, so an
 * approval-only rule would release protected paths by itself. When approval is
 * enabled, it covers exactly the paths and operation that were requested.
 *
 * Not enforceable here: the shell tool and anything it starts (build scripts,
 * test runners, external CLI agents) run with the user's own filesystem
 * permissions and never reach this service. See
 * `services/www/src/docs/content/permissions.mdx` for the documented gap.
 */

import path from "path"
import { makeLocationNode } from "@openbots/util/effect/app-node"
import { Context, Effect, Layer, Schema } from "effect"
import { Config } from "./config.js"
import { Git } from "./git.js"
import { Location } from "./location.js"
import { Permission } from "./permission.js"
import type { FileAccess } from "./file-access.js"
import type { SessionErrors } from "./session/error.js"

/** Permission action for a mutation of a protected path or a path with uncommitted work. */
export const action = "protected_path"

export type Operation = "create" | "write" | "edit" | "delete" | "move"

export interface Mutation {
  readonly target: Pick<FileAccess.Target, "absolute" | "canonical" | "resource">
  readonly operation: Operation
}

export interface AssertInput {
  readonly mutations: readonly Mutation[]
  readonly context: FileAccess.Invocation
}

export type Baseline = ReadonlyMap<string, Git.Change>

export interface Policy {
  readonly protected: readonly string[]
  readonly approveProtected: boolean
  readonly uncommitted: "ask" | "refuse" | "ignore"
}

export class RefusedError extends Schema.TaggedError<RefusedError>()("Protection.RefusedError", {
  /** One explanation per refused path, so a batched patch names every file it touched. */
  reasons: Schema.Array(Schema.String),
  paths: Schema.Array(Schema.String),
}) {
  override get message() {
    return `Refused: ${this.reasons.join(" ")}`
  }
}

export interface Interface {
  readonly policy: () => Effect.Effect<Policy>
  /**
   * Staged, unstaged and untracked paths as they were before this Location's
   * first mutation. Empty outside a Git repository.
   */
  readonly changes: () => Effect.Effect<Baseline>
  /**
   * Refuse or require approval for each mutation, before it is applied. Returns
   * whether approval was required, which tells a caller its planned content may
   * have gone stale while the request was pending.
   */
  readonly assert: (
    input: AssertInput,
  ) => Effect.Effect<boolean, RefusedError | Permission.Error | SessionErrors.NotFoundError>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/Protection") {}

type Decision =
  | { readonly kind: "refuse"; readonly file: string; readonly reason: string }
  | {
      readonly kind: "approval"
      readonly file: string
      readonly operation: Operation
      readonly patterns: readonly string[]
      readonly change: Git.Change | undefined
    }

export function match(file: string, pattern: string) {
  const body = normalize(pattern)
  const directory = body.endsWith("/")
  const source = glob(directory ? body.replace(/\/+$/, "") : body)
  return new RegExp(`^${source}${directory ? "(?:/.*)?" : ""}$`, process.platform === "win32" ? "i" : "").test(
    normalize(file),
  )
}

function glob(pattern: string) {
  let source = ""
  for (let index = 0; index < pattern.length; index++) {
    const char = pattern[index]
    if (char === "*") {
      // `**/` spans zero or more whole segments, so `**/x` also matches a root `x`.
      if (pattern[index + 1] === "*") {
        index++
        if (pattern[index + 1] === "/") {
          index++
          source += "(?:[^/]+/)*"
          continue
        }
        source += ".*"
        continue
      }
      source += "[^/]*"
      continue
    }
    if (char === "?") {
      source += "[^/]"
      continue
    }
    source += /[.+^${}()|[\]\\]/.test(char) ? `\\${char}` : char
  }
  return source
}

const normalize = (value: string) => value.replaceAll("\\", "/").replace(/^\.\//, "")

const describeChanges = (change: Git.Change) =>
  [
    change.staged === undefined ? undefined : `staged ${status(change.staged)}`,
    change.unstaged === undefined ? undefined : `unstaged ${status(change.unstaged)}`,
    change.untracked ? "untracked" : undefined,
  ].filter((item) => item !== undefined)

const status = (code: string) =>
  code === "A" ? "addition" : code === "D" ? "deletion" : code === "T" ? "type change" : "modification"

const label = (operation: Operation) => operation[0]!.toUpperCase() + operation.slice(1)

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const config = yield* Config.Service
    const git = yield* Git.Service
    const location = yield* Location.Service
    const permission = yield* Permission.Service

    const policy = Effect.fn("Protection.policy")(function* () {
      const info = Config.latest(yield* config.entries(), "protection")
      return {
        protected: info?.protected_paths ?? [],
        approveProtected: info?.require_approval_for_protected_writes ?? false,
        uncommitted: info?.uncommitted_changes ?? "ask",
      } satisfies Policy
    })

    // Captured once per Location, so a file the agent edited earlier in the
    // session still reads as pre-existing user work.
    const snapshot = yield* Effect.cached(
      Effect.gen(function* () {
        const repository = yield* git.repo
          .discover(location.project.directory)
          .pipe(Effect.orElseSucceed(() => undefined))
        if (repository === undefined) return new Map<string, Git.Change>()
        const changes = yield* git.changes.status(repository).pipe(
          Effect.catchTag("Git.OperationError", (error) =>
            Effect.logWarning("unable to read the Git working tree", { cause: error }).pipe(
              Effect.as([] as readonly Git.Change[]),
            ),
          ),
        )
        return new Map(changes.map((change) => [change.path, change] as const))
      }),
    )

    const changes = Effect.fn("Protection.changes")(function* () {
      return yield* snapshot
    })

    const assert = Effect.fn("Protection.assert")(function* (input: AssertInput) {
      const current = yield* policy()
      const baseline = current.uncommitted === "ignore" ? new Map<string, Git.Change>() : yield* snapshot
      const file = (absolute: string) => {
        const relative = normalize(path.relative(location.project.directory, absolute))
        return relative === "" ? "." : relative
      }
      const decisions = input.mutations.flatMap((mutation): Decision[] => {
        // The path the write actually reaches, so a link cannot hide a protected target.
        const target = file(mutation.target.canonical)
        const patterns = current.protected.filter((pattern) => match(target, pattern))
        const change = baseline.get(target)
        if (patterns.length > 0 && !current.approveProtected)
          return [
            {
              kind: "refuse",
              file: target,
              reason: `${target} is protected in this workspace (policy ${patterns.join(", ")}) and this workspace refuses protected changes, so the ${mutation.operation} was not applied. Ask the user before changing it.`,
            },
          ]
        if (change !== undefined && current.uncommitted === "refuse")
          return [
            {
              kind: "refuse",
              file: target,
              reason: `${target} already has uncommitted work (${describeChanges(change).join(", ")}) and this workspace refuses changes to it, so the ${mutation.operation} was not applied. Ask the user to commit or discard it first.`,
            },
          ]
        if (patterns.length === 0 && change === undefined) return []
        return [{ kind: "approval", file: target, operation: mutation.operation, patterns, change }]
      })

      const refused = decisions.filter(
        (decision): decision is Extract<Decision, { kind: "refuse" }> => decision.kind === "refuse",
      )
      if (refused.length > 0)
        return yield* new RefusedError({
          reasons: refused.map((decision) => decision.reason),
          paths: [...new Set(refused.map((decision) => decision.file))],
        })

      const approvals = decisions.filter(
        (decision): decision is Extract<Decision, { kind: "approval" }> => decision.kind === "approval",
      )
      if (approvals.length === 0) return false
      const resources = [...new Set(approvals.map((decision) => decision.file))]
      yield* permission.assert({
        action,
        resources,
        // Approval covers these exact paths, never a tool-wide or wildcard grant.
        save: resources,
        metadata: {
          paths: resources,
          summary: approvals.flatMap((decision) => [
            `${label(decision.operation)} ${decision.file}`,
            ...(decision.patterns.length > 0 ? [`Protected by: ${decision.patterns.join(", ")}`] : []),
            ...(decision.change
              ? [
                  `Existing work: ${describeChanges(decision.change).join(", ")}`,
                  "Potential conflict: this file already has changes that are not part of this request.",
                ]
              : []),
          ]),
        },
        sessionID: input.context.sessionID,
        agent: input.context.agent,
        source: { type: "tool", messageID: input.context.messageID, id: input.context.id },
      })
      return true
    })

    return Service.of({ policy, changes, assert })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [Config.node, Git.node, Location.node, Permission.node],
})

/** No policy at all: the path focused tests take when protection is not what they test. */
export const noopLayer = Layer.succeed(
  Service,
  Service.of({
    policy: () => Effect.succeed({ protected: [], approveProtected: false, uncommitted: "ignore" }),
    changes: () => Effect.succeed(new Map()),
    assert: () => Effect.succeed(false),
  }),
)
