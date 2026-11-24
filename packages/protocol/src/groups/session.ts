import { SessionMessage } from "@openbots/schema/session-message"
import { SessionInbox } from "@openbots/schema/session-inbox"
import { PromptInput } from "@openbots/schema/prompt-input"
import { Session } from "@openbots/schema/session"
import { SessionStats } from "@openbots/schema/session-stats"
import { InstructionEntry } from "@openbots/schema/instruction-entry"
import { Project } from "@openbots/schema/project"
import { ProjectV2 } from "@openbots/schema/project-v2"
import { DateTimeUtcFromMillis, NonNegativeInt, PositiveInt, RelativePath } from "@openbots/schema/schema"
import { Event } from "@openbots/schema/event"
import { SessionLegacy } from "@openbots/schema/session-legacy"
import { Context, Schema, SchemaGetter, Struct } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiMiddleware, HttpApiSchema, OpenApi } from "effect/http-api"
import {
  ConflictError,
  LocationNotFoundError,
  CommandExecutionError,
  CommandNotFoundError,
  FormAlreadySettledError,
  FormInvalidAnswerError,
  FormNotFoundError,
  InvalidCursorError,
  InvalidRequestError,
  MessageNotFoundError,
  ServiceUnavailableError,
  SessionBusyError,
  SessionNotFoundError,
  ProjectV2NotFoundError,
  ProjectV2ValidationError,
  SkillNotFoundError,
  UnknownError,
} from "../errors.js"
import { Agent } from "@openbots/schema/agent"
import { Skill } from "@openbots/schema/skill"
import { Model } from "@openbots/schema/model"
import { Permission } from "@openbots/schema/permission"
import { Location } from "@openbots/schema/location"
import { SessionEvent } from "@openbots/schema/session-event"
import { TaskPlan } from "@openbots/schema/task-plan"
import { TaskHistory } from "@openbots/schema/task-history"
import { TaskVerification } from "@openbots/schema/task-verification"
import { Investigation } from "@openbots/schema/investigation"
import { Replay } from "@openbots/schema/replay"
import { TaskPlanView } from "@openbots/schema/task-plan-view"
import { TaskPlanRevision } from "@openbots/schema/task-plan-revision"
import { EventLog } from "@openbots/schema/event-log"
import { FileDiff } from "@openbots/schema/file-diff"
import { Form } from "@openbots/schema/form"
import { PublicSessionMessage } from "./message.js"

const SessionActive = Schema.Struct({
  type: Schema.Literal("running"),
}).annotate({ identifier: "SessionActive" })

const PublicSessionInfo = Schema.Struct({
  ...Struct.omit(Session.Info.fields, ["location"]),
  location: Location.PublicRef,
}).annotate({ identifier: "Session.Info" })

const PublicSessionTransfer = Schema.Struct({
  info: PublicSessionInfo,
  messages: Schema.Array(PublicSessionMessage),
}).annotate({ identifier: "SessionTransfer.Data" })

const PublicMovePayload = Schema.Struct({
  ...Struct.omit(SessionInbox.MovePayload.fields, ["location"]),
  location: Location.PublicRef,
}).annotate({ identifier: "Session.Inbox.MovePayload" })

const PublicMove = Schema.Struct({
  ...Struct.omit(SessionInbox.Move.fields, ["payload"]),
  payload: PublicMovePayload,
}).annotate({ identifier: "Session.Inbox.Move" })

const PublicInboxInfo = Schema.Union([
  SessionInbox.User,
  SessionInbox.Synthetic,
  SessionInbox.Compaction,
  PublicMove,
]).annotate({ identifier: "Session.Inbox.Info" })

// Transcripts exported before v2.1 carry older names for native data. The wire stays plain JSON so any export file
// is accepted; decoding upgrades those names and then validates the current message shape.
const ImportedMessages = Schema.Array(Schema.Json).pipe(
  Schema.decodeTo(Schema.Array(Schema.Unknown), {
    decode: SchemaGetter.transform(SessionLegacy.messages),
    encode: SchemaGetter.passthrough({ strict: false }),
  }),
  Schema.decodeTo(Schema.Array(PublicSessionMessage), {
    decode: SchemaGetter.passthrough({ strict: false }),
    encode: SchemaGetter.passthrough({ strict: false }),
  }),
)

const FormCreatePayload = Schema.Struct({
  id: Form.ID.pipe(Schema.optional),
  title: Form.Info.fields.title,
  metadata: Form.Info.fields.metadata,
  fields: Form.Info.fields.fields,
}).annotate({ identifier: "Form.CreatePayload" })

const BooleanFromString = Schema.Literals(["true", "false"]).pipe(
  Schema.decodeTo(Schema.Boolean, {
    decode: SchemaGetter.transform((value) => value === "true"),
    encode: SchemaGetter.transform((value): "true" | "false" => (value ? "true" : "false")),
  }),
)

