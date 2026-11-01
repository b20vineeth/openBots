import { Permission } from "@openbots/schema/permission"

/** The policy the settings page edits, kept apart from the stored value it was loaded from. */
export type PermissionDraft = {
  mode: Permission.ApprovalMode
  categories: Permission.ApprovalCategories
}

/** What the user is about to let run without being asked, when they are actually changing it. */
export type PermissionWarning =
  | { kind: "mode" }
  | { kind: "categories"; categories: ReadonlyArray<Permission.CriticalCategory> }

/** Every project starts by asking; an existing project without a stored policy decodes to this too. */
export const blankPermissions = (): PermissionDraft => ({ mode: "ask", categories: {} })

const answer = (settings: PermissionDraft, category: Permission.CriticalCategory) =>
  settings.categories[category] ?? "ask"

/** Unset and explicitly "ask" are the same answer, so saving one over the other changes nothing. */
export function samePermissions(left: PermissionDraft, right: PermissionDraft) {
  if (left.mode !== right.mode) return false
  return Permission.CriticalCategories.every((category) => answer(left, category) === answer(right, category))
}

/** A category only skips its prompt while the project is in custom mode and answers allow. */
const allows = (settings: PermissionDraft, category: Permission.CriticalCategory) =>
  settings.mode === "custom" && answer(settings, category) === "allow"

/**
 * The confirmation a save needs. Turning on Allow Critical Actions is one decision for the whole
 * project, and allowing a category in custom mode is the same decision for that scope; both must be
 * confirmed explicitly, and neither is shown again while the effective answers stay the same.
 */
export function permissionsWarning(saved: PermissionDraft, draft: PermissionDraft): PermissionWarning | undefined {
  if (draft.mode === "allow" && saved.mode !== "allow") return { kind: "mode" }
  if (draft.mode !== "custom") return undefined
  const categories = Permission.CriticalCategories.filter(
    (category) => allows(draft, category) && !allows(saved, category),
  )
  return categories.length > 0 ? { kind: "categories", categories } : undefined
}
