import { ExtensionApproval } from "@openbots/core/extension-repository/approval"
import { Location } from "@openbots/core/location"
import { Skill } from "@openbots/core/skill"
import { SkillAuthoring } from "@openbots/core/skill/authoring"
import { SkillExport } from "@openbots/core/skill/export"
import { SkillImport } from "@openbots/core/skill/import"
import {
  ConflictError,
  FileNotFoundError,
  ForbiddenError,
  InvalidRequestError,
} from "@openbots/protocol/errors"
import { Global } from "@openbots/util/global"
import { Effect, Option, Schema } from "effect"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import { Api } from "../api"
import { acting } from "../identity"
import { response } from "../location"

type ProtocolFailure = InvalidRequestError | ConflictError | ForbiddenError | FileNotFoundError

/** Maps authoring failures onto protocol errors so the renderer can show the original message. */
const attempt = <A>(file: string, run: () => Promise<A>): Effect.Effect<A, ProtocolFailure> =>
  Effect.tryPromise(run).pipe(
    Effect.catch((error): Effect.Effect<never, ProtocolFailure> => {
      if (!(error instanceof SkillAuthoring.Failure)) return Effect.die(error)
      switch (error.code) {
        case "INVALID":
          return Effect.fail(new InvalidRequestError({ message: error.message, field: error.field }))
        case "CONFLICT":
          return Effect.fail(new ConflictError({ message: error.message, resource: "skill" }))
        case "FORBIDDEN":
          return Effect.fail(new ForbiddenError({ message: error.message }))
        case "NOT_FOUND":
          return Effect.fail(new FileNotFoundError({ path: file, message: error.message }))
      }
    }),
  )

const skillRoots = Effect.fn(function* () {
  const global = yield* Global.Service
  const location = yield* Location.Service
  return SkillAuthoring.roots({ global: global.config, directory: location.directory })
})

/** Imported instructions are untrusted data: only the copy pipeline runs, never a source script. */
const importRoot = (roots: SkillAuthoring.Roots, scope: "global" | "project") =>
  scope === "global" ? roots.global : roots.project

