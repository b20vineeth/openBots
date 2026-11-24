import { Session } from "@openbots/core/session"
import { RelativePath } from "@openbots/core/schema"
import { ProjectRoots } from "@openbots/core/project-roots"
import { ProjectV2 } from "@openbots/core/project-v2"
import { Location } from "@openbots/core/location"
import { FSUtil } from "@openbots/util/fs-util"
import { SessionStats } from "@openbots/core/session/stats"
import { SessionTitle } from "@openbots/core/session/title"
import { SessionTransfer } from "@openbots/core/session/transfer"
import { InstructionEntry } from "@openbots/core/session/instruction-entry"
import { TaskControl } from "@openbots/core/session/task-control"
import { TaskPlan } from "@openbots/schema/task-plan"
import { TaskPlanRevision } from "@openbots/schema/task-plan-revision"
import { TaskStore } from "@openbots/core/session/task-store"
import { TaskHistoryReport } from "@openbots/core/session/task-history"
import { ReplayHistory } from "@openbots/core/session/replay"
import { ReplayWorkspace } from "@openbots/core/session/replay-workspace"
import { VerificationReport } from "@openbots/core/session/verification"
import { InvestigationReport } from "@openbots/core/session/investigation"
import { Form } from "@openbots/core/form"
import { DateTime, Effect, Option, Stream } from "effect"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import { Api } from "../api"
import {
  ConflictError,
  CommandExecutionError,
  CommandNotFoundError,
  FormAlreadySettledError,
  FormInvalidAnswerError,
  FormNotFoundError,
  InvalidRequestError,
  InvalidCursorError,
  MessageNotFoundError,
  ServiceUnavailableError,
  SessionBusyError,
  SessionNotFoundError,
  SkillNotFoundError,
  ProjectV2NotFoundError,
  ProjectV2ValidationError,
} from "@openbots/protocol/errors"
import { ServerAuth } from "../auth"
import { locationErrors } from "../location"
import { failedMessageDecode, failedSnapshot, missingMessage, missingSession } from "./session-error"

function missingForm(id: Form.ID) {
  return new FormNotFoundError({ id, message: `Form not found: ${id}` })
}

/**
 * What a revision would do, computed from the persisted plan before anything is applied.
 *
 * It also reports which running tasks the edit would touch, so the panel can ask the user to
 * pause them instead of letting the scheduler refuse after a confirmation.
 */
function previewOf(
  plan: TaskPlan.Plan,
  tasks: readonly TaskPlan.Task[],
  baseRevision: number,
  operations: readonly TaskPlanRevision.Operation[],
): TaskPlanRevision.Preview {
  const after = TaskPlanRevision.apply(tasks, operations)
  const issues = TaskPlan.validate({ id: plan.id, request: plan.request, tasks: after })
  const before = new Map(tasks.map((task) => [task.id, task]))
  const next = new Map(after.map((task) => [task.id, task]))
  const changes: TaskPlanRevision.Change[] = []

  for (const task of after) {
    const previous = before.get(task.id)
    if (previous === undefined) {
      changes.push({ kind: "added", taskID: task.id, detail: `Added ${task.description}` })
      continue
    }
    if (
      previous.description !== task.description ||
      previous.objective !== task.objective ||
      previous.acceptance !== task.acceptance ||
      previous.agent !== task.agent
    )
      changes.push({ kind: "modified", taskID: task.id, detail: `Updated ${task.description}` })
    if ((previous.priority ?? 0) !== (task.priority ?? 0))
      changes.push({
        kind: "priority",
        taskID: task.id,
        detail: `Priority ${previous.priority ?? 0} to ${task.priority ?? 0}`,
      })
    if (previous.dependencies.join("\u0000") !== task.dependencies.join("\u0000"))
      changes.push({
        kind: "dependency",
        taskID: task.id,
        detail: `Depends on ${task.dependencies.length === 0 ? "nothing" : task.dependencies.join(", ")}`,
      })
  }
  for (const task of tasks) if (!next.has(task.id)) changes.push({ kind: "removed", taskID: task.id, detail: `Removed ${task.description}` })
  for (const operation of operations)
    if (operation.type === "skip") changes.push({ kind: "skipped", taskID: operation.taskID, detail: "Skipped" })
  if (operations.some((operation) => operation.type === "reorder"))
    changes.push({ kind: "reordered", detail: "Reordered unstarted tasks" })

  const touched = new Set(changes.flatMap((change) => (change.taskID === undefined ? [] : [change.taskID])))
  const affectedRunning = tasks
    .filter(
      (task) =>
        touched.has(task.id) &&
        (task.status === "running" || task.status === "waiting" || task.status === "waiting_for_approval"),
    )
    .map((task) => task.id)
  const unaffected = tasks
    .filter((task) => task.status === "running" && !affectedRunning.includes(task.id))
    .map((task) => task.id)
  const removed = changes.some((change) => change.kind === "removed")

  return {
    planID: plan.id,
    baseRevision,
    nextRevision: baseRevision + 1,
    changes,
    issues,
    affectedRunning,
    unaffected,
    valid: issues.length === 0 && affectedRunning.length === 0,
    requiresConfirmation:
      removed ||
      affectedRunning.length > 0 ||
      changes.some((change) => change.kind === "reordered" || change.kind === "dependency"),
    summary:
      changes.length === 0
        ? "No changes."
        : `${changes.length} change${changes.length === 1 ? "" : "s"}${unaffected.length === 0 ? "" : `; ${unaffected.length} running task${""} keeps going`}.`,
  }
}

