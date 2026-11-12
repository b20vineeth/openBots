export * as KnowledgeTool from "./knowledge.js"

import { ToolFailure } from "@openbots/ai"
import type { Context } from "@openbots/plugin/effect/plugin"
import { Effect, Schema } from "effect"
import { KnowledgeBase } from "../../knowledge-base.js"
import { Permission } from "../../permission.js"
import { SessionStore } from "../../session/store.js"

export const name = "knowledge-base"

export const Input = Schema.Struct({
  query: Schema.String.annotate({ description: "What to look for in the person's saved notes and documents" }),
  limit: Schema.Number.pipe(Schema.optional).annotate({
    description: "Maximum number of passages to return (default 8, max 25)",
  }),
})

export const Output = Schema.Struct({
  results: Schema.Array(
    Schema.Struct({
      source: Schema.Literals(["note", "document"]),
      title: Schema.String,
      reference: Schema.String,
      snippet: Schema.String,
    }),
  ),
})

export const description = [
  "Search the person's Knowledge Base: saved notes, uploaded documents, and their indexed passages.",
  "",
  "Every result carries the source it came from, so a reply can cite the note title or document part instead of asserting from memory.",
  "Knowledge Base holds user material only. Secrets belong in OB-ENV and never appear here; if a value is missing, say so instead of guessing.",
].join("\n")

export const Plugin = {
  id: "tool.knowledge",
  effect: Effect.fn("KnowledgeTool.Plugin")(function* (host: Context) {
    const knowledge = yield* KnowledgeBase.Service
    const permission = yield* Permission.Service
    const sessions = yield* SessionStore.Service

    yield* host.tool
      .transform((editor) =>
        editor.add({
          name,
          options: { codemode: false },
          description,
          input: Input,
          output: Output,
          execute: (input, context) =>
            Effect.gen(function* () {
              yield* permission.assert({
                action: name,
                resources: ["*"],
                save: ["*"],
                sessionID: context.sessionID,
                agent: context.agent,
                source: { type: "tool", messageID: context.messageID, id: context.id },
              })
              // Project scope comes from the conversation, never from the model's input.
              const session = yield* sessions.get(context.sessionID)
              const results = yield* knowledge.search({
                query: input.query,
                projectID: session?.projectV2ID,
                limit: input.limit,
              })
              return {
                output: {
                  results: results.map((hit) => ({
                    source: hit.source,
                    title: hit.title,
                    reference: hit.reference,
                    snippet: hit.snippet,
                  })),
                },
                content:
                  results.length === 0
                    ? `No Knowledge Base entry matches "${input.query}".`
                    : results
                        .map(
                          (hit, index) =>
                            `${index + 1}. ${hit.reference}\n${hit.snippet.replace(/\s+/g, " ").trim()}`,
                        )
                        .join("\n\n"),
                metadata: { results: results.length },
              }
            }).pipe(
              Effect.mapError((error) =>
                error instanceof ToolFailure ? error : new ToolFailure({ message: "Unable to search Knowledge Base", error }),
              ),
            ),
        }),
      )
      .pipe(Effect.orDie)
  }),
}
