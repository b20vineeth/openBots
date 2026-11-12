import { describe, expect, test } from "bun:test"
import { ProjectV2ID } from "@openbots/schema/project-v2-id"
import { Knowledge } from "../src/knowledge"

const project = ProjectV2ID.make("prj_one")
const other = ProjectV2ID.make("prj_two")

type StoredDocument = typeof Knowledge.empty

function create(document: StoredDocument, input: Parameters<typeof Knowledge.createEntry>[1]) {
  const result = Knowledge.createEntry(document, input)
  if (!result.ok) throw new Error(result.message)
  return result.value
}

function update(document: StoredDocument, input: Parameters<typeof Knowledge.updateEntry>[1]) {
  const result = Knowledge.updateEntry(document, input)
  if (!result.ok) throw new Error(result.message)
  return result.value
}

describe("knowledge note store", () => {
  test("a global note is visible everywhere and a project note only in its project", () => {
    const global = create(Knowledge.empty, { title: "Release", content: "Tag first", scope: "global" })
    const scoped = create(global.document, {
      title: "Database",
      content: "Migrations run first",
      scope: "project",
      projectID: project,
    })

    expect(Knowledge.filterEntries(scoped.document, { projectID: project }).map((entry) => entry.title)).toEqual([
      "Release",
      "Database",
    ])
    expect(Knowledge.filterEntries(scoped.document, { projectID: other }).map((entry) => entry.title)).toEqual([
      "Release",
    ])
    expect(Knowledge.filterEntries(scoped.document).map((entry) => entry.title)).toEqual(["Release"])
  })

  test("another project's note cannot be changed or removed", () => {
    const created = create(Knowledge.empty, {
      title: "Database",
      content: "Migrations run first",
      scope: "project",
      projectID: project,
    })

    const changed = Knowledge.updateEntry(created.document, { id: created.entry.id, content: "changed", projectID: other })
    expect(changed).toMatchObject({ ok: false, field: "projectID" })
    expect(Knowledge.removeEntry(created.document, created.entry.id, other)).toMatchObject({
      ok: false,
      field: "projectID",
    })
    expect(Knowledge.removeEntry(created.document, created.entry.id, project).ok).toBe(true)
  })

  test("editing content bumps the version while a no-op edit does not", () => {
    const created = create(Knowledge.empty, { title: "Release", content: "Tag first" })
    expect(created.entry.version).toBe(1)

    const edited = update(created.document, { id: created.entry.id, content: "Tag, then publish" })
    expect(edited.entry.version).toBe(2)

    const repeated = update(edited.document, { id: created.entry.id, tags: ["release"] })
    expect(repeated.entry.version).toBe(2)
  })

  test("material that looks like a secret is refused and never stored", () => {
    const secret = Knowledge.createEntry(Knowledge.empty, {
      title: "API key",
      content: `token sk-${"a".repeat(24)}`,
    })
    expect(secret).toMatchObject({ ok: false, field: "content" })
    expect(Knowledge.empty.entries).toHaveLength(0)
  })

  test("URL notes refuse non-http schemes", () => {
    expect(
      Knowledge.createEntry(Knowledge.empty, {
        title: "Run",
        content: "javascript:alert(1)",
        contentType: "url",
      }),
    ).toMatchObject({ ok: false, field: "content" })
    expect(
      Knowledge.createEntry(Knowledge.empty, {
        title: "Docs",
        content: "https://example.com",
        contentType: "url",
      }).ok,
    ).toBe(true)
  })

  test("archived notes leave the default list but stay in storage", () => {
    const created = create(Knowledge.empty, { title: "Old", content: "Superseded" })
    const archived = Knowledge.archiveEntry(created.document, created.entry.id)
    if (!archived.ok) throw new Error(archived.message)

    expect(Knowledge.filterEntries(archived.value.document)).toHaveLength(0)
    expect(Knowledge.filterEntries(archived.value.document, { archived: true })).toHaveLength(1)
  })

  test("a project note requires a project and a global note refuses one", () => {
    expect(Knowledge.createEntry(Knowledge.empty, { title: "Scoped", content: "x", scope: "project" })).toMatchObject({
      ok: false,
      field: "projectID",
    })
    expect(
      Knowledge.createEntry(Knowledge.empty, {
        title: "Global",
        content: "x",
        scope: "global",
        projectID: project,
      }),
    ).toMatchObject({ ok: false, field: "projectID" })
  })

  test("import rejects the whole file when one entry carries a secret", () => {
    const file = {
      kind: "openbots.knowledge",
      version: 1,
      exportedAt: Date.now(),
      entries: [
        { title: "Good", content: "Fine", contentType: "markdown", tags: [] },
        { title: "Bad", content: `password: ${"x".repeat(12)}`, contentType: "markdown", tags: [] },
      ],
    }

    expect(Knowledge.importFile(Knowledge.empty, file).ok).toBe(false)
  })
})
