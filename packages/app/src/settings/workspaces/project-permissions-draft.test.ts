import { describe, expect, test } from "bun:test"
import { blankPermissions, permissionsWarning, samePermissions, type PermissionDraft } from "./project-permissions-draft"

const draft = (input: Partial<PermissionDraft>): PermissionDraft => ({ ...blankPermissions(), ...input })

describe("project permission draft", () => {
  test("a project without a stored policy asks before critical actions", () => {
    expect(blankPermissions()).toEqual({ mode: "ask", categories: {} })
  })

  test("an unset category and an explicit ask are the same answer", () => {
    expect(samePermissions(blankPermissions(), draft({ categories: { file_delete: "ask" } }))).toBe(true)
    expect(samePermissions(blankPermissions(), draft({ categories: { file_delete: "allow" } }))).toBe(false)
    expect(samePermissions(blankPermissions(), draft({ mode: "custom" }))).toBe(false)
  })

  test("changing one category leaves the others alone", () => {
    const saved = draft({ mode: "custom", categories: { file_delete: "allow", destructive_git: "deny" } })
    const changed = draft({ mode: "custom", categories: { ...saved.categories, file_delete: "ask" } })

    expect(samePermissions(saved, changed)).toBe(false)
    expect(changed.categories.destructive_git).toBe("deny")
  })
})

describe("permissionsWarning", () => {
  test("turning the whole project to allow needs confirmation", () => {
    expect(permissionsWarning(blankPermissions(), draft({ mode: "allow" }))).toEqual({ kind: "mode" })
  })

  test("saving allow again does not ask a second time", () => {
    const saved = draft({ mode: "allow" })
    expect(permissionsWarning(saved, { ...saved })).toBeUndefined()
  })

  test("asking or denying never needs confirmation", () => {
    expect(permissionsWarning(blankPermissions(), draft({ mode: "ask" }))).toBeUndefined()
    expect(permissionsWarning(draft({ mode: "custom" }), draft({ mode: "custom", categories: { file_delete: "deny" } }))).toBeUndefined()
    expect(permissionsWarning(draft({ mode: "allow" }), draft({ mode: "custom" }))).toBeUndefined()
  })

  test("allowing a category in custom mode names exactly what will skip its prompt", () => {
    const saved = draft({ mode: "custom", categories: { file_delete: "allow" } })
    const changed = draft({
      mode: "custom",
      categories: { file_delete: "allow", folder_delete: "allow", destructive_git: "deny" },
    })

    expect(permissionsWarning(saved, changed)).toEqual({ kind: "categories", categories: ["folder_delete"] })
  })

  test("a category stored while the project asked is not silently allowed by switching to custom", () => {
    const saved = draft({ mode: "ask", categories: { file_delete: "allow" } })
    const changed = draft({ mode: "custom", categories: { file_delete: "allow" } })

    expect(permissionsWarning(saved, changed)).toEqual({ kind: "categories", categories: ["file_delete"] })
  })

  test("every category is covered, so none can be allowed without a warning", () => {
    const changed = draft({ mode: "custom", categories: { browser_action: "allow", mcp_operation: "allow" } })
    expect(permissionsWarning(draft({ mode: "custom" }), changed)).toEqual({
      kind: "categories",
      categories: ["mcp_operation", "browser_action"],
    })
  })

  test("the project-scoped warning never depends on another project's answers", () => {
    const projectA = draft({ mode: "custom", categories: { file_delete: "allow" } })
    const projectB = draft({ mode: "custom", categories: { file_delete: "ask" } })

    // Project B allows nothing yet, even though A already allows deletions.
    expect(permissionsWarning(projectB, { ...projectB, categories: { file_delete: "allow" } })).toEqual({
      kind: "categories",
      categories: ["file_delete"],
    })
    expect(permissionsWarning(projectA, { ...projectA })).toBeUndefined()
  })
})
