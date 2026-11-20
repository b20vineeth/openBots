import { describe, expect, test } from "bun:test"
import {
  DEFAULT_PROJECT_AVATAR_VARIANT,
  getProjectAvatarVariant,
  PROJECT_AVATAR_VARIANTS,
} from "./project-avatar"

describe("project avatar variant", () => {
  test("a project without a stored colour is drawn in the OpenBots red", () => {
    expect(DEFAULT_PROJECT_AVATAR_VARIANT).toBe("red")
    expect(getProjectAvatarVariant()).toBe("red")
    expect(getProjectAvatarVariant("")).toBe("red")
  })

  test("an explicitly stored colour is preserved", () => {
    for (const variant of PROJECT_AVATAR_VARIANTS) expect(getProjectAvatarVariant(variant)).toBe(variant)
  })

  test("the retired mint and lime keys map onto their current colours", () => {
    expect(getProjectAvatarVariant("mint")).toBe("cyan")
    expect(getProjectAvatarVariant("lime")).toBe("green")
  })
})
