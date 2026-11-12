import { describe, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { Effect, Layer } from "effect"
import { Global } from "@openbots/util/global"
import { ProjectV2ID } from "@openbots/schema/project-v2-id"
import { AppNodeBuilder } from "../src/effect/app-node-builder"
import { KnowledgeBase } from "../src/knowledge-base"
import { LayerNode } from "@openbots/util/effect/layer-node"

const markdown = `# AI Browser Automation Agent

The browser automation agent closes the tabs it opened and reports the closure summary.

## Checklist

- Capture the current page
- Stop when the task is done

\`\`\`ts
const agent = createAgent({ browser: true })
\`\`\`
`

const encoder = new TextEncoder()

// Minimal generated fixtures: a deflated DOCX document part and a Flate-compressed PDF text stream.
const DOCX = "UEsDBBQAAAAIAAAAAAC3tDmCbQAAAKwAAAARAAAAd29yZC9kb2N1bWVudC54bWxtjl0OQEAMhK/SOIDlVRYvTuAGfioEW+mW5fZSicSDl2+ayUymtjzXBQ5kP5HLozROorKwIeup21d0ondL/aW6KVghRYXbQpcmgHfXEs3WqK/kh0/6W6nRS8MCMiIE4hkZhom9xD9N866azys3UEsBAhQAFAAAAAgAAAAAALe0OYJtAAAArAAAABEAAAAAAAAAAAAAAAAAAAAAAHdvcmQvZG9jdW1lbnQueG1sUEsFBgAAAAABAAEAPwAAAJwAAAAAAA=="
const PDF = "JVBERi0xLjQKMSAwIG9iago8PCAvTGVuZ3RoIDY1IC9GaWx0ZXIgL0ZsYXRlRGVjb2RlID4+CnN0cmVhbQpzClHQdzNUMDRSCElTMDdSMDcyUAhJUdAILE0sKkktyqlUKEotS80rTVVIL0otB6krSC1KTs0r0dNUCMlScA0BAAplbmRzdHJlYW0KZW5kb2JqCnRyYWlsZXIKPDw+PgolJUVPRgo="

const directory = () => mkdtempSync(path.join(tmpdir(), "openbots-knowledge-"))

const run = <A, E>(data: string, effect: Effect.Effect<A, E, KnowledgeBase.Service>) =>
  Effect.runPromise(
    effect.pipe(
      Effect.provide(
        AppNodeBuilder.build(LayerNode.group([KnowledgeBase.node]), [
          Global.node.replace(Layer.succeed(Global.Service, Global.Service.of(Global.make({ data })))),
        ]),
      ),
    ),
  )

const upload = (name: string, bytes: Uint8Array, scope?: { projectID: ProjectV2ID }) =>
  Effect.gen(function* () {
    const knowledge = yield* KnowledgeBase.Service
    return yield* knowledge.upload({
      name,
      data: Buffer.from(bytes).toString("base64"),
      ...(scope ? { scope: "project" as const, projectID: scope.projectID } : {}),
    })
  })

describe("KnowledgeBase Markdown upload", () => {
  test("indexes Markdown and returns it from search", async () => {
    const data = directory()
    const result = await run(
      data,
      Effect.gen(function* () {
        const knowledge = yield* KnowledgeBase.Service
        const file = yield* upload("AI_Browser_Automation_Agent_v1.3_FINAL_Closure_Summary.md", encoder.encode(markdown))
        const hits = yield* knowledge.search({ query: "browser automation" })
        const stats = yield* knowledge.stats()
        return { file, hits, stats }
      }),
    )

    expect(result.file.index).toBe("indexed")
    expect(result.file.kind).toBe("markdown")
    expect(result.file.chunks.length).toBeGreaterThan(0)
    expect(result.file.text).toContain("```ts")
    expect(result.hits.some((hit) => hit.id === result.file.id)).toBe(true)
    expect(result.stats).toMatchObject({
      documents: 1,
      chunks: result.file.chunks.length,
      failed: 0,
    })
  })

  test("indexes Markdown written with a UTF-8 BOM and CRLF line endings", async () => {
    const data = directory()
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...encoder.encode("# Notes\r\n\r\n- one\r\n- two\r\n")])
    const file = await run(data, upload("notes.md", bytes))
    expect(file.index).toBe("indexed")
    expect(file.text).toBe("# Notes\n\n- one\n- two\n")
  })

  test("reports a failed document with a specific error and no passages", async () => {
    const data = directory()
    const file = await run(data, upload("renamed.md", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01])))
    expect(file).toMatchObject({
      index: "failed",
      chunks: [],
      indexError: "This file contains binary content, not text.",
    })
  })

  test("reindexes a failed document from its stored source without duplicating passages", async () => {
    const data = directory()
    const result = await run(
      data,
      Effect.gen(function* () {
        const knowledge = yield* KnowledgeBase.Service
        const failed = yield* upload("closure.md", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]))
        expect(failed.index).toBe("failed")

        // Stand in for a decoder fix: the stored source can now be read as Markdown.
        yield* Effect.promise(() =>
          Bun.write(path.join(data, "knowledge", "blobs", failed.id), encoder.encode(markdown)),
        )
        const recovered = yield* knowledge.reindex(failed.id)
        const repeated = yield* knowledge.reindex(failed.id)
        const hits = yield* knowledge.search({ query: "closure summary" })
        return { failed, recovered, repeated, hits }
      }),
    )

    expect(result.recovered.index).toBe("indexed")
    expect(result.recovered.chunks.length).toBeGreaterThan(0)
    expect(result.recovered.chunks).toEqual(result.repeated.chunks)
    expect(result.hits.filter((hit) => hit.id === result.failed.id)).toHaveLength(1)
  })

  test("reindexes an indexed document in place", async () => {
    const data = directory()
    const result = await run(
      data,
      Effect.gen(function* () {
        const knowledge = yield* KnowledgeBase.Service
        const file = yield* upload("summary.md", encoder.encode(markdown))
        const reindexed = yield* knowledge.reindex(file.id)
        const hits = yield* knowledge.search({ query: "checklist" })
        return { file, reindexed, hits }
      }),
    )

    expect(result.file.index).toBe("indexed")
    expect(result.reindexed.chunks).toEqual(result.file.chunks)
    expect(result.hits.filter((hit) => hit.id === result.file.id)).toHaveLength(1)
  })

  test("still indexes PDF and DOCX uploads", async () => {
    const data = directory()
    const result = await run(
      data,
      Effect.gen(function* () {
        return {
          docx: yield* upload("runbook.docx", Buffer.from(DOCX, "base64")),
          pdf: yield* upload("report.pdf", Buffer.from(PDF, "base64")),
        }
      }),
    )

    expect(result.docx.index).toBe("indexed")
    expect(result.docx.text).toContain("Deployment runbook")
    expect(result.pdf.index).toBe("indexed")
    expect(result.pdf.text).toContain("Quarterly revenue grew 12 percent.")
    expect(result.pdf.chunks.length).toBeGreaterThan(0)
  })

  test("keeps project documents inside their project and global documents everywhere", async () => {
    const data = directory()
    const owner = ProjectV2ID.make("prj_owner")
    const other = ProjectV2ID.make("prj_other")
    const result = await run(
      data,
      Effect.gen(function* () {
        const knowledge = yield* KnowledgeBase.Service
        const projectFile = yield* upload("project.md", encoder.encode(markdown), { projectID: owner })
        const globalFile = yield* upload("global.md", encoder.encode(markdown))
        return {
          projectFile,
          globalFile,
          ownerFiles: yield* knowledge.files({ projectID: owner }),
          otherFiles: yield* knowledge.files({ projectID: other }),
          globalFiles: yield* knowledge.files(),
          ownerHits: yield* knowledge.search({ query: "browser automation", projectID: owner }),
          otherHits: yield* knowledge.search({ query: "browser automation", projectID: other }),
        }
      }),
    )

    expect(result.ownerFiles.map((file) => file.id).sort()).toEqual([result.projectFile.id, result.globalFile.id].sort())
    expect(result.otherFiles.map((file) => file.id)).toEqual([result.globalFile.id])
    expect(result.globalFiles.map((file) => file.id)).toEqual([result.globalFile.id])
    expect(result.ownerHits.some((hit) => hit.id === result.projectFile.id)).toBe(true)
    expect(result.otherHits.some((hit) => hit.id === result.projectFile.id)).toBe(false)
    expect(result.otherHits.some((hit) => hit.id === result.globalFile.id)).toBe(true)
  })
})
