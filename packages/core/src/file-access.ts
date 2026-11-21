export * as FileAccess from "./file-access.js"

import { makeLocationNode } from "@openbots/util/effect/app-node"
import { FSUtil } from "@openbots/util/fs-util"
import { Global } from "@openbots/util/global"
import { containsDirectory, sameDirectory } from "@openbots/util/path"
import { Array, Context, Effect, Layer, Schema } from "effect"
import path from "path"
import { Location } from "./location.js"
import { FilesystemScope } from "./filesystem/scope.js"
import { Permission } from "./permission.js"
import { ProjectRoots } from "./project-roots.js"
import { AbsolutePath } from "./schema.js"
import type { SessionErrors } from "./session/error.js"
import type { Tool } from "./tool.js"

export const Kind = Schema.Literals(["file", "directory"])
export type Kind = typeof Kind.Type

export const ResolveInput = Schema.Struct({
  path: Schema.String,
  /** Selects the external approval boundary; it does not validate the target type. */
  kind: Kind.pipe(Schema.optional),
})
export type ResolveInput = typeof ResolveInput.Type

export interface ExternalDirectoryAuthorization {
  readonly action: "external_directory"
  /** Lexical directory used as the external approval boundary. */
  readonly directory: AbsolutePath
  readonly resource: string
  readonly save: string
}

export interface Target {
  /** The lexical path the caller named, with `..` resolved but symlinks left intact. */
  readonly absolute: AbsolutePath
  /**
   * The path the operation actually reaches, with every symlink and junction resolved. Policy that
   * decides on the file's identity rather than its name must match this, not `absolute`.
   */
  readonly canonical: AbsolutePath
  /** Location-relative for internal paths, absolute for external paths. */
  readonly resource: string
  readonly externalDirectory?: ExternalDirectoryAuthorization
  /**
   * The associated project folder that owns the target. Set only when the target is outside the
   * session location but inside a source folder stored for the session's project.
   */
  readonly root?: AbsolutePath
  /**
   * Approval a mutation of this target still needs. An associated folder is excludable from the
   * location boundary — so reads and searches reach it — without that association authorising writes.
   */
  readonly writeApproval?: ExternalDirectoryAuthorization
}

export type Invocation = Pick<Tool.Context, "sessionID" | "agent" | "messageID" | "id">

export interface ReadOptions {
  /** A target already authorized by this invocation, used for filename recovery. */
  readonly siblingOf: Target
}

export interface Interface {
  /**
   * Resolve a lexical path and its permission resources, without requesting approval. Passing the
   * invocation extends the internal boundary to the session project's associated folders; omitting it
   * keeps the boundary at the session location and its legacy project directory.
   */
  readonly resolve: (input: ResolveInput, context?: Invocation) => Effect.Effect<Target, FSUtil.Error>
  /** Approve external directories in one batch, preserving first-seen resource order. */
  readonly authorizeExternal: (
    targets: readonly Target[],
    context: Invocation,
    metadata?: Permission.AssertInput["metadata"],
  ) => Effect.Effect<void, Permission.Error | SessionErrors.NotFoundError>
  /** Approve every target a mutation reaches beyond the location boundary, associated folders included. */
  readonly authorizeMutation: (
    targets: readonly Target[],
    context: Invocation,
    metadata?: Permission.AssertInput["metadata"],
  ) => Effect.Effect<void, Permission.Error | SessionErrors.NotFoundError | FSUtil.Error>
  /** Resolve a read target and obtain external-directory approval before read approval. */
  readonly authorizeRead: (
    file: string,
    context: Invocation,
    options?: ReadOptions,
  ) => Effect.Effect<Target, FSUtil.Error | Permission.Error | SessionErrors.NotFoundError>
}

export class Service extends Context.Service<Service, Interface>()("@openbots/FileAccess") {}

