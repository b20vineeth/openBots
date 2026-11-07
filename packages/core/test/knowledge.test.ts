import { describe, expect, it } from "bun:test"
import { Credential } from "@openbots/schema/credential"
import { Knowledge } from "@openbots/schema/knowledge"
import { ProjectV2 } from "@openbots/schema/project-v2"
import * as Store from "../src/knowledge"

const projectA = ProjectV2.ID.make("prj_a")
const projectB = ProjectV2.ID.make("prj_b")

const created = (input: Knowledge.CreateInput, document: Knowledge.Document = Store.empty) => {
  const outcome = Store.createEntry(document, input)
  if (!outcome.ok) throw new Error(outcome.message)
  return outcome.value
}

describe("Knowledge", () => {
  it("creates a note with an identity, version and default scope", () => {
    const { entry } = created({ title: "Spring Boot config", content: "Use application.yml" })

    expect(entry.id.startsWith("kn_")).toBe(true)
    expect(entry.scope).toBe("global")
    expect(entry.version).toBe(1)
    expect(entry.archived).toBe(false)
    expect(entry.contentType).toBe("markdown")
    expect(entry.sensitivity).toBe("normal")
  })

  it("rejects empty titles and inconsistent scope", () => {
    expect(Store.createEntry(Store.empty, { title: "  ", content: "x" }).ok).toBe(false)
    expect(Store.createEntry(Store.empty, { title: "P", content: "x", scope: "project" }).ok).toBe(false)
    expect(
      Store.createEntry(Store.empty, { title: "P", content: "x", scope: "global", projectID: projectA }).ok,
    ).toBe(false)
  })

  it("bumps the version on a content edit but not on a tag-only edit", () => {
    const { document, entry } = created({ title: "Note", content: "one" })

    const tags = Store.updateEntry(document, { id: entry.id, tags: ["docs"] })
    expect(tags.ok).toBe(true)
    if (!tags.ok) return
    expect(tags.value.entry.version).toBe(1)

    const content = Store.updateEntry(tags.value.document, { id: entry.id, content: "two" })
    expect(content.ok).toBe(true)
    if (!content.ok) return
    expect(content.value.entry.version).toBe(2)
  })

  it("archives and restores without losing content", () => {
    const { document, entry } = created({ title: "Old", content: "keep me" })

    const archived = Store.archiveEntry(document, entry.id)
    expect(archived.ok).toBe(true)
    if (!archived.ok) return
    expect(archived.value.entry.archived).toBe(true)
    expect(Store.filterEntries(archived.value.document).some((item) => item.id === entry.id)).toBe(false)

    const restored = Store.archiveEntry(archived.value.document, entry.id, undefined, false)
    expect(restored.ok).toBe(true)
    if (!restored.ok) return
    expect(Store.filterEntries(restored.value.document).some((item) => item.id === entry.id)).toBe(true)
    expect(restored.value.entry.content).toBe("keep me")
  })

  it("deletes a note so it cannot reappear", () => {
    const { document, entry } = created({ title: "Delete me", content: "x" })
    const removed = Store.removeEntry(document, entry.id)

    expect(removed.ok).toBe(true)
    if (!removed.ok) return
    expect(removed.value.document.entries).toHaveLength(0)
    expect(Store.filterEntries(removed.value.document).some((item) => item.id === entry.id)).toBe(false)
  })

  it("keeps project notes out of other projects and out of unscoped reads", () => {
    const scoped = created({ title: "Cargo API", content: "internal", scope: "project", projectID: projectA })
    const document = scoped.document
    expect(Store.visible(document, projectA).map((item) => item.title)).toEqual(["Cargo API"])
    expect(Store.visible(document, projectB)).toEqual([])
    expect(Store.visible(document)).toEqual([])
  })

  it("refuses to edit or delete another project's note", () => {
    const { document, entry } = created({
      title: "Scoped",
      content: "internal",
      scope: "project",
      projectID: projectA,
    })

    const edited = Store.updateEntry(document, { id: entry.id, projectID: projectB, content: "changed" })
    expect(edited.ok).toBe(false)
    if (!edited.ok) expect(edited.field).toBe("projectID")

    const removed = Store.removeEntry(document, entry.id, projectB)
    expect(removed.ok).toBe(false)

    const sameProject = Store.updateEntry(document, { id: entry.id, projectID: projectA, content: "changed" })
    expect(sameProject.ok).toBe(true)
  })

  it("rejects note content that holds a raw secret", () => {
    const outcome = Store.createEntry(Store.empty, {
      title: "Key",
      content: "use sk-abcdefghijklmnopqrstuvwx in the header",
    })

    expect(outcome.ok).toBe(false)
    if (!outcome.ok) expect(outcome.field).toBe("content")
    expect(Store.holdsSecretMaterial("ghp_abcdefghijklmnopqrstuvwxyz0123456789")).toBe(true)
    expect(Store.holdsSecretMaterial("Scope: Project")).toBe(false)
  })

  it("stores only a credential reference for a secret note", () => {
    const credentialID = Credential.ID.create()
    const referenced = Store.createEntry(Store.empty, {
      title: "Deploy token",
      content: "The deploy token lives in the CI credential",
      contentType: "credential-reference",
      credentialID,
    })
    expect(referenced.ok).toBe(true)
    if (!referenced.ok) return
    expect(referenced.value.entry.sensitivity).toBe("sensitive")
    expect(referenced.value.entry.credentialID).toBe(credentialID)
    expect(referenced.value.entry.content).not.toContain(credentialID)

    const missing = Store.createEntry(Store.empty, {
      title: "Bad reference",
      content: "no credential named",
      contentType: "credential-reference",
    })
    expect(missing.ok).toBe(false)
  })

  it("redacts a credential reference when quoting a note into context", () => {
    const credentialID = Credential.ID.create()
    const { entry } = created({
      title: "Token",
      content: "Stored in the credential store",
      contentType: "credential-reference",
      credentialID,
    })
    const quoted = Store.quotable(entry)

    expect(quoted.redacted).toBe(true)
    expect(quoted.text).toContain(credentialID)
    expect(Store.quotable({ ...entry, credentialID: undefined }).redacted).toBe(false)
  })

  it("rejects non-http URL notes", () => {
    expect(
      Store.createEntry(Store.empty, { title: "Bad", content: "javascript:alert(1)", contentType: "url" }).ok,
    ).toBe(false)
    expect(
      Store.createEntry(Store.empty, { title: "Good", content: "https://example.com", contentType: "url" }).ok,
    ).toBe(true)
  })

  it("filters by text, tag, category, type and ignores expired notes", () => {
    const { document: withOne } = created({
      title: "Postgres tuning",
      content: "Check slow queries",
      category: "Technical",
      tags: ["PostgreSQL", "Performance"],
      contentType: "troubleshooting",
    })
    const { document } = created({ title: "Useful docs", content: "https://docs.example.com", contentType: "url" }, withOne)
    const { document: withExpired } = created(
      { title: "Old note", content: "temporary", expiresAt: 1 },
      document,
    )

    expect(Store.filterEntries(withExpired).map((item) => item.title)).toEqual(["Postgres tuning", "Useful docs"])
    expect(Store.filterEntries(withExpired, { text: "slow" }).map((item) => item.title)).toEqual(["Postgres tuning"])
    expect(Store.filterEntries(withExpired, { tags: ["postgresql"] }).map((item) => item.title)).toEqual([
      "Postgres tuning",
    ])
    expect(Store.filterEntries(withExpired, { category: "Technical" })).toHaveLength(1)
    expect(Store.filterEntries(withExpired, { contentType: "url" })).toHaveLength(1)
    expect(Store.filterEntries(withExpired, { includeExpired: true })).toHaveLength(3)
  })

  it("exports without credentials or project ownership", () => {
    const credentialID = Credential.ID.create()
    const { entry } = created({
      title: "Secret note",
      content: "See the credential store",
      contentType: "credential-reference",
      credentialID,
      scope: "project",
      projectID: projectA,
    })

    const serialized = JSON.stringify(Store.exportEntries([entry]))
    expect(serialized).not.toContain(credentialID)
    expect(serialized).not.toContain(projectA)
    expect(serialized).not.toContain("\"id\"")
  })

  it("imports a portable file as fresh global notes and rejects secrets", () => {
    const { document, entry } = created({ title: "Imported", content: "content", tags: ["a"] })
    const file = Store.exportEntries([entry])

    const outcome = Store.importFile(Store.empty, file)
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.value.imported[0].id).not.toBe(entry.id)
    expect(outcome.value.imported[0].scope).toBe("global")
    expect(outcome.value.imported[0].source).toBe("import")
    expect(outcome.value.document.entries).toHaveLength(1)

    const scoped = Store.importFile(Store.empty, file, { projectID: projectA })
    expect(scoped.ok).toBe(true)
    if (!scoped.ok) return
    expect(scoped.value.imported[0].projectID).toBe(projectA)

    const secret = { ...file, entries: [{ ...file.entries[0], content: "sk-abcdefghijklmnopqrstuvwx" }] }
    expect(Store.importFile(Store.empty, secret).ok).toBe(false)
    expect(Store.importFile(Store.empty, { kind: "wrong", version: 1, entries: [] }).ok).toBe(false)
    expect(Store.importFile(document, file, {}).ok).toBe(true)
  })

  it("round-trips through JSON and recovers from a corrupt document", () => {
    const { document } = created({ title: "Persisted", content: "value" })
    const reopened = Store.fromJson(JSON.stringify(document))

    expect(reopened.entries[0].title).toBe("Persisted")
    expect(reopened.entries[0].id).toBe(document.entries[0].id)
    expect(Store.fromJson("{ broken").entries).toEqual([])
    expect(Store.fromJson("").entries).toEqual([])
  })
})