export const SkillHandler = HttpApiBuilder.group(Api, "server.skill", (handlers) =>
  handlers
    .handle("skill.list", () => response(Skill.Service.use((skill) => skill.list())))
    .handle(
      "skill.read",
      Effect.fn(function* (ctx) {
        const roots = yield* skillRoots()
        return yield* attempt(ctx.payload.path, () => SkillAuthoring.read({ roots, file: ctx.payload.path }))
      }),
    )
    .handle(
      "skill.create",
      Effect.fn(function* (ctx) {
        const roots = yield* skillRoots()
        const root = ctx.payload.scope === "global" ? roots.global : roots.project
        yield* attempt(ctx.payload.name, () =>
          SkillAuthoring.create({
            root,
            name: ctx.payload.name,
            description: ctx.payload.description,
            instructions: ctx.payload.instructions,
          }),
        )
        return HttpApiSchema.NoContent.make()
      }),
    )
    .handle(
      "skill.update",
      Effect.fn(function* (ctx) {
        const roots = yield* skillRoots()
        yield* attempt(ctx.payload.path, () =>
          SkillAuthoring.update({
            roots,
            file: ctx.payload.path,
            name: ctx.payload.name,
            description: ctx.payload.description,
            instructions: ctx.payload.instructions,
            revision: ctx.payload.revision,
          }),
        )
        return HttpApiSchema.NoContent.make()
      }),
    )
    .handle(
      "skill.delete",
      Effect.fn(function* (ctx) {
        const roots = yield* skillRoots()
        yield* attempt(ctx.payload.path, () => SkillAuthoring.remove({ roots, file: ctx.payload.path }))
        return HttpApiSchema.NoContent.make()
      }),
    )
    .handle(
      "skill.export",
      Effect.fn(function* (ctx) {
        const skill = yield* Skill.Service
        const discovered = yield* skill.list()
        // Export accepts only a path discovery currently reports, so the endpoint cannot read an
        // arbitrary file from disk and copy it to a destination the caller chose.
        if (!discovered.some((entry) => entry.path === ctx.payload.path))
          return yield* new ForbiddenError({ message: "Only a discovered skill can be exported." })
        return yield* attempt(ctx.payload.path, () =>
          SkillExport.exportSkill({ path: ctx.payload.path, destination: ctx.payload.destination }),
        )
      }),
    )
    .handle(
      "skill.importPreview",
      Effect.fn(function* (ctx) {
        const roots = yield* skillRoots()
        const skill = yield* Skill.Service
        const discovered = yield* skill.list()
        return yield* attempt("import", () =>
          SkillImport.preview({
            source: ctx.payload.source,
            root: importRoot(roots, ctx.payload.scope),
            scope: ctx.payload.scope,
            discovered,
          }),
        )
      }),
    )
    .handle(
      "skill.importApproval",
      Effect.fn(function* (ctx) {
        const caller = yield* acting()
        const roots = yield* skillRoots()
        const skill = yield* Skill.Service
        const discovered = yield* skill.list()
        const inspection = yield* attempt("import", () =>
          SkillImport.inspect({
            source: ctx.payload.source,
            root: importRoot(roots, ctx.payload.scope),
            scope: ctx.payload.scope,
            discovered,
          }),
        )
        try {
          // The revision, the source and the content digest come from the backend's own inspection,
          // never from the caller.
          const request = yield* attempt("import", async () =>
            SkillImport.approvalRequest({
              source: ctx.payload.source,
              sourceLocation: inspection.source.location,
              ...(inspection.source.commit ? { commit: inspection.source.commit } : {}),
              digest: await SkillImport.contentDigest(
                inspection.checkout,
                inspection.skills.filter((skill) => ctx.payload.names.includes(skill.name)),
              ),
              scope: ctx.payload.scope,
              projectID: caller.projectID,
              names: ctx.payload.names,
            }),
          )
          const approvals = yield* ExtensionApproval.Service
          const view = yield* approvals.submit({ request, requestedBy: caller.actor, projectID: caller.projectID })
          return yield* response(Effect.succeed(view))
        } finally {
          yield* Effect.promise(() => inspection.cleanup())
        }
      }),
    )
    .handle(
      "skill.importInstall",
      Effect.fn(function* (ctx) {
        const caller = yield* acting()
        const roots = yield* skillRoots()
        const skill = yield* Skill.Service
        const discovered = yield* skill.list()
        const approvals = yield* ExtensionApproval.Service
        const decoded = Schema.decodeUnknownOption(ExtensionApproval.ID)(ctx.payload.approval)
        if (Option.isNone(decoded))
          return yield* new InvalidRequestError({ message: "That approval id is not valid.", field: "approval" })
        const installed = yield* attempt("import", () =>
          SkillImport.install({
            source: ctx.payload.source,
            root: importRoot(roots, ctx.payload.scope),
            scope: ctx.payload.scope,
            projectID: caller.projectID,
            names: ctx.payload.names,
            replace: ctx.payload.replace,
            discovered,
            approval: {
              id: ctx.payload.approval,
              actor: caller.actor,
              projectID: caller.projectID,
              // The import states the source, revision, scope and selection it is about to write; the
              // backend compares them with what was approved and spends the record once.
              consume: (request) =>
                Effect.runPromise(
                  approvals
                    .consume({
                      id: decoded.value,
                      request,
                      actor: caller.actor,
                      projectID: caller.projectID,
                    })
                    .pipe(
                      Effect.mapError(
                        (error) =>
                          new SkillAuthoring.Failure(
                            error.code === "CHANGED" ? "CONFLICT" : "FORBIDDEN",
                            error.message,
                          ),
                      ),
                      Effect.map(() => undefined),
                    ),
                ),
            },
          }),
        )
        yield* approvals.audit({
          event: "installation.completed",
          actor: caller.actor,
          outcome: "installed",
          operation: "install",
          kind: "skill",
          target: ctx.payload.names.join(", "),
          projectID: caller.projectID,
        })
        return installed
      }),
    ),
)