/** Expand a leading ~ and normalize Windows shell paths before lexical resolution. */
export const resolvePath = (directory: string, input: string, home = Global.Path.home) => {
  const normalized = FSUtil.windowsPath(input)
  return path.resolve(
    directory,
    normalized === "~"
      ? home
      : normalized.startsWith("~/") || (process.platform === "win32" && normalized.startsWith("~\\"))
        ? path.join(home, normalized.slice(2))
        : normalized,
  )
}

const slash = (value: string) => value.replaceAll("\\", "/")
const invocation = (context: Invocation) => ({
  sessionID: context.sessionID,
  agent: context.agent,
  source: { type: "tool" as const, messageID: context.messageID, id: context.id },
})

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const fs = yield* FSUtil.Service
    const location = yield* Location.Service
    const permission = yield* Permission.Service
    const roots = yield* ProjectRoots.Service

    /**
     * The path an operation would actually reach. Containment is decided on this, so a symlink or NTFS
     * junction inside an authorized directory cannot hide where it points (R-1). A target that does not
     * exist yet is resolved through its deepest existing ancestor, so a prospective write cannot step
     * around the check either. Unreadable paths fall back to their lexical form, which keeps sandboxed
     * filesystems working and never widens what is internal.
     */
    const canonical = Effect.fn("FileAccess.canonical")(function* (value: string) {
      // A network path already names a location outside every local boundary; probing it would put a
      // DNS/SMB round trip in front of every tool call that mentions one.
      if (value.startsWith("//") || value.startsWith("\\\\")) return value
      if (yield* fs.existsSafe(value)) return yield* fs.resolve(value)
      const tail = [path.basename(value)]
      let current = path.dirname(value)
      while (true) {
        if (yield* fs.existsSafe(current)) {
          const resolved = yield* fs.resolve(current)
          return path.join(resolved, ...tail)
        }
        const parent = path.dirname(current)
        if (parent === current) return value
        tail.unshift(path.basename(current))
        current = parent
      }
    })

    const resolve = Effect.fn("FileAccess.resolve")(function* (input: ResolveInput, context?: Invocation) {
      const absolute = AbsolutePath.make(resolvePath(location.directory, input.path))
      const worktree = path.resolve(location.project.directory)
      const target = yield* canonical(absolute)
      // A path is internal only when the canonical target and the named path both stay inside the same
      // boundary: following a link may revoke reach, it never grants it.
      const inside = (boundary: string) =>
        containsDirectory(boundary, absolute)
          ? canonical(boundary).pipe(Effect.map((resolved) => containsDirectory(resolved, target)))
          : Effect.succeed(false)
      const internal =
        (yield* inside(location.directory)) ||
        (worktree !== path.parse(worktree).root && (yield* inside(worktree)))
      if (internal) {
        return {
          absolute,
          canonical: AbsolutePath.make(target),
          resource: slash(path.relative(location.directory, absolute) || "."),
        } satisfies Target
      }
      // The folder set comes from the stored session's project row, never from the request or the
      // model. A same-directory or nested folder keeps the most specific owner.
      const folder =
        context === undefined
          ? undefined
          : ProjectRoots.folderOf((yield* roots.forSession(context.sessionID)).folders, target)
      if (folder !== undefined) {
        return {
          absolute,
          canonical: AbsolutePath.make(target),
          resource: slash(path.relative(location.directory, absolute) || "."),
          root: folder.directory,
          writeApproval: {
            action: "external_directory",
            directory: folder.directory,
            resource: slash(path.join(folder.directory, "*")),
            // The grant is the folder the user approved. Project discovery may find a checkout above
            // it, and that ancestor is not what the prompt asked about.
            save: slash(path.join(folder.directory, "*")),
          },
        } satisfies Target
      }
      const type =
        input.kind === "directory"
          ? "Directory"
          : input.kind === "file"
            ? "File"
            : (yield* fs.stat(absolute).pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.undefined)))
                ?.type
      // When the target resolves somewhere else, the approval boundary is the directory it really
      // reaches, so approving it can never widen the directory the caller named.
      const boundary = sameDirectory(target, absolute) ? absolute : target
      const directory = AbsolutePath.make(type === "Directory" ? boundary : path.dirname(boundary))
      return {
        absolute,
        canonical: AbsolutePath.make(target),
        resource: slash(absolute),
        externalDirectory: {
          action: "external_directory",
          directory,
          resource: slash(path.join(directory, "*")),
          // Only the approved directory widens. Walking up to a `.git` or `.hg` ancestor here used
          // to persist the whole checkout (or the home directory above a temp path) as the grant.
          save: slash(path.join(directory, "*")),
        },
      } satisfies Target
    })

    /**
     * Credential and application-state directories are refused before any approval is requested.
     * Approval widens where an operation may go; it never removes this mandatory restriction, so a
     * wildcard grant or an associated project folder cannot reach them either.
     */
    const refuseProtected = Effect.fn("FileAccess.refuseProtected")(function* (targets: readonly Target[]) {
      const blocked = targets.filter((target) => FilesystemScope.protectedDirectory(target.canonical) !== undefined)
      if (blocked.length === 0) return
      return yield* new Permission.BlockedError({
        rules: [],
        permission: "sensitive_path",
        resources: blocked.map((target) => target.resource),
      })
    })

    const approve = Effect.fn("FileAccess.approve")(function* (
      approvals: readonly ExternalDirectoryAuthorization[],
      context: Invocation,
      metadata?: Permission.AssertInput["metadata"],
    ) {
      const external = Array.dedupeWith(approvals, (left, right) => left.resource === right.resource)
      if (external.length === 0) return
      yield* permission.assert({
        action: "external_directory",
        resources: external.map((item) => item.resource),
        save: external.map((item) => item.save),
        ...(metadata === undefined ? {} : { metadata }),
        ...invocation(context),
      })
    })

    const authorizeExternal = Effect.fn("FileAccess.authorizeExternal")(function* (
      targets: readonly Target[],
      context: Invocation,
      metadata?: Permission.AssertInput["metadata"],
    ) {
      yield* refuseProtected(targets)
      yield* approve(
        targets.flatMap((target) => (target.externalDirectory ? [target.externalDirectory] : [])),
        context,
        metadata,
      )
    })

    const authorizeMutation = Effect.fn("FileAccess.authorizeMutation")(function* (
      targets: readonly Target[],
      context: Invocation,
      metadata?: Permission.AssertInput["metadata"],
    ) {
      yield* refuseProtected(targets)
      const approvals = yield* Effect.forEach(targets, (target) => {
        if (target.externalDirectory !== undefined) return Effect.succeed([target.externalDirectory])
        if (target.writeApproval === undefined) return Effect.succeed([])
        // A folder can be removed between resolution and the write. Reclassify the target now so a
        // captured folder list cannot authorize a mutation the current project no longer owns.
        return resolve({ path: target.absolute, kind: "file" }, context).pipe(
          Effect.map((fresh) => {
            const approval = fresh.externalDirectory ?? fresh.writeApproval
            return approval ? [approval] : []
          }),
        )
      })
      yield* approve(approvals.flat(), context, metadata)
    })

    const authorizeRead = Effect.fn("FileAccess.authorizeRead")(function* (
      file: string,
      context: Invocation,
      options?: ReadOptions,
    ) {
      const target = yield* resolve({ path: file, kind: options ? "file" : undefined }, context)
      yield* refuseProtected([target])
      const sibling = options && path.dirname(target.absolute) === path.dirname(options.siblingOf.absolute)

      // Filename recovery shares the directory approval, but checks the recovered file's own read rules.
      if (!sibling) yield* authorizeExternal([target], context)
      yield* permission.assert({
        action: "read",
        resources: [target.resource],
        save: ["*"],
        ...invocation(context),
      })
      return target
    })

    return Service.of({ resolve, authorizeExternal, authorizeMutation, authorizeRead })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [FSUtil.node, Location.node, Permission.node, ProjectRoots.node],
})
