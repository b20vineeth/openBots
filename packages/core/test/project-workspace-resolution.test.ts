import { describe, expect } from "bun:test"
import { Effect } from "effect"
import path from "path"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { Bus } from "@openbots/core/bus"
import { Database } from "@openbots/core/database/database"
import { ProjectV2 } from "@openbots/core/project-v2"
import { AbsolutePath } from "@openbots/core/schema"
import { testEffect } from "./lib/effect"

const it = testEffect(AppNodeBuilder.build(LayerNode.group([ProjectV2.node, Database.node, Bus.node])))

const abs = (value: string) => AbsolutePath.make(path.resolve(process.platform === "win32" ? "C:" + value : value))

describe("ProjectV2 workspace resolution", () => {
  it.effect("the stored primary folder answers for an implicit conversation", () =>
    Effect.gen(function* () {
      const main = abs("/w/main")
      const shared = abs("/w/shared")

      expect(yield* ProjectV2.locationFor({ roots: [main, shared], defaultRoot: shared })).toBe(shared)
    }),
  )

  it.effect("a single folder is unambiguous without a stored primary", () =>
    Effect.gen(function* () {
      const main = abs("/w/main")

      expect(yield* ProjectV2.locationFor({ roots: [main], defaultRoot: null })).toBe(main)
    }),
  )

  it.effect("several folders without a primary require an explicit choice", () =>
    Effect.gen(function* () {
      const error = yield* ProjectV2.locationFor({
        roots: [abs("/w/a"), abs("/w/b")],
        defaultRoot: null,
      }).pipe(Effect.flip)

      expect(error._tag).toBe("ProjectV2.ValidationError")
      if (error._tag === "ProjectV2.ValidationError") expect(error.field).toBe("location")
    }),
  )

  it.effect("a folderless project has no directory to run in", () =>
    Effect.gen(function* () {
      const implicit = yield* ProjectV2.locationFor({ roots: [], defaultRoot: null }).pipe(Effect.flip)
      expect(implicit._tag).toBe("ProjectV2.ValidationError")
      if (implicit._tag === "ProjectV2.ValidationError") expect(implicit.field).toBe("projectV2ID")

      const explicit = yield* ProjectV2.locationFor({ roots: [], defaultRoot: null }, abs("/w/anywhere")).pipe(
        Effect.flip,
      )
      expect(explicit._tag).toBe("ProjectV2.ValidationError")
      if (explicit._tag === "ProjectV2.ValidationError") expect(explicit.field).toBe("location")
    }),
  )

  it.effect("an explicit location must stay inside the project's folders", () =>
    Effect.gen(function* () {
      const main = abs("/w/main")
      const inside = AbsolutePath.make(path.join(main, "src"))

      expect(yield* ProjectV2.locationFor({ roots: [main], defaultRoot: main }, inside)).toBe(inside)

      const outside = yield* ProjectV2.locationFor({ roots: [main], defaultRoot: main }, abs("/w/elsewhere")).pipe(
        Effect.flip,
      )
      expect(outside._tag).toBe("ProjectV2.ValidationError")
      if (outside._tag === "ProjectV2.ValidationError") expect(outside.field).toBe("location")
    }),
  )

  it.effect("a stale primary is never trusted over the configured folders", () =>
    Effect.gen(function* () {
      const main = abs("/w/main")
      const stale = abs("/w/gone")

      expect(yield* ProjectV2.locationFor({ roots: [main], defaultRoot: stale })).toBe(main)

      const ambiguous = yield* ProjectV2.locationFor({ roots: [main, abs("/w/other")], defaultRoot: stale }).pipe(
        Effect.flip,
      )
      expect(ambiguous._tag).toBe("ProjectV2.ValidationError")
    }),
  )

  it.effect("a project created with one folder stores that folder as its primary root", () =>
    Effect.gen(function* () {
      const projects = yield* ProjectV2.Service
      const main = abs("/w/single")

      const created = yield* projects.create({ name: "Single", roots: [main] })

      expect(created.defaultRoot).toBe(main)
    }),
  )

  it.effect("a project created with several folders keeps an explicitly absent primary", () =>
    Effect.gen(function* () {
      const projects = yield* ProjectV2.Service

      const created = yield* projects.create({
        name: "Several",
        roots: [abs("/w/a"), abs("/w/b")],
        defaultRoot: null,
      })

      expect(created.defaultRoot).toBeNull()
    }),
  )

  it.effect("an edit that leaves one folder stores it as the primary root", () =>
    Effect.gen(function* () {
      const projects = yield* ProjectV2.Service
      const main = abs("/w/main")
      const shared = abs("/w/shared")
      const created = yield* projects.create({ name: "Editing", roots: [main, shared], defaultRoot: main })

      const updated = yield* projects.update({ projectID: created.id, roots: [shared], defaultRoot: null })

      expect(updated.roots).toEqual([shared])
      expect(updated.defaultRoot).toBe(shared)
    }),
  )
})