// Kept so existing imports of SessionsCursor from Protocol keep working.
export const SessionsCursor = Session.ListCursor
export type SessionsCursor = Session.ListCursor

export const SessionsQuery = Schema.Struct({
  limit: Schema.NumberFromString.pipe(Schema.decodeTo(PositiveInt), Schema.optional).annotate({
    description: "Maximum number of sessions to return. Defaults to the newest 50 sessions.",
  }),
  ...Session.ListFilter.fields,
  cursor: Session.ListCursor.pipe(Schema.optional),
}).annotate({ identifier: "SessionsQuery" })

export const makeSessionGroup = <
  AccessI extends HttpApiMiddleware.AnyId,
  AccessS,
  I extends HttpApiMiddleware.AnyId,
  S,
  FormI extends HttpApiMiddleware.AnyId,
  FormS,
>(
  sessionLocationMiddleware: Context.Key<AccessI, AccessS>,
  sessionInstanceMiddleware: Context.Key<I, S>,
  formLocationMiddleware: Context.Key<FormI, FormS>,
) =>
  HttpApiGroup.make("server.session")
    .add(
      HttpApiEndpoint.get("session.list", "/api/session", {
        query: SessionsQuery,
        success: Schema.Struct({
          data: Schema.Array(PublicSessionInfo),
          total: NonNegativeInt.annotate({
            description: "Total sessions matching the filters, across all pages.",
          }),
          cursor: Schema.Struct({
            previous: Session.ListCursor.pipe(Schema.optional),
            next: Session.ListCursor.pipe(Schema.optional),
          }),
        }).annotate({ identifier: "SessionsResponse" }),
        error: [InvalidCursorError, InvalidRequestError],
      }).annotateMerge(
        OpenApi.annotations({
          identifier: "session.list",
          summary: "List sessions",
          description:
            "Retrieve sessions in the requested order. Items keep that order across pages; use cursor.next or cursor.previous to move through the ordered list.",
        }),
      ),
    )
    .add(
      HttpApiEndpoint.get("session.stats", "/api/experimental/session/stats", {
        query: Schema.Struct({
          from: Schema.NumberFromString.pipe(Schema.optional),
          to: Schema.NumberFromString.pipe(Schema.optional),
          project: Project.ID.pipe(Schema.optional),
          timezone: Schema.String.pipe(Schema.optional),
          tools: SessionStats.ToolMode.pipe(Schema.optional),
        }),
        success: Schema.Struct({ data: SessionStats.Info }),
        error: InvalidRequestError,
      }).annotateMerge(
        OpenApi.annotations({
          identifier: "experimental.session.stats",
          summary: "Get session statistics",
          description: "Aggregate local session activity, usage, and tool reliability for a time range.",
        }),
      ),
    )
    .add(
      HttpApiEndpoint.post("session.create", "/api/session", {
        payload: Schema.Struct({
          id: Session.ID.pipe(Schema.optional),
          parentID: Session.ID.pipe(Schema.optional),
          title: Schema.String.pipe(Schema.optional),
          agent: Agent.ID.pipe(Schema.optional),
          model: Model.Ref.pipe(Schema.optional),
          location: Location.PublicRef.pipe(Schema.optional),
          metadata: Session.Metadata.pipe(Schema.optional),
          permissions: Permission.Ruleset.pipe(Schema.optional),
          projectV2ID: ProjectV2.ID.pipe(Schema.optional),
        }),
        success: Schema.Struct({ data: PublicSessionInfo }),
        error: [SessionNotFoundError, ProjectV2NotFoundError, ProjectV2ValidationError, InvalidRequestError],
      }).annotateMerge(
        OpenApi.annotations({
          identifier: "session.create",
          summary: "Create session",
          description:
            "Create a session at the requested location. A parentID creates a linked child session at its parent's location.",
        }),
      ),
    )
    .add(
      HttpApiEndpoint.post("session.import", "/api/experimental/session/import", {
        payload: Schema.Struct({
          info: PublicSessionTransfer.fields.info,
          messages: ImportedMessages,
          location: Location.PublicRef.pipe(Schema.optional),
        }),
        success: Schema.Struct({ data: PublicSessionInfo }),
        error: [ConflictError, SessionNotFoundError, ProjectV2NotFoundError, ProjectV2ValidationError, InvalidRequestError],
      }).annotateMerge(
        OpenApi.annotations({
          identifier: "experimental.session.import",
          summary: "Import session",
          description:
            "Import a projected session transcript at the requested location. Accepts transcripts exported by earlier releases. If parentID is supplied, the parent session must already exist; import parents before children.",
        }),
      ),
    )
    .add(
      HttpApiEndpoint.get("session.export", "/api/experimental/session/:sessionID/export", {
        params: { sessionID: Session.ID },
        query: Schema.Struct({ sanitize: BooleanFromString.pipe(Schema.optional) }),
        success: Schema.Struct({ data: PublicSessionTransfer }),
        error: [SessionNotFoundError, UnknownError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
        OpenApi.annotations({
          identifier: "experimental.session.export",
          summary: "Export session",
          description: "Export a complete projected session transcript.",
        }),
      ),
    )
    .add(
      HttpApiEndpoint.get("session.active", "/api/session/active", {
        success: Schema.Struct({ data: Schema.Record(Session.ID, SessionActive) }),
      }).annotateMerge(
        OpenApi.annotations({
          identifier: "session.active",
          summary: "List active sessions",
          description:
            "Retrieve foreground Session drains currently owned by this OpenBots process. Sessions absent from the result are inactive.",
        }),
      ),
    )
    .add(
      HttpApiEndpoint.get("session.get", "/api/session/:sessionID", {
        params: { sessionID: Session.ID },
        success: Schema.Struct({ data: PublicSessionInfo }),
        error: SessionNotFoundError,
      })
        .middleware(sessionLocationMiddleware)
        .annotateMerge(
        OpenApi.annotations({
          identifier: "session.get",
          summary: "Get session",
          description: "Retrieve a session by ID.",
        }),
      ),
    )
    .add(
      HttpApiEndpoint.delete("session.remove", "/api/session/:sessionID", {
        params: { sessionID: Session.ID },
        success: HttpApiSchema.NoContent,
        error: [SessionNotFoundError, InvalidRequestError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
        OpenApi.annotations({
          identifier: "session.remove",
          summary: "Delete session",
          description: "Delete a session and its child sessions.",
        }),
      ),
    )
    .add(
      HttpApiEndpoint.post("session.fork", "/api/session/:sessionID/fork", {
        params: { sessionID: Session.ID },
        payload: Schema.Struct({ before: SessionMessage.ID.pipe(Schema.optional) }),
        success: Schema.Struct({ data: PublicSessionInfo }),
        error: [SessionNotFoundError, MessageNotFoundError, InvalidRequestError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.fork",
            summary: "Fork session",
            description:
              "Create a child session by copying projected history before a message. Omit before to copy the full history.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("session.switchAgent", "/api/session/:sessionID/agent", {
        params: { sessionID: Session.ID },
        payload: Schema.Struct({ agent: Agent.ID }),
        success: HttpApiSchema.NoContent,
        error: SessionNotFoundError,
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.switchAgent",
            summary: "Switch session agent",
            description: "Switch the agent used by subsequent provider turns.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("session.switchModel", "/api/session/:sessionID/model", {
        params: { sessionID: Session.ID },
        payload: Schema.Struct({ model: Model.Ref }),
        success: HttpApiSchema.NoContent,
        error: SessionNotFoundError,
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.switchModel",
            summary: "Switch session model",
            description: "Switch the model used by subsequent provider turns.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.patch("session.update", "/api/session/:sessionID", {
        params: { sessionID: Session.ID },
        payload: Schema.Struct({
          title: Schema.String.pipe(Schema.optional),
          metadata: Session.Metadata.pipe(Schema.optional),
          permissions: Permission.Ruleset.pipe(Schema.optional),
          archived: Schema.Boolean.pipe(Schema.optional).annotate({
            description: "Archive the session with true or restore it with false. Repeating the current state is a no-op.",
          }),
          projectV2ID: Schema.NullOr(ProjectV2.ID).pipe(Schema.optional),
        }),
        success: HttpApiSchema.NoContent,
        error: [SessionNotFoundError, ProjectV2NotFoundError, ProjectV2ValidationError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.update",
            summary: "Update session",
            description: "Update mutable session properties.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("session.queue", "/api/session/:sessionID/queue", {
        params: { sessionID: Session.ID },
        payload: Schema.Struct({
          held: Schema.Boolean.annotate({
            description:
              "Hold the conversation queue so no queued request dispatches, or release it. The hold is durable, so it survives a restart, and repeating the current state is a no-op.",
          }),
        }),
        success: HttpApiSchema.NoContent,
        error: [SessionNotFoundError],
      })
        .middleware(sessionLocationMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.queue",
            summary: "Hold or release the conversation queue",
            description:
              "Persists a conversation-level queue hold. While held, no queued request dispatches and recovery does not resume the conversation.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("session.move", "/api/session/:sessionID/move", {
        params: { sessionID: Session.ID },
        payload: Schema.Struct({ ...Location.PublicRef.fields, delivery: SessionInbox.Delivery.pipe(Schema.optional) }),
        success: HttpApiSchema.NoContent,
        error: [SessionNotFoundError, InvalidRequestError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
        OpenApi.annotations({
          identifier: "session.move",
          summary: "Move session",
          description: "Move a session to another project directory at the requested delivery boundary.",
        }),
      ),
    )
    .add(
      HttpApiEndpoint.post("session.prompt", "/api/session/:sessionID/prompt", {
        params: { sessionID: Session.ID },
        payload: Schema.Struct({
          id: SessionMessage.ID.pipe(Schema.optional),
          ...PromptInput.Prompt.fields,
          metadata: SessionInbox.UserPayload.fields.metadata,
          delivery: SessionInbox.Delivery.pipe(Schema.optional),
          resume: Schema.Boolean.pipe(Schema.optional),
        }),
        success: Schema.Struct({ data: SessionInbox.User }),
        error: [ConflictError, InvalidRequestError, SessionNotFoundError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.prompt",
            summary: "Send message",
            description: "Durably admit one session input and schedule agent-loop execution unless resume is false.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("session.command", "/api/session/:sessionID/command", {
        params: { sessionID: Session.ID },
        payload: Schema.Struct({
          name: Schema.String,
          ...PromptInput.Prompt.fields,
          delivery: SessionInbox.Delivery.pipe(Schema.optional),
        }),
        success: HttpApiSchema.NoContent,
        error: [SessionNotFoundError, CommandNotFoundError, CommandExecutionError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.command",
            summary: "Run command",
            description: "Execute a slash command callback immediately.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("session.skill", "/api/experimental/session/:sessionID/skill", {
        params: { sessionID: Session.ID },
        payload: Schema.Struct({
          id: Skill.ID,
          resume: Schema.Boolean.pipe(Schema.optional),
        }),
        success: HttpApiSchema.NoContent,
        error: [SessionNotFoundError, SkillNotFoundError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.session.skill",
            summary: "Activate skill",
            description: "Activate a skill for a session by appending a skill message and resuming execution.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("session.synthetic", "/api/session/:sessionID/synthetic", {
        params: { sessionID: Session.ID },
        payload: Schema.Struct({
          id: SessionMessage.ID.pipe(Schema.optional),
          text: Schema.String,
          description: Schema.String.pipe(Schema.optional),
          metadata: SessionMessage.Synthetic.fields.metadata,
          delivery: SessionInbox.Delivery.pipe(Schema.optional),
          resume: Schema.Boolean.pipe(Schema.optional),
        }),
        success: Schema.Struct({ data: SessionInbox.Synthetic }),
        error: [ConflictError, SessionNotFoundError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.synthetic",
            summary: "Add synthetic message",
            description: "Durably admit synthetic session input and schedule execution unless resume is false.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("session.shell", "/api/session/:sessionID/shell", {
        params: { sessionID: Session.ID },
        payload: Schema.Struct({
          id: SessionMessage.ID.pipe(Schema.optional),
          command: Schema.String,
        }),
        success: HttpApiSchema.NoContent,
        error: SessionNotFoundError,
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.shell",
            summary: "Run shell command",
            description:
              "Execute one shell command in the session's working directory. Emits a shell.started event before execution and a shell.ended event with the merged output after.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("session.compact", "/api/session/:sessionID/compact", {
        params: { sessionID: Session.ID },
        payload: Schema.Struct({
          id: SessionMessage.ID.pipe(Schema.optional),
          delivery: SessionInbox.Delivery.pipe(Schema.optional),
        }),
        success: Schema.Struct({ data: SessionInbox.Compaction }),
        error: [ConflictError, SessionNotFoundError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.compact",
            summary: "Compact session",
            description:
              "Durably admit a session compaction request. Steers by default: it runs at the next step boundary instead of waiting behind queued prompts.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("session.wait", "/api/experimental/session/:sessionID/wait", {
        params: { sessionID: Session.ID },
        success: HttpApiSchema.NoContent,
        error: [SessionNotFoundError, ServiceUnavailableError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.session.wait",
            summary: "Wait for session",
            description: "Wait for a session agent loop to become idle.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("session.revert.stage", "/api/session/:sessionID/revert/stage", {
        params: { sessionID: Session.ID },
        payload: Schema.Struct({
          messageID: SessionMessage.ID,
          files: Schema.Boolean.pipe(Schema.optional),
          paths: Schema.Array(RelativePath).pipe(Schema.optional),
        }),
        success: Schema.Struct({ data: Session.Revert }),
        error: [MessageNotFoundError, SessionNotFoundError, SessionBusyError, UnknownError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.revert.stage",
            summary: "Stage session revert",
            description:
              "Stage or move a reversible session boundary and optionally apply its file changes. Limit the restore to chosen paths to revert only those files.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.delete("session.revert.clear", "/api/session/:sessionID/revert", {
        params: { sessionID: Session.ID },
        success: HttpApiSchema.NoContent,
        error: [SessionNotFoundError, SessionBusyError, UnknownError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(OpenApi.annotations({ identifier: "session.revert.clear", summary: "Clear staged revert" })),
    )
    .add(
      HttpApiEndpoint.post("session.revert.commit", "/api/session/:sessionID/revert/commit", {
        params: { sessionID: Session.ID },
        success: HttpApiSchema.NoContent,
        error: [SessionNotFoundError, SessionBusyError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(OpenApi.annotations({ identifier: "session.revert.commit", summary: "Commit staged revert" })),
    )
    .add(
      HttpApiEndpoint.post("session.revert.undo", "/api/session/:sessionID/revert/undo", {
        params: { sessionID: Session.ID },
        success: Schema.Struct({ data: Schema.Array(RelativePath) }),
        error: [SessionNotFoundError, SessionBusyError, ConflictError, UnknownError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.revert.undo",
            description:
              "Restore the files a committed revert changed. The workspace is compared with the tree the revert produced first; a later edit to any affected file is reported as a conflict and nothing is overwritten.",
            summary: "Undo a committed revert",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.get("session.context", "/api/session/:sessionID/context", {
        params: { sessionID: Session.ID },
        success: Schema.Struct({ data: Schema.Array(PublicSessionMessage) }),
        error: [SessionNotFoundError, UnknownError],
      })
        .middleware(sessionLocationMiddleware)
        .annotateMerge(
        OpenApi.annotations({
          identifier: "session.context",
          summary: "Get session context",
          description: "Retrieve the active context messages for a session (all messages after the last compaction).",
        }),
      ),
    )
    .add(
      HttpApiEndpoint.get("session.diff", "/api/session/:sessionID/diff", {
        params: { sessionID: Session.ID },
        query: Schema.Struct({
          from: Schema.optional(SessionMessage.ID).annotate({
            description: "User message whose turn to diff. Defaults to the turn of the newest user message.",
          }),
          to: Schema.optional(SessionMessage.ID).annotate({
            description: "Later user message whose turn ends the range. Defaults to the turn of `from` alone.",
          }),
          context: Schema.NumberFromString.pipe(Schema.decodeTo(NonNegativeInt), Schema.optional).annotate({
            description: "Unchanged lines around each hunk. Omit for full-file patches.",
          }),
        }),
        success: Schema.Struct({ data: Schema.Array(FileDiff.Info) }),
        error: [InvalidRequestError, MessageNotFoundError, SessionNotFoundError, UnknownError, LocationNotFoundError],
      })
        .middleware(sessionLocationMiddleware)
        .annotateMerge(
        OpenApi.annotations({
          identifier: "session.diff",
          summary: "Diff session turns",
          description:
            "Structured per-file diffs of the files a turn changed. A turn runs from the first prompt after the session was last idle until its next idle marker, so prompts steered in while it was busy belong to the same turn; `to` extends the range through a later turn. Compares the range's first recorded snapshot with its last; a step still running in the active session compares against the working copy. Ranges that span a location change are rejected. In sessions without any idle marker, a prompt's turn spans until the next user message.",
        }),
      ),
    )
    .add(
      HttpApiEndpoint.get("session.inbox.list", "/api/session/:sessionID/inbox", {
        params: { sessionID: Session.ID },
        success: Schema.Struct({ data: Schema.Array(PublicInboxInfo) }),
        error: SessionNotFoundError,
      })
        .middleware(sessionLocationMiddleware)
        .annotateMerge(
        OpenApi.annotations({
          identifier: "session.inbox.list",
          summary: "List session inbox",
          description:
            "List durable enqueued session work not yet delivered, ordered by enqueue sequence. Includes user, synthetic, compaction, and move items.",
        }),
      ),
    )
    .add(
      HttpApiEndpoint.delete("session.inbox.cancel", "/api/session/:sessionID/inbox/:inboxID", {
        params: { sessionID: Session.ID, inboxID: SessionMessage.ID },
        success: HttpApiSchema.NoContent,
        error: SessionNotFoundError,
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
        OpenApi.annotations({
          identifier: "session.inbox.cancel",
          summary: "Cancel inbox input",
          description: "Cancel an inbox item that has not yet been delivered. Unavailable items are a no-op.",
        }),
      ),
    )
    .add(
      HttpApiEndpoint.patch("session.inbox.update", "/api/session/:sessionID/inbox/:inboxID", {
        params: { sessionID: Session.ID, inboxID: SessionMessage.ID },
        payload: Schema.Struct({ delivery: SessionInbox.Delivery }),
        success: HttpApiSchema.NoContent,
        error: [ConflictError, SessionNotFoundError],
      }).annotateMerge(
        OpenApi.annotations({
          identifier: "session.inbox.update",
          summary: "Update inbox item",
          description: "Change a pending inbox item's delivery mode. Steering wakes session execution.",
        }),
      ),
    )
    .add(
      HttpApiEndpoint.put("session.inbox.reorder", "/api/session/:sessionID/inbox", {
        params: { sessionID: Session.ID },
        payload: Schema.Struct({
          ids: Schema.Array(SessionMessage.ID).annotate({
            description:
              "The queued prompts in the order they should run. Must name exactly the prompts still pending.",
          }),
        }),
        success: Schema.Struct({ data: Schema.Array(PublicInboxInfo) }),
        error: [ConflictError, InvalidRequestError, SessionNotFoundError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.inbox.reorder",
            summary: "Reorder queued session input",
            description:
              "Set the order queued prompts run in. The IDs must name exactly the queued prompts that are still pending, so an order built from a queue that has since changed is rejected instead of applied. An order identical to the current one writes nothing.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.get(
        "session.instructions.entry.list",
        "/api/experimental/session/:sessionID/instructions/entries",
        {
          params: { sessionID: Session.ID },
          success: Schema.Struct({ data: Schema.Array(InstructionEntry.Info) }),
          error: SessionNotFoundError,
        },
      )
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.session.instructions.entry.list",
            summary: "List instruction entries",
            description: "List API-managed instruction entries attached to the session.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.put(
        "session.instructions.entry.put",
        "/api/experimental/session/:sessionID/instructions/entries/:key",
        {
          params: { sessionID: Session.ID, key: InstructionEntry.Key },
          payload: Schema.Struct({ value: Schema.Json }),
          success: HttpApiSchema.NoContent,
          error: [SessionNotFoundError, InstructionEntry.ValueTooLargeError],
        },
      )
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.session.instructions.entry.put",
            summary: "Put instruction entry",
            description:
              "Attach or replace one durable instruction entry. Changes announce as updates at the next step boundary.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.delete(
        "session.instructions.entry.remove",
        "/api/experimental/session/:sessionID/instructions/entries/:key",
        {
          params: { sessionID: Session.ID, key: InstructionEntry.Key },
          success: HttpApiSchema.NoContent,
          error: SessionNotFoundError,
        },
      )
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "experimental.session.instructions.entry.remove",
            summary: "Remove instruction entry",
            description:
              "Remove one instruction entry; the removal is announced to the model at the next step boundary.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("session.generate", "/api/session/:sessionID/generate", {
        params: { sessionID: Session.ID },
        payload: Schema.Struct({ prompt: Schema.String }),
        success: Schema.Struct({
          data: Schema.Struct({ text: Schema.String }),
        }).annotate({ identifier: "SessionGenerateResponse" }),
        error: [SessionNotFoundError, ServiceUnavailableError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.generate",
            summary: "Generate text from session context",
            description: "Generate transient text from the current session context without mutating session history.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.get("session.log", "/api/experimental/session/:sessionID/log", {
        params: { sessionID: Session.ID },
        query: {
          after: Schema.NumberFromString.pipe(Schema.decodeTo(Event.Seq), Schema.optional),
          follow: BooleanFromString.pipe(Schema.optional),
        },
        success: HttpApiSchema.StreamSse({
          data: Schema.Union([SessionEvent.Durable, EventLog.Synced]).annotate({ identifier: "SessionLogItem" }),
        }),
        error: SessionNotFoundError,
      })
        .annotateMerge(
        OpenApi.annotations({
          identifier: "session.log",
          summary: "Read the session log",
          description:
            "Experimental durable session event log. Reads events after an exclusive aggregate sequence and continues with live events when follow=true.",
        }),
      ),
    )
    .add(
      HttpApiEndpoint.post("session.interrupt", "/api/session/:sessionID/interrupt", {
        params: { sessionID: Session.ID },
        query: { resume: BooleanFromString.pipe(Schema.optional) },
        success: Schema.Struct({
          interrupted: Schema.Boolean.annotate({
            description: "Whether an active execution owned by this OpenBots process was interrupted.",
          }),
        }).annotate({ identifier: "SessionInterruptResponse" }),
        error: SessionNotFoundError,
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.interrupt",
            summary: "Interrupt session execution",
            description:
              "Interrupt active execution owned by this OpenBots process. Returns interrupted=true when an active execution was interrupted and false for the idle no-op. When resume=true, execution resumes pending steering input and next-in-line control items (manual compaction, moves) while queued prompts remain parked.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.get("session.task.list", "/api/experimental/session/:sessionID/task-plans", {
        params: { sessionID: Session.ID },
        success: TaskPlanView.Snapshot,
        error: SessionNotFoundError,
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.task.list",
            summary: "List session task plans",
            description:
              "Persisted task plans for one session, newest first, with the controls each task currently accepts. Reads the projected rows, so a client never has to infer execution from an event stream.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("session.task.control", "/api/experimental/session/:sessionID/task-control", {
        params: { sessionID: Session.ID },
        payload: TaskPlanView.ControlRequest,
        success: TaskPlanView.ControlResponse,
        error: [SessionNotFoundError, InvalidRequestError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.task.control",
            summary: "Control a task or plan",
            description:
              "Pause, resume, retry, cancel, skip, approve or deny one task, or pause, resume or cancel a plan. The scheduler validates the action, stops work cooperatively and records the status it actually reached; a refused action changes nothing.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("session.task.revise", "/api/experimental/session/:sessionID/task-revise", {
        params: { sessionID: Session.ID },
        payload: TaskPlanRevision.Request,
        success: TaskPlanRevision.Response,
        error: [SessionNotFoundError, InvalidRequestError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.task.revise",
            summary: "Preview or apply a plan revision",
            description:
              "Add, edit, remove, skip, reorder, re-prioritise or re-wire a plan's tasks. A preview changes nothing; applying is validated against the live run, refuses to rewrite running or finished work, and records the revision.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.get("session.task.history", "/api/experimental/session/:sessionID/task-history", {
        params: { sessionID: Session.ID },
        query: { planID: TaskPlan.ID },
        success: TaskHistory.History,
        error: [SessionNotFoundError, InvalidRequestError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.task.history",
            description:
              "The durable timeline, attempts, evidence and evidence-based completion decision of one plan. Verification is derived from what each task recorded, so a finished task without proof is never reported as verified.",
            summary: "Read a plan's execution history",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.get("session.task.verification", "/api/experimental/session/:sessionID/task-verification", {
        params: { sessionID: Session.ID },
        query: { planID: TaskPlan.ID },
        success: TaskVerification.Report,
        error: [SessionNotFoundError, InvalidRequestError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.task.verification",
            description:
              "Requirement coverage, checks, findings and the verification decision for one plan, derived from its persisted tasks and evidence. A missing or failed mandatory check never reports the plan as verified.",
            summary: "Read a plan's AI verification report",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.get("session.task.investigations", "/api/experimental/session/:sessionID/task-investigations", {
        params: { sessionID: Session.ID },
        query: { planID: TaskPlan.ID },
        success: Investigation.Report,
        error: [SessionNotFoundError, InvalidRequestError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.task.investigations",
            description:
              "Read-only investigations derived from a plan's failed tasks, failed checks and recorded commands. Each carries a bounded, redacted snapshot, evidence-backed hypotheses and one bounded correction request; nothing is executed and no failure is reopened twice.",
            summary: "Read a plan's error investigations",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("session.task.remediate", "/api/experimental/session/:sessionID/task-remediate", {
        params: { sessionID: Session.ID },
        payload: Investigation.RemediationRequest,
        success: Investigation.RemediationResponse,
        error: [SessionNotFoundError, InvalidRequestError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.task.remediate",
            description:
              "Approve the one correction an investigation proposed and start a new attempt through the scheduler's existing retry control. The approved correction is bounded and redacted, and the resulting verification is re-derived from the new attempt.",
            summary: "Apply an approved investigation remediation",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.get("session.task.replay", "/api/experimental/session/:sessionID/task-replay", {
        params: { sessionID: Session.ID },
        query: {
          planID: TaskPlan.ID,
          /** The event the window is centred on; absent selects the latest recorded event. */
          cursor: Schema.optional(Schema.String),
          direction: Schema.optional(Replay.Direction),
          limit: Schema.optional(Schema.NumberFromString),
          /** Two events whose reconstructed states are compared in this response. */
          left: Schema.optional(Schema.String),
          right: Schema.optional(Schema.String),
        },
        success: Replay.Snapshot,
        error: [SessionNotFoundError, InvalidRequestError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.task.replay",
            description:
              "A read-only execution timeline projected from a plan's persisted tasks, evidence and timeline, with a bounded window around one event, checkpoint markers, attempt lineage and integrity. Checkpoints carry what a restart from each would preserve. The current workspace is fingerprinted without reading file contents, an unproven workspace is never reported as restart eligible, and no projection runs a tool or repeats a side effect.",
            summary: "Read a plan's execution replay",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("session.task.restart", "/api/experimental/session/:sessionID/task-restart", {
        params: { sessionID: Session.ID },
        payload: Replay.RestartRequest,
        success: Replay.RestartResponse,
        error: [SessionNotFoundError, InvalidRequestError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.task.restart",
            description:
              "Start a new attempt from a checkpoint through the scheduler's existing retry control. Only a failed or interrupted attempt with a matching workspace is eligible; an external action requires explicit approval, and the previous attempt is never rewritten.",
            summary: "Restart a task from a checkpoint",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("session.task.correct", "/api/experimental/session/:sessionID/task-correct", {
        params: { sessionID: Session.ID },
        payload: TaskVerification.CorrectionRequest,
        success: TaskVerification.CorrectionResponse,
        error: [SessionNotFoundError, InvalidRequestError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.task.correct",
            description:
              "Execute the one correction the verification report allows through the scheduler's retry control. The verification report is re-derived from settled rows afterwards, so the correction is never recorded as applied before the retry ran.",
            summary: "Execute and re-verify a task correction",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("session.task.export", "/api/experimental/session/:sessionID/task-export", {
        params: { sessionID: Session.ID },
        payload: TaskHistory.ExportRequest,
        success: TaskHistory.Export,
        error: [SessionNotFoundError, InvalidRequestError],
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.task.export",
            description:
              "Render one plan's execution report as Markdown or JSON. The report is built from the persisted history, with secret-shaped text redacted, and only for this session's own plan.",
            summary: "Export a plan's execution report",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("session.background", "/api/session/:sessionID/background", {
        params: { sessionID: Session.ID },
        success: HttpApiSchema.NoContent,
        error: SessionNotFoundError,
      })
        .middleware(sessionInstanceMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.background",
            summary: "Background blocking session tools",
            description:
              "Move active foreground backgroundable tools for this session into background observation. Idle requests are a no-op.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.get("session.message", "/api/session/:sessionID/message/:messageID", {
        params: { sessionID: Session.ID, messageID: SessionMessage.ID },
        success: Schema.Struct({ data: PublicSessionMessage }),
        error: [SessionNotFoundError, MessageNotFoundError],
      })
        .middleware(sessionLocationMiddleware)
        .annotateMerge(
        OpenApi.annotations({
          identifier: "session.message.get",
          summary: "Get session message",
          description: "Retrieve one projected message owned by the Session.",
        }),
      ),
    )
    .add(
      HttpApiEndpoint.get("session.form.list", "/api/session/:sessionID/form", {
        params: { sessionID: Schema.String },
        success: Schema.Struct({ data: Schema.Array(Form.Info) }),
        error: SessionNotFoundError,
      })
        .middleware(formLocationMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.form.list",
            summary: "List session forms",
            description: "Retrieve pending forms for a session.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("session.form.create", "/api/session/:sessionID/form", {
        params: { sessionID: Schema.String },
        payload: FormCreatePayload,
        success: Schema.Struct({ data: Form.Info }),
        error: [SessionNotFoundError, ConflictError, InvalidRequestError],
      })
        .middleware(formLocationMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.form.create",
            summary: "Create session form",
            description: "Create a form for a session.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.get("session.form.get", "/api/session/:sessionID/form/:formID", {
        params: { sessionID: Schema.String, formID: Form.ID },
        success: Schema.Struct({ data: Form.Detail }),
        error: [SessionNotFoundError, FormNotFoundError],
      })
        .middleware(formLocationMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.form.get",
            summary: "Get session form",
            description: "Retrieve a form and its current state for a session.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.post("session.form.reply", "/api/session/:sessionID/form/:formID/reply", {
        params: { sessionID: Schema.String, formID: Form.ID },
        payload: Form.Reply,
        success: HttpApiSchema.NoContent,
        error: [SessionNotFoundError, FormAlreadySettledError, FormInvalidAnswerError, FormNotFoundError],
      })
        .middleware(formLocationMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.form.reply",
            summary: "Reply to form",
            description: "Submit an answer to a pending form.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.delete("session.form.cancel", "/api/session/:sessionID/form/:formID", {
        params: { sessionID: Schema.String, formID: Form.ID },
        query: Schema.Struct({ message: Schema.optional(Schema.String) }),
        success: HttpApiSchema.NoContent,
        error: [SessionNotFoundError, FormAlreadySettledError, FormNotFoundError],
      })
        .middleware(formLocationMiddleware)
        .annotateMerge(
          OpenApi.annotations({
            identifier: "session.form.cancel",
            summary: "Cancel form",
            description: "Cancel a pending form, optionally telling the asker why it was not answered.",
          }),
        ),
    )
    .add(
      HttpApiEndpoint.put("session.environment", "/api/session/:sessionID/environment", {
        params: { sessionID: Session.ID },
        payload: Schema.Struct({ variables: Schema.Record(Schema.String, Schema.String) }),
        success: HttpApiSchema.NoContent,
        error: SessionNotFoundError,
      }).annotateMerge(
        OpenApi.annotations({
          identifier: "session.environment",
          summary: "Set session environment",
          description: "Replace the process environment used by local shell commands for this session.",
        }),
      ),
    )
    .add(
      HttpApiEndpoint.post("session.view", "/api/session/:sessionID/view", {
        params: { sessionID: Session.ID },
        payload: Schema.Struct({ idle: DateTimeUtcFromMillis }),
        success: HttpApiSchema.NoContent,
        error: SessionNotFoundError,
      })
        .middleware(sessionLocationMiddleware)
        .annotateMerge(
        OpenApi.annotations({
          identifier: "session.view",
          summary: "View session",
          description: "Mark the idle transition observed by the viewer as viewed.",
        }),
      ),
    )
    .annotateMerge(
      OpenApi.annotations({
        title: "session",
        description: "Experimental session routes.",
      }),
    )