export const SessionHandler = HttpApiBuilder.group(Api, "server.session", (handlers) =>
  Effect.gen(function* () {
    const session = yield* Session.Service
    const roots = yield* ProjectRoots.Service
    const projectsV2 = yield* ProjectV2.Service
    const fs = yield* FSUtil.Service
    const transfer = yield* SessionTransfer.Service
    const taskStore = yield* TaskStore.Service
    const requireOwnedForm = Effect.fnUntraced(function* (sessionID: Form.Info["sessionID"], formID: Form.ID) {
      const form = yield* Form.Service
      const info = yield* form.get(formID).pipe(Effect.catchTag("Form.NotFoundError", () => missingForm(formID)))
      if (info.sessionID !== sessionID) return yield* missingForm(formID)
      return { form, info }
    })
    const busySession = (error: Session.BusyError) =>
      new SessionBusyError({
        sessionID: error.sessionID,
        message: `Session is busy: ${error.sessionID}`,
      })
    const pendingMutation = (effect: ReturnType<typeof session.cancelInbox>, conflict: string) =>
      effect.pipe(
        Effect.catchTag("Session.NotFoundError", missingSession),
        Effect.catchTag(
          "Session.InboxConflictError",
          (error) => new ConflictError({ resource: error.inboxID, message: `${conflict}: ${error.inboxID}` }),
        ),
        Effect.as(HttpApiSchema.NoContent.make()),
      )

    /**
     * The directory a session may run in. A project's stored roots own that decision, so an explicit
     * location is only accepted when the selected project authorizes it, and the server never falls back
     * to its own working directory.
     */
    const sessionLocation = Effect.fnUntraced(function* (
      projectV2ID: ProjectV2.ID | undefined,
      requested: Location.Ref | undefined,
    ) {
      if (projectV2ID === undefined) {
        if (requested === undefined)
          return yield* new InvalidRequestError({
            message: "A conversation outside a project needs an explicit location",
            field: "location",
          })
        if (!(yield* fs.isDir(requested.directory)))
          return yield* new InvalidRequestError({
            message: `Directory is unavailable: ${requested.directory}`,
            field: "location",
            kind: "PROJECT_WORKSPACE_INVALID",
          })
        return requested
      }
      const project = yield* projectsV2.get(projectV2ID).pipe(
        Effect.catchTag(
          "ProjectV2.NotFoundError",
          (error) => new ProjectV2NotFoundError({ projectID: error.projectID, message: "Project not found" }),
        ),
      )
      // Archiving unregisters a project without deleting its folder or conversations, so it is no longer
      // a workspace a new chat may attach to until the user reopens that folder.
      if (project.time.archived !== undefined)
        return yield* new ProjectV2NotFoundError({ projectID: projectV2ID, message: "Project not found" })
      // A project with no folder has no directory to run in. The stable kind lets the client offer its
      // folder picker instead of reporting a transport failure.
      if (project.roots.length === 0)
        return yield* new ProjectV2ValidationError({
          message:
            "A workspace folder has not been configured for this project. Please configure a folder before creating a new chat.",
          field: "projectV2ID",
          kind: "PROJECT_WORKSPACE_NOT_CONFIGURED",
        })
      const directory = yield* ProjectV2.locationFor(project, requested?.directory).pipe(
        Effect.catchTag(
          "ProjectV2.ValidationError",
          (error) =>
            new ProjectV2ValidationError({
              message: error.message,
              field: error.field,
              kind: "PROJECT_WORKSPACE_INVALID",
            }),
        ),
      )
      // fs.isDir reports only whether the path is a directory, so an inaccessible folder is refused the
      // same way as a missing one: both must not become a chat's workspace.
      if (!(yield* fs.isDir(directory)))
        return yield* new InvalidRequestError({
          message: `Directory is unavailable: ${directory}`,
          field: "location",
          kind: "PROJECT_WORKSPACE_INVALID",
        })
      return requested === undefined ? { directory } : { ...requested, directory }
    })

    /**
     * A stored conversation keeps its project, but its directory is historical: one created before its
     * project's folders were corrected can point outside them. Execution is refused with that reason
     * rather than running work in an unauthorized directory, while moving or reassociating the
     * conversation stays the explicit, validated repair.
     */
    const requireSessionScope = Effect.fnUntraced(function* (info: {
      readonly projectV2ID?: ProjectV2.ID | undefined
      readonly location: Location.Ref
    }) {
      if (info.projectV2ID === undefined) return
      const project = yield* projectsV2.get(info.projectV2ID).pipe(Effect.orElseSucceed(() => undefined))
      if (project === undefined) return
      // A removed project keeps its history, but it is not an authorized workspace any more: stale tabs
      // and deep links must stop instead of running tools in a project that is no longer registered.
      if (project.time.archived !== undefined)
        return yield* new InvalidRequestError({
          message: "This conversation's project was removed from OpenBots. Reopen its folder to continue.",
          field: "projectV2ID",
        })
      yield* ProjectV2.locationFor(project, info.location.directory).pipe(
        Effect.asVoid,
        Effect.catchTag(
          "ProjectV2.ValidationError",
          (error) =>
            new InvalidRequestError({
              message: `This conversation cannot run in '${info.location.directory}': ${error.message}`,
              field: "location",
            }),
        ),
      )
    })

    return handlers
      .handle(
        "session.list",
        Effect.fn(function* (ctx) {
          // Visibility is the verified caller's, resolved here and applied inside the store query, so
          // neither the request filters nor the cursor can widen it and `total` counts only what the
          // caller may read.
          const readable = ServerAuth.readableProjects(
            Option.getOrUndefined(yield* Effect.serviceOption(ServerAuth.RequestAuthorization)),
          )
          return yield* session
            .list({
              ...ctx.query,
              ...(readable === undefined ? {} : { authorizedProjectIDs: Array.from(readable) }),
            })
            .pipe(
              Effect.catchTag(
                "Session.InvalidListCursorError",
                (error) => new InvalidCursorError({ message: error.message }),
              ),
            )
        }),
      )
      .handle(
        "session.stats",
        Effect.fn(function* (ctx) {
          const timezone = ctx.query.timezone ?? "UTC"
          yield* Effect.try({
            try: () => new Intl.DateTimeFormat("en-US", { timeZone: timezone }),
            catch: () => new InvalidRequestError({ message: `Invalid time zone: ${timezone}` }),
          })
          return {
            data: yield* SessionStats.get({
              from: ctx.query.from,
              to: ctx.query.to,
              projectID: ctx.query.project,
              timezone,
              tools: ctx.query.tools,
            }).pipe(
              Effect.mapError(() => new InvalidRequestError({ message: "Stats range must end after it starts" })),
            ),
          }
        }),
      )
      .handle(
        "session.create",
        Effect.fn(function* (ctx) {
          // A session may only be attached to a project the caller may act on. The desktop app names the
          // project the user opened, and a paired credential may not name a project outside its scope.
          const projectV2ID = ctx.payload.projectV2ID
          const authorization = Option.getOrUndefined(yield* Effect.serviceOption(ServerAuth.RequestAuthorization))
          // A paired credential may only create chats in a project it was issued for, and a child session
          // inherits its parent's project, so the check is on the project this request names.
          if (projectV2ID !== undefined && !ServerAuth.allowsProject(authorization, projectV2ID))
            return yield* new ProjectV2NotFoundError({
              projectID: projectV2ID,
              message: `Project not found: ${projectV2ID}`,
            })
          // A child session inherits its parent's project, so naming a parent is also a request to write
          // into that project. Compare the parent the same way and answer like an unknown parent, which
          // keeps the refusal from confirming that another project's session exists.
          if (ctx.payload.parentID !== undefined) {
            const parent = yield* session
              .get(ctx.payload.parentID)
              .pipe(Effect.catchTag("Session.NotFoundError", missingSession))
            if (!ServerAuth.allowsProject(authorization, parent.projectV2ID))
              return yield* new SessionNotFoundError({
                sessionID: parent.id,
                message: `Session not found: ${parent.id}`,
              })
          }
          return {
            data: yield* session
              .create({
                id: ctx.payload.id,
                title: ctx.payload.title,
                agent: ctx.payload.agent,
                model: ctx.payload.model,
                metadata: ctx.payload.metadata,
                permissions: ctx.payload.permissions,
                projectV2ID: ctx.payload.projectV2ID,
                ...(ctx.payload.parentID === undefined
                  ? { location: yield* sessionLocation(ctx.payload.projectV2ID, ctx.payload.location) }
                  : { parentID: ctx.payload.parentID }),
              })
              .pipe(
                Effect.catchTag("Session.NotFoundError", missingSession),
                Effect.catchTag(
                  "ProjectV2.NotFoundError",
                  (error) => new ProjectV2NotFoundError({ projectID: error.projectID, message: "Project not found" }),
                ),
                Effect.catchTag(
                  "ProjectV2.ValidationError",
                  (error) => new ProjectV2ValidationError({ message: error.message, field: error.field }),
                ),
              ),
          }
        }),
      )
      .handle(
        "session.import",
        Effect.fn(function* (ctx) {
          return {
            data: yield* transfer
              .import({
                data: { info: ctx.payload.info, messages: ctx.payload.messages },
                location: yield* sessionLocation(ctx.payload.info.projectV2ID, ctx.payload.location),
              })
              .pipe(
                Effect.catchTag("Session.NotFoundError", missingSession),
                Effect.catchTag(
                  "SessionTransfer.ImportConflictError",
                  (error) =>
                    new ConflictError({
                      message: `Session already exists: ${error.sessionID}`,
                      resource: error.sessionID,
                    }),
                ),
              ),
          }
        }),
      )
      .handle(
        "session.export",
        Effect.fn(function* (ctx) {
          return {
            data: yield* transfer
              .export({ sessionID: ctx.params.sessionID, sanitize: ctx.query.sanitize })
              .pipe(
                Effect.catchTag("Session.NotFoundError", missingSession),
                Effect.catchTag("Session.MessageDecodeError", failedMessageDecode),
              ),
          }
        }),
      )
      .handle(
        "session.active",
        Effect.fn(function* () {
          const readable = ServerAuth.readableProjects(
            Option.getOrUndefined(yield* Effect.serviceOption(ServerAuth.RequestAuthorization)),
          )
          const active = yield* session.active
          // Active members are this process's running drains, so the ownership lookups are bounded by
          // concurrency, not by the store. A session without a readable project is dropped rather than
          // reported, and an absent session row cannot prove ownership, so it is dropped too.
          const visible =
            readable === undefined
              ? Array.from(active)
              : yield* Effect.forEach(
                  active,
                  (sessionID) =>
                    session.get(sessionID).pipe(
                      Effect.map((info) =>
                        info.projectV2ID !== undefined && readable.has(info.projectV2ID) ? sessionID : undefined,
                      ),
                      Effect.catchTag("Session.NotFoundError", () => Effect.succeed(undefined)),
                    ),
                  { concurrency: 8 },
                ).pipe(Effect.map((ids) => ids.filter((id) => id !== undefined)))
          return {
            data: Object.fromEntries(Array.from(visible, (sessionID) => [sessionID, { type: "running" as const }])),
          }
        }),
      )
      .handle(
        "session.get",
        Effect.fn(function* (ctx) {
          return {
            data: yield* session
              .get(ctx.params.sessionID)
              .pipe(Effect.catchTag("Session.NotFoundError", missingSession)),
          }
        }),
      )
      .handle(
        "session.view",
        Effect.fn(function* (ctx) {
          yield* session
            .view({ sessionID: ctx.params.sessionID, idle: DateTime.toEpochMillis(ctx.payload.idle) })
            .pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "session.remove",
        Effect.fn(function* (ctx) {
          yield* session.remove(ctx.params.sessionID).pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "session.environment",
        Effect.fn(function* (ctx) {
          yield* session
            .environment({ sessionID: ctx.params.sessionID, variables: ctx.payload.variables })
            .pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "session.fork",
        Effect.fn(function* (ctx) {
          return {
            data: yield* session.fork({ sessionID: ctx.params.sessionID, before: ctx.payload.before }).pipe(
              Effect.catchTag("Session.NotFoundError", missingSession),
              Effect.catchTag("Session.MessageNotFoundError", missingMessage),
              Effect.catchTag(
                "Session.ForkEmptyError",
                (error) => new InvalidRequestError({ message: error.message, kind: "empty_session" }),
              ),
            ),
          }
        }),
      )
      .handle(
        "session.switchAgent",
        Effect.fn(function* (ctx) {
          yield* session
            .switchAgent({ sessionID: ctx.params.sessionID, agent: ctx.payload.agent })
            .pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "session.switchModel",
        Effect.fn(function* (ctx) {
          yield* session
            .switchModel({ sessionID: ctx.params.sessionID, model: ctx.payload.model })
            .pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "session.update",
        Effect.fn(function* (ctx) {
          yield* session.get(ctx.params.sessionID).pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          if (ctx.payload.title !== undefined) {
            if (ctx.payload.title) {
              yield* session
                .rename({ sessionID: ctx.params.sessionID, title: ctx.payload.title })
                .pipe(Effect.catchTag("Session.NotFoundError", missingSession))
            } else {
              const title = yield* SessionTitle.Service
              yield* title.generate(ctx.params.sessionID)
            }
          }
          if (ctx.payload.metadata !== undefined)
            yield* session
              .setMetadata({ sessionID: ctx.params.sessionID, metadata: ctx.payload.metadata })
              .pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          if (ctx.payload.permissions !== undefined)
            yield* session
              .setPermissions({ sessionID: ctx.params.sessionID, permissions: ctx.payload.permissions })
              .pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          if (ctx.payload.archived !== undefined)
            yield* (ctx.payload.archived ? session.archive : session.unarchive)(ctx.params.sessionID).pipe(
              Effect.catchTag("Session.NotFoundError", missingSession),
            )
          if (ctx.payload.projectV2ID !== undefined)
            yield* session
              .setProjectV2({ sessionID: ctx.params.sessionID, projectV2ID: ctx.payload.projectV2ID })
              .pipe(
                Effect.catchTag("Session.NotFoundError", missingSession),
                Effect.catchTag(
                  "ProjectV2.NotFoundError",
                  (error) => new ProjectV2NotFoundError({ projectID: error.projectID, message: "Project not found" }),
                ),
                Effect.catchTag(
                  "ProjectV2.ValidationError",
                  (error) => new ProjectV2ValidationError({ message: error.message, field: error.field }),
                ),
              )
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "session.queue",
        Effect.fn(function* (ctx) {
          yield* session
            .hold(ctx.params.sessionID, ctx.payload.held)
            .pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "session.move",
        Effect.fn(function* (ctx) {
          const authorization = yield* Effect.serviceOption(ServerAuth.RequestAuthorization)
          const caller = Option.getOrUndefined(authorization)
          // The owner's move is an explicit user action, and the transport already refused a scoped caller
          // that does not own this session. A scoped caller is additionally held to its project's folders,
          // so a move cannot relocate a session outside the scope the credential was issued for.
          const within =
            caller === undefined || caller.principal.kind === "local-owner"
              ? undefined
              : (yield* roots.forSession(ctx.params.sessionID)).folders.map((folder) => folder.directory)
          yield* session
            .move({
              sessionID: ctx.params.sessionID,
              directory: ctx.payload.directory,
              delivery: ctx.payload.delivery,
              within,
            })
            .pipe(
              Effect.catchTag("Session.NotFoundError", missingSession),
              Effect.catchTag("Session.DestinationNotFoundError", (error) =>
                Effect.fail(new InvalidRequestError({ message: `Directory does not exist: ${error.directory}` })),
              ),
              Effect.catchTag("Session.DestinationNotDirectoryError", (error) =>
                Effect.fail(new InvalidRequestError({ message: `Not a directory: ${error.directory}` })),
              ),
              Effect.catchTag("Session.DestinationUnavailableError", (error) =>
                Effect.fail(new InvalidRequestError({ message: `Directory is unavailable: ${error.directory}` })),
              ),
              // Refuse-by-default: a session never leaves its project's folders, and is never re-homed.
              Effect.catchTag("Session.DestinationOutsideProjectError", (error) =>
                Effect.fail(
                  new InvalidRequestError({
                    message: `Destination is outside this session's project folders: ${error.directory}`,
                    field: "directory",
                  }),
                ),
              ),
            )
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "session.prompt",
        Effect.fn(function* (ctx) {
          const info = yield* session
            .get(ctx.params.sessionID)
            .pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          yield* requireSessionScope(info)
          return {
            data: yield* session
              .prompt({
                sessionID: ctx.params.sessionID,
                id: ctx.payload.id,
                text: ctx.payload.text,
                files: ctx.payload.files,
                agents: ctx.payload.agents,
                skills: ctx.payload.skills,
                quotes: ctx.payload.quotes,
                metadata: ctx.payload.metadata,
                delivery: ctx.payload.delivery,
                resume: ctx.payload.resume,
              })
              .pipe(
                Effect.catchTag("Session.NotFoundError", missingSession),
                Effect.catchTag("Session.PromptConflictError", (error) =>
                  Effect.fail(
                    new ConflictError({
                      message: `Prompt message ID conflicts with an existing durable record: ${error.messageID}`,
                      resource: error.messageID,
                    }),
                  ),
                ),
                Effect.catchTag("Session.AttachmentError", (error) =>
                  Effect.fail(new InvalidRequestError({ message: error.message, field: "files" })),
                ),
                Effect.catchTag("Session.SkillNotFoundError", (error) =>
                  Effect.fail(new InvalidRequestError({ message: `Skill not found: ${error.skill}`, field: "skills" })),
                ),
                Effect.catchTag("Session.InvalidQuoteError", (error) =>
                  Effect.fail(new InvalidRequestError({ message: error.message, field: "quotes" })),
                ),
                locationErrors,
              ),
          }
        }),
      )
      .handle(
        "session.command",
        Effect.fn(function* (ctx) {
          const info = yield* session
            .get(ctx.params.sessionID)
            .pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          yield* requireSessionScope(info)
          yield* session
            .command({
              sessionID: ctx.params.sessionID,
              command: ctx.payload.name,
              text: ctx.payload.text,
              files: ctx.payload.files,
              agents: ctx.payload.agents,
              skills: ctx.payload.skills,
              delivery: ctx.payload.delivery,
            })
            .pipe(
              Effect.catchTag("Session.NotFoundError", missingSession),
              Effect.catchTag("Command.NotFoundError", (error) =>
                Effect.fail(
                  new CommandNotFoundError({
                    command: error.command,
                    message: error.message,
                  }),
                ),
              ),
              Effect.catchTag("Command.ExecutionError", (error) =>
                Effect.fail(
                  new CommandExecutionError({
                    command: error.command,
                    message: error.message,
                  }),
                ),
              ),
              locationErrors,
            )
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "session.skill",
        Effect.fn(function* (ctx) {
          const info = yield* session
            .get(ctx.params.sessionID)
            .pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          yield* requireSessionScope(info)
          yield* session
            .skill({
              sessionID: ctx.params.sessionID,
              skill: ctx.payload.id,
              resume: ctx.payload.resume,
            })
            .pipe(
              Effect.catchTag("Session.NotFoundError", missingSession),
              Effect.catchTag("Session.SkillNotFoundError", (error) =>
                Effect.fail(new SkillNotFoundError({ skill: error.skill, message: `Skill not found: ${error.skill}` })),
              ),
              locationErrors,
            )
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "session.synthetic",
        Effect.fn(function* (ctx) {
          const data = yield* session
            .synthetic({
              id: ctx.payload.id,
              sessionID: ctx.params.sessionID,
              text: ctx.payload.text,
              description: ctx.payload.description,
              metadata: ctx.payload.metadata,
              delivery: ctx.payload.delivery,
              resume: ctx.payload.resume,
            })
            .pipe(
              Effect.catchTag("Session.NotFoundError", missingSession),
              Effect.catchTag("Session.SyntheticConflictError", (error) =>
                Effect.fail(
                  new ConflictError({
                    message: `Synthetic input ID conflicts with an existing durable record: ${error.inputID}`,
                    resource: error.inputID,
                  }),
                ),
              ),
            )
          return { data }
        }),
      )
      .handle(
        "session.shell",
        Effect.fn(function* (ctx) {
          const info = yield* session
            .get(ctx.params.sessionID)
            .pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          yield* requireSessionScope(info)
          yield* session
            .shell({ sessionID: ctx.params.sessionID, id: ctx.payload.id, command: ctx.payload.command })
            .pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "session.compact",
        Effect.fn(function* (ctx) {
          const info = yield* session
            .get(ctx.params.sessionID)
            .pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          yield* requireSessionScope(info)
          return {
            data: yield* session
              .compact({ sessionID: ctx.params.sessionID, id: ctx.payload.id, delivery: ctx.payload.delivery })
              .pipe(
                Effect.catchTag("Session.NotFoundError", missingSession),
                Effect.catchTag("Session.CompactionConflictError", (error) =>
                  Effect.fail(
                    new ConflictError({
                      message: `Compaction input ID conflicts with an existing durable record: ${error.inputID}`,
                      resource: error.inputID,
                    }),
                  ),
                ),
              ),
          }
        }),
      )
      .handle(
        "session.wait",
        Effect.fn(function* (ctx) {
          yield* session.wait(ctx.params.sessionID).pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "session.revert.stage",
        Effect.fn(function* (ctx) {
          yield* Effect.log("session.revert.stage", {
            sessionID: ctx.params.sessionID,
            messageID: ctx.payload.messageID,
            files: ctx.payload.files,
          })
          return {
            data: yield* session.revert
              .stage({ ...ctx.params, ...ctx.payload })
              .pipe(
                Effect.catchTag("Session.NotFoundError", missingSession),
                Effect.catchTag("Session.MessageNotFoundError", missingMessage),
                Effect.catchTag("Session.BusyError", busySession),
                Effect.catchTag("Snapshot.Error", failedSnapshot("stage session revert", ctx.params.sessionID)),
                locationErrors,
              ),
          }
        }),
      )
      .handle(
        "session.revert.clear",
        Effect.fn(function* (ctx) {
          yield* Effect.log("session.revert.clear", { sessionID: ctx.params.sessionID })
          yield* session.revert
            .clear(ctx.params.sessionID)
            .pipe(
              Effect.catchTag("Session.NotFoundError", missingSession),
              Effect.catchTag("Session.BusyError", busySession),
              Effect.catchTag("Snapshot.Error", failedSnapshot("clear session revert", ctx.params.sessionID)),
              locationErrors,
            )
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "session.revert.commit",
        Effect.fn(function* (ctx) {
          yield* Effect.log("session.revert.commit", { sessionID: ctx.params.sessionID })
          yield* session.revert
            .commit(ctx.params.sessionID)
            .pipe(
              Effect.catchTag("Session.NotFoundError", missingSession),
              Effect.catchTag("Session.BusyError", busySession),
            )
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "session.revert.undo",
        Effect.fn(function* (ctx) {
          yield* Effect.log("session.revert.undo", { sessionID: ctx.params.sessionID })
          const files = yield* session.revert
            .undo(ctx.params.sessionID)
            .pipe(
                Effect.catchTag("Session.NotFoundError", missingSession),
                Effect.catchTag("Session.BusyError", busySession),
                Effect.catchTag(
                  "Session.RevertConflictError",
                  (error) =>
                    new ConflictError({
                      message: `The revert cannot be undone because these files changed afterwards: ${error.files.join(", ")}`,
                      resource: ctx.params.sessionID,
                    }),
                ),
              Effect.catchTag("Snapshot.Error", failedSnapshot("undo session revert", ctx.params.sessionID)),
              locationErrors,
            )
          return { data: files.map((file) => RelativePath.make(file)) }
        }),
      )
      .handle(
        "session.context",
        Effect.fn(function* (ctx) {
          return {
            data: yield* session
              .context(ctx.params.sessionID)
              .pipe(
                Effect.catchTag("Session.NotFoundError", missingSession),
                Effect.catchTag("Session.MessageDecodeError", failedMessageDecode),
              ),
          }
        }),
      )
      .handle(
        "session.diff",
        Effect.fn(function* (ctx) {
          return {
            data: yield* session.diff({ sessionID: ctx.params.sessionID, ...ctx.query }).pipe(
              Effect.catchTag("Session.NotFoundError", missingSession),
              Effect.catchTag("Session.MessageNotFoundError", missingMessage),
              Effect.catchTag(
                "Session.TurnRangeError",
                (error) => new InvalidRequestError({ message: error.message, field: error.field }),
              ),
              Effect.catchTag("Snapshot.Error", failedSnapshot("diff session turn", ctx.params.sessionID)),
              locationErrors,
            ),
          }
        }),
      )
      .handle(
        "session.inbox.list",
        Effect.fn(function* (ctx) {
          return {
            data: yield* session
              .inbox(ctx.params.sessionID)
              .pipe(Effect.catchTag("Session.NotFoundError", missingSession)),
          }
        }),
      )
      .handle(
        "session.inbox.cancel",
        Effect.fn(function* (ctx) {
          yield* session.cancelInbox({ sessionID: ctx.params.sessionID, inboxID: ctx.params.inboxID }).pipe(
            Effect.catchTag("Session.NotFoundError", missingSession),
            Effect.catchTag("Session.InboxConflictError", () => Effect.void),
          )
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "session.inbox.reorder",
        Effect.fn(function* (ctx) {
          yield* session.reorderInbox({ sessionID: ctx.params.sessionID, ids: ctx.payload.ids }).pipe(
            Effect.catchTag("Session.NotFoundError", missingSession),
            Effect.catchTag(
              "Session.QueueOrderConflictError",
              (error) => new ConflictError({ resource: ctx.params.sessionID, message: error.message }),
            ),
          )
          // The stored order is the answer, so the caller renders what actually runs rather than
          // what it asked for.
          return {
            data: yield* session
              .inbox(ctx.params.sessionID)
              .pipe(Effect.catchTag("Session.NotFoundError", missingSession)),
          }
        }),
      )
      .handle(
        "session.inbox.update",
        Effect.fn(function* (ctx) {
          return yield* pendingMutation(
            ctx.payload.delivery === "steer"
              ? session.steerInbox({ sessionID: ctx.params.sessionID, inboxID: ctx.params.inboxID })
              : session.queueInbox({ sessionID: ctx.params.sessionID, inboxID: ctx.params.inboxID }),
            `Pending input cannot change to ${ctx.payload.delivery}`,
          )
        }),
      )
      .handle(
        "session.instructions.entry.list",
        Effect.fn(function* (ctx) {
          const instructions = yield* InstructionEntry.Service
          return { data: yield* instructions.list(ctx.params.sessionID) }
        }),
      )
      .handle(
        "session.instructions.entry.put",
        Effect.fn(function* (ctx) {
          const instructions = yield* InstructionEntry.Service
          yield* instructions.put({ sessionID: ctx.params.sessionID, key: ctx.params.key, value: ctx.payload.value })
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "session.instructions.entry.remove",
        Effect.fn(function* (ctx) {
          const instructions = yield* InstructionEntry.Service
          yield* instructions.remove({ sessionID: ctx.params.sessionID, key: ctx.params.key })
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "session.generate",
        Effect.fn(function* (ctx) {
          const text = yield* session
            .generate({ sessionID: ctx.params.sessionID, prompt: ctx.payload.prompt })
            .pipe(
              Effect.mapError((error) =>
                error._tag === "Session.NotFoundError"
                  ? missingSession(error)
                  : new ServiceUnavailableError({ message: error.message, service: "session generation" }),
              ),
            )
          return { data: { text } }
        }),
      )
      .handle(
        "session.log",
        Effect.fn(function* (ctx) {
          const info = yield* session
            .get(ctx.params.sessionID)
            .pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          // The log is one session's aggregate, so it needs the same comparison the session middleware
          // makes. This endpoint carries no location middleware because its declaration is also served
          // by the stream-encoding test, so the check lives here and refuses with the unknown-session
          // answer rather than confirming that another project's session exists.
          const readable = ServerAuth.readableProjects(
            Option.getOrUndefined(yield* Effect.serviceOption(ServerAuth.RequestAuthorization)),
          )
          if (readable !== undefined && (info.projectV2ID === undefined || !readable.has(info.projectV2ID)))
            return yield* new SessionNotFoundError({
              sessionID: info.id,
              message: `Session not found: ${info.id}`,
            })
          return session
            .log({ sessionID: ctx.params.sessionID, after: ctx.query.after, follow: ctx.query.follow })
            .pipe(Stream.orDie)
        }),
      )
      .handle(
        "session.interrupt",
        Effect.fn(function* (ctx) {
          return { interrupted: yield* session.interrupt(ctx.params.sessionID, { resume: ctx.query.resume }) }
        }),
      )
      .handle(
        "session.task.revise",
        Effect.fn(function* (ctx) {
          yield* session.get(ctx.params.sessionID).pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          const request = ctx.payload
          const stored = yield* taskStore.stored({ sessionID: ctx.params.sessionID, planID: request.planID })
          if (stored === undefined)
            return yield* new InvalidRequestError({ message: `Unknown task plan: ${request.planID}` })
          const preview = previewOf(
            stored.plan,
            stored.tasks.map((task) => task.task),
            stored.revision,
            request.operations,
          )
          // A stale edit was written against a plan that has since changed, so it is refused
          // rather than applied to tasks it never saw.
          if (request.baseRevision !== stored.revision)
            return {
              applied: false,
              preview,
              message: `This plan is at revision ${stored.revision}; reload the panel and try again.`,
            }
          if (preview.issues.length > 0) return { applied: false, preview, message: preview.issues[0]!.message }
          if (request.apply !== true) return { applied: false, preview }

          const applied = yield* TaskControl.revise(request.planID, request.operations).pipe(
            Effect.map(() => ({ ok: true as const })),
            Effect.catchTags({
              "TaskControl.NotActive": () =>
                Effect.succeed({
                  ok: false as const,
                  message: "That plan is not running in this process, so it cannot be revised.",
                }),
              "TaskScheduler.RevisionRejected": (error) =>
                Effect.succeed({ ok: false as const, message: error.message }),
            }),
          )
          if (!applied.ok) return { applied: false, preview, message: applied.message }

          yield* taskStore.revise({
            sessionID: ctx.params.sessionID,
            revise: {
              planID: request.planID,
              revision: stored.revision + 1,
              previousRevision: stored.revision,
              actor: request.actor ?? "user",
              ...(request.reason === undefined ? {} : { reason: request.reason }),
              operations: request.operations,
            },
          })
          return { applied: true, preview }
        }),
      )
      .handle(
        "session.task.list",
        Effect.fn(function* (ctx) {
          yield* session.get(ctx.params.sessionID).pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          return { plans: yield* taskStore.plans(ctx.params.sessionID) }
        }),
      )
      .handle(
        "session.task.history",
        Effect.fn(function* (ctx) {
          yield* session.get(ctx.params.sessionID).pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          const history = yield* taskStore.history({
            sessionID: ctx.params.sessionID,
            planID: ctx.query.planID,
          })
          if (history === undefined)
            return yield* new InvalidRequestError({ message: `Unknown task plan: ${ctx.query.planID}` })
          return history
        }),
      )
      .handle(
        "session.task.verification",
        Effect.fn(function* (ctx) {
          yield* session.get(ctx.params.sessionID).pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          const report = yield* taskStore.verification({
            sessionID: ctx.params.sessionID,
            planID: ctx.query.planID,
          })
          if (report === undefined)
            return yield* new InvalidRequestError({ message: `Unknown task plan: ${ctx.query.planID}` })
          return report
        }),
      )
      .handle(
        "session.task.investigations",
        Effect.fn(function* (ctx) {
          yield* session.get(ctx.params.sessionID).pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          const report = yield* taskStore.investigations({
            sessionID: ctx.params.sessionID,
            planID: ctx.query.planID,
          })
          if (report === undefined)
            return yield* new InvalidRequestError({ message: `Unknown task plan: ${ctx.query.planID}` })
          return report
        }),
      )
      .handle(
        "session.task.remediate",
        Effect.fn(function* (ctx) {
          yield* session.get(ctx.params.sessionID).pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          const report = yield* taskStore.investigations({
            sessionID: ctx.params.sessionID,
            planID: ctx.payload.planID,
          })
          if (report === undefined)
            return yield* new InvalidRequestError({ message: `Unknown task plan: ${ctx.payload.planID}` })
          const target = InvestigationReport.remediationTarget(report, ctx.payload.investigationID)
          if (target === undefined)
            return yield* new InvalidRequestError({ message: "This investigation has no remediation to apply." })
          const reason = `Approved investigation remediation: ${target.proposal.change}`
          const applied = yield* TaskControl.control(ctx.payload.planID, {
            action: "retry",
            actor: "user",
            task: target.taskID,
            reason,
            correction: InvestigationReport.remediationInstruction(target),
          }).pipe(
            Effect.map(() => ({ ok: true as const })),
            Effect.catchTags({
              "TaskControl.NotActive": () =>
                Effect.succeed({ ok: false as const, message: "That plan is not running in this process." }),
              "TaskScheduler.ControlRejected": (error) => Effect.succeed({ ok: false as const, message: error.message }),
              "TaskScheduler.UnknownTask": () =>
                Effect.succeed({ ok: false as const, message: "That task is not part of the plan." }),
            }),
          )
          const stored = yield* taskStore.stored({ sessionID: ctx.params.sessionID, planID: ctx.payload.planID })
          const attempt = stored?.tasks.find((task) => task.task.id === target.taskID)?.attempts
          yield* taskStore.control({
            sessionID: ctx.params.sessionID,
            control: {
              planID: ctx.payload.planID,
              taskID: target.taskID,
              action: "retry",
              actor: "user",
              reason,
              ...(attempt === undefined ? {} : { attempt }),
              accepted: applied.ok,
            },
          })
          return {
            accepted: applied.ok,
            investigationID: target.id,
            taskID: target.taskID,
            reason: applied.ok
              ? "The approved correction was applied to a new attempt; verification will re-derive the result."
              : (applied.message ?? "The approved correction could not be applied."),
            ...(applied.ok ? {} : { message: applied.message }),
          }
        }),
      )
      .handle(
        "session.task.replay",
        Effect.fn(function* (ctx) {
          const info = yield* session
            .get(ctx.params.sessionID)
            .pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          // The workspace is read here, not by the store: only the request's location knows which
          // directory the plan ran in, and an unreadable workspace stays unverified.
          const current = yield* Effect.promise(() => ReplayWorkspace.fingerprint(info.location.directory))
          const snapshot = yield* taskStore.replay({
            sessionID: ctx.params.sessionID,
            planID: ctx.query.planID,
            projectID: info.projectID,
            ...(current === undefined ? {} : { current }),
            ...(ctx.query.cursor === undefined ? {} : { cursor: ctx.query.cursor }),
            ...(ctx.query.direction === undefined ? {} : { direction: ctx.query.direction }),
            ...(ctx.query.limit === undefined ? {} : { limit: ctx.query.limit }),
            ...(ctx.query.left === undefined ? {} : { left: ctx.query.left }),
            ...(ctx.query.right === undefined ? {} : { right: ctx.query.right }),
          })
          if (snapshot === undefined)
            return yield* new InvalidRequestError({ message: `Unknown task plan: ${ctx.query.planID}` })
          return snapshot
        }),
      )
      .handle(
        "session.task.restart",
        Effect.fn(function* (ctx) {
          const info = yield* session
            .get(ctx.params.sessionID)
            .pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          const request = ctx.payload
          const current = yield* Effect.promise(() => ReplayWorkspace.fingerprint(info.location.directory))
          const snapshot = yield* taskStore.replay({
            sessionID: ctx.params.sessionID,
            planID: request.planID,
            projectID: info.projectID,
            ...(current === undefined ? {} : { current }),
          })
          if (snapshot === undefined)
            return yield* new InvalidRequestError({ message: `Unknown task plan: ${request.planID}` })
          // A contradictory history cannot name a safe boundary: recovery is refused rather than
          // chosen from rows that disagree with each other.
          if (snapshot.integrity.corrupt)
            return yield* new InvalidRequestError({
              message: `The recorded execution timeline is inconsistent (${snapshot.integrity.issues.join("; ")}), so a safe restart cannot be established.`,
            })
          const checkpoint = snapshot.checkpoints.find((entry) => entry.id === request.checkpointID)
          const preview = snapshot.previews.find((entry) => entry.checkpointID === request.checkpointID)
          if (checkpoint === undefined || preview === undefined)
            return yield* new InvalidRequestError({ message: `Unknown checkpoint: ${request.checkpointID}` })
          const intent = ReplayHistory.restartIntent({
            preview,
            checkpoint,
            ...(request.approve === undefined ? {} : { approve: request.approve }),
          })
          const stored = yield* taskStore.stored({ sessionID: ctx.params.sessionID, planID: request.planID })
          const attempt = intent.taskID === undefined
            ? undefined
            : stored?.tasks.find((task) => task.task.id === intent.taskID)?.attempts
          if (!intent.ok) {
            yield* taskStore.control({
              sessionID: ctx.params.sessionID,
              control: {
                planID: request.planID,
                ...(intent.taskID === undefined ? {} : { taskID: TaskPlan.TaskID.make(intent.taskID) }),
                action: "retry",
                actor: "user",
                reason: intent.reason,
                ...(attempt === undefined ? {} : { attempt }),
                accepted: false,
              },
            })
            return {
              accepted: false,
              eligibility: intent.eligibility,
              reason: intent.reason,
              ...(intent.taskID === undefined ? {} : { taskID: intent.taskID }),
            }
          }
          const taskID = TaskPlan.TaskID.make(intent.taskID!)
          const applied = yield* TaskControl.control(request.planID, {
            action: "retry",
            actor: "user",
            task: taskID,
            reason: `Restart from checkpoint ${checkpoint.id}.`,
          }).pipe(
            Effect.map(() => ({ ok: true as const })),
            Effect.catchTags({
              "TaskControl.NotActive": () =>
                Effect.succeed({ ok: false as const, message: "That plan is not running in this process." }),
              "TaskScheduler.ControlRejected": (error) => Effect.succeed({ ok: false as const, message: error.message }),
              "TaskScheduler.UnknownTask": () =>
                Effect.succeed({ ok: false as const, message: "That task is not part of the plan." }),
            }),
          )
          yield* taskStore.control({
            sessionID: ctx.params.sessionID,
            control: {
              planID: request.planID,
              taskID,
              action: "retry",
              actor: "user",
              reason: `Restart from checkpoint ${checkpoint.id}.`,
              ...(attempt === undefined ? {} : { attempt }),
              accepted: applied.ok,
            },
          })
          return {
            accepted: applied.ok,
            eligibility: intent.eligibility,
            reason: intent.reason,
            taskID,
            ...(attempt === undefined ? {} : { attempt: attempt + 1 }),
            ...(applied.ok ? {} : { message: applied.message }),
          }
        }),
      )
      .handle(
        "session.task.correct",
        Effect.fn(function* (ctx) {
          yield* session.get(ctx.params.sessionID).pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          const report = yield* taskStore.verification({
            sessionID: ctx.params.sessionID,
            planID: ctx.payload.planID,
          })
          if (report === undefined)
            return yield* new InvalidRequestError({ message: `Unknown task plan: ${ctx.payload.planID}` })
          // A passing task is never retried through this path: the report must name a failure or a
          // request for this task.
          const taskID = VerificationReport.correctionTarget(
            report,
            ctx.payload.taskID === undefined ? undefined : ctx.payload.taskID,
          )
          if (taskID === undefined)
            return yield* new InvalidRequestError({ message: "This report has no correction to execute." })
          const stored = yield* taskStore.stored({ sessionID: ctx.params.sessionID, planID: ctx.payload.planID })
          const attempt = stored?.tasks.find((task) => task.task.id === taskID)?.attempts
          const applied = yield* TaskControl.control(ctx.payload.planID, {
            action: "retry",
            actor: "user",
            task: taskID,
            reason: "Execute the requested verification correction.",
          }).pipe(
            Effect.map(() => ({ ok: true as const })),
            Effect.catchTags({
              "TaskControl.NotActive": () =>
                Effect.succeed({ ok: false as const, message: "That plan is not running in this process." }),
              "TaskScheduler.ControlRejected": (error) => Effect.succeed({ ok: false as const, message: error.message }),
              "TaskScheduler.UnknownTask": () =>
                Effect.succeed({ ok: false as const, message: "That task is not part of the plan." }),
            }),
          )
          yield* taskStore.control({
            sessionID: ctx.params.sessionID,
            control: {
              planID: ctx.payload.planID,
              taskID,
              action: "retry",
              actor: "user",
              reason: "Execute the requested verification correction.",
              ...(attempt === undefined ? {} : { attempt }),
              accepted: applied.ok,
            },
          })
          return {
            accepted: applied.ok,
            taskID,
            reason: applied.ok
              ? "The correction was applied and the affected check will be re-derived from the new attempt."
              : (applied.message ?? "The correction could not be applied."),
            ...(applied.ok ? {} : { message: applied.message }),
          }
        }),
      )
      .handle(
        "session.task.export",
        Effect.fn(function* (ctx) {
          yield* session.get(ctx.params.sessionID).pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          const stored = yield* taskStore.stored({ sessionID: ctx.params.sessionID, planID: ctx.payload.planID })
          const history = yield* taskStore.history({ sessionID: ctx.params.sessionID, planID: ctx.payload.planID })
          if (stored === undefined || history === undefined)
            return yield* new InvalidRequestError({ message: `Unknown task plan: ${ctx.payload.planID}` })
          const input = { plan: stored.plan, state: { tasks: stored.tasks }, evidence: history.evidence }
          const content =
            ctx.payload.format === "json"
              ? TaskHistoryReport.json(history)
              : TaskHistoryReport.render(input, history.attempts, history.completion)
          return {
            filename: `execution-${stored.plan.id}.${ctx.payload.format === "json" ? "json" : "md"}`,
            format: ctx.payload.format,
            content,
          }
        }),
      )
      .handle(
        "session.task.control",
        Effect.fn(function* (ctx) {
          yield* session.get(ctx.params.sessionID).pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          const request = ctx.payload
          // The scheduler validates against the state it is actually in. Recording the control
          // afterwards keeps the audit trail truthful: a refused request is stored as refused.
          const applied = yield* TaskControl.control(request.planID, {
            action: request.action,
            actor: "user",
            ...(request.taskID === undefined ? {} : { task: request.taskID }),
            ...(request.reason === undefined ? {} : { reason: request.reason }),
          }).pipe(
            Effect.map((result) => ({ applied: true as const, result })),
            Effect.catchTags({
              "TaskControl.NotActive": () =>
                Effect.succeed({ applied: false as const, message: "That plan is not running in this process." }),
              "TaskScheduler.ControlRejected": (error) =>
                Effect.succeed({ applied: false as const, message: error.message }),
              "TaskScheduler.UnknownTask": () =>
                Effect.succeed({ applied: false as const, message: "That task is not part of the plan." }),
            }),
          )
          const stored = yield* taskStore.stored({ sessionID: ctx.params.sessionID, planID: request.planID })
          const attempt = stored?.tasks.find((task) => task.task.id === request.taskID)?.attempts
          yield* taskStore
            .control({
              sessionID: ctx.params.sessionID,
              control: {
                planID: request.planID,
                ...(request.taskID === undefined ? {} : { taskID: request.taskID }),
                action: request.action,
                actor: "user",
                ...(request.reason === undefined ? {} : { reason: request.reason }),
                ...(attempt === undefined ? {} : { attempt }),
                accepted: applied.applied,
              },
            })
            .pipe(Effect.catchCause(() => Effect.void))
          return {
            accepted: applied.applied,
            action: request.action,
            ...(applied.applied && applied.result.status === undefined ? {} : {}),
            ...(applied.applied && applied.result.status !== undefined ? { status: applied.result.status } : {}),
            ...(applied.applied ? {} : { message: applied.message }),
          }
        }),
      )
      .handle(
        "session.background",
        Effect.fn(function* (ctx) {
          yield* session.background(ctx.params.sessionID).pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "session.message",
        Effect.fn(function* (ctx) {
          yield* session.get(ctx.params.sessionID).pipe(Effect.catchTag("Session.NotFoundError", missingSession))
          const message = yield* session.message(ctx.params)
          if (message) return { data: message }
          return yield* new MessageNotFoundError({
            sessionID: ctx.params.sessionID,
            messageID: ctx.params.messageID,
            message: `Message not found: ${ctx.params.messageID}`,
          })
        }),
      )
      .handle(
        "session.form.list",
        Effect.fn(function* (ctx) {
          const form = yield* Form.Service
          return { data: yield* form.list({ sessionID: ctx.params.sessionID }) }
        }),
      )
      .handle(
        "session.form.create",
        Effect.fn(function* (ctx) {
          const form = yield* Form.Service
          const created = yield* form
            .create({
              id: ctx.payload.id,
              sessionID: ctx.params.sessionID,
              title: ctx.payload.title,
              metadata: ctx.payload.metadata,
              fields: ctx.payload.fields,
            })
            .pipe(
              Effect.catchTags({
                "Form.AlreadyExistsError": (error) => new ConflictError({ resource: error.id, message: error.message }),
                "Form.InvalidFormError": (error) =>
                  new InvalidRequestError({ message: error.message, field: "fields" }),
              }),
            )
          return { data: created }
        }),
      )
      .handle(
        "session.form.get",
        Effect.fn(function* (ctx) {
          const owned = yield* requireOwnedForm(ctx.params.sessionID, ctx.params.formID)
          const state = yield* owned.form
            .state(ctx.params.formID)
            .pipe(Effect.catchTag("Form.NotFoundError", () => missingForm(ctx.params.formID)))
          return { data: { ...owned.info, state } }
        }),
      )
      .handle(
        "session.form.reply",
        Effect.fn(function* (ctx) {
          const owned = yield* requireOwnedForm(ctx.params.sessionID, ctx.params.formID)
          yield* owned.form.reply({ id: ctx.params.formID, answer: ctx.payload.answer }).pipe(
            Effect.catchTags({
              "Form.AlreadySettledError": (error) =>
                new FormAlreadySettledError({ id: error.id, message: error.message }),
              "Form.InvalidAnswerError": (error) =>
                new FormInvalidAnswerError({ id: error.id, message: error.message }),
              "Form.NotFoundError": () => missingForm(ctx.params.formID),
            }),
          )
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "session.form.cancel",
        Effect.fn(function* (ctx) {
          const owned = yield* requireOwnedForm(ctx.params.sessionID, ctx.params.formID)
          yield* owned.form.cancel(ctx.params.formID, { message: ctx.query.message }).pipe(
            Effect.catchTags({
              "Form.AlreadySettledError": (error) =>
                new FormAlreadySettledError({ id: error.id, message: error.message }),
              "Form.NotFoundError": () => missingForm(ctx.params.formID),
            }),
          )
          return HttpApiSchema.NoContent.make()
        }),
      )
  }),
)
