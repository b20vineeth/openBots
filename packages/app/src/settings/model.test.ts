import { describe, expect, test } from "bun:test"
import { Result, Schema } from "effect"
import { timelinePresets } from "@openbots/session-ui/timeline/detail"
import { Persistence } from "@/runtime/persistence/schema"
import {
  defaultSettings,
  monoDefault,
  monoFontFamily,
  preferredNameMaxLength,
  preferredNameSchema,
  sansDefault,
  sansFontFamily,
  settingsPersistence,
  settingsSchema,
  terminalFontFamily,
} from "./model"

const schema = Persistence.withInitial(settingsPersistence, defaultSettings)

const decode = Schema.decodeUnknownSync(schema)

const encode = Schema.encodeSync(schema)

describe("settings timeline detail migration", () => {
  test("migrates saved switches and round trips the current settings", () => {
    const settings = decode({
      general: { shellToolPartsExpanded: true, editToolPartsExpanded: false, showReasoningSummaries: true },
      appearance: { fontSize: 16 },
    })

    expect(settings.general.timelineDetail).toEqual({
      ...timelinePresets[2].value,
      shell: { placement: "separate", details: "expanded" },
      thinking: { placement: "separate", details: "expanded" },
    })
    expect(settings.appearance.fontSize).toBe(16)
    expect(decode(encode(settings))).toEqual(settings)
  })
})

describe("settings schema", () => {
  test("keeps the values extensions copy out once and discards retired preferences", () => {
    const settings = decode({
      general: {
        showStatus: true,
        showSearch: true,
        experimentalBrowser: false,
        showProjectIcon: true,
        releaseNotes: false,
        mobileDiffWrap: false,
      },
      appearance: { showProjectName: true },
      sessionSummary: { projectExpanded: false, serverExpanded: true },
    })

    expect(settings.general.showSearch).toBe(true)
    expect(settings.general).not.toHaveProperty("showStatus")
    expect(settings.general).not.toHaveProperty("experimentalBrowser")
    expect(settings.general).not.toHaveProperty("showProjectIcon")
    expect(settings.appearance).not.toHaveProperty("showProjectName")

    const copied = (value: typeof settings) => ({
      sessionSummary: value.sessionSummary,
      releaseNotes: value.general.releaseNotes,
      mobileDiffWrap: value.general.mobileDiffWrap,
    })

    expect(copied(decode(encode(settings)))).toEqual({
      sessionSummary: { projectExpanded: false, serverExpanded: true },
      releaseNotes: false,
      mobileDiffWrap: false,
    })
  })

  test("uses the supplied initial values independently of the current schema", () => {
    const initial = {
      ...defaultSettings,
      general: { ...defaultSettings.general, timelineDetail: timelinePresets[4].value, autoSave: false },
      appearance: { ...defaultSettings.appearance, fontSize: 20 },
    }

    const restore = Schema.decodeUnknownSync(Persistence.withInitial(settingsPersistence, initial))
    expect(restore({})).toEqual(initial)
    expect(restore({ general: { reasoningMode: "invalid", showReasoningSummaries: true } })).toEqual(initial)
    expect(restore({ general: { showReasoningSummaries: true } }).general.timelineDetail.thinking).toEqual({
      placement: "separate",
      details: "expanded",
    })
    expect(() => Schema.decodeUnknownSync(settingsSchema)({})).toThrow()
  })

  test("supplies the existing defaults for an empty document", () => {
    expect(decode({})).toEqual({
      general: {
        showFileTree: false,
        timelineDetail: timelinePresets[2].value,
        showCustomAgents: false,
        showTurnDiffs: false,
        mobileTitlebarPosition: "top",
        terminalPlacement: "side",
        followUpBehavior: "steer",
      },
      appearance: {
        fontSize: 14,
        chatFontSize: 13,
        menuFontSize: 13,
        zoom: 100,
        mono: "",
        sans: "",
        terminal: "",
        tabLayout: "horizontal",
      },
      keybinds: {},
      permissions: { autoApprove: false, autoApproveProjects: {} },
      workspaces: { defaultDestination: "last-used", lastUsed: {} },
      notifications: { agent: true, permissions: true, errors: false },
      sounds: {
        agentEnabled: true,
        agent: "staplebops-01",
        permissionsEnabled: true,
        permissions: "staplebops-02",
        errorsEnabled: true,
        errors: "nope-03",
      },
      profile: { name: "" },
      browser: { mode: "built-in" },
    })
  })

  test("keeps stored settings when the browser preference is absent and saves an explicit choice", () => {
    const migrated = decode({ general: { showFileTree: true } })

    expect(migrated.general.showFileTree).toBe(true)
    expect(migrated.browser.mode).toBe("built-in")

    const external = decode({ ...migrated, browser: { mode: "external" } })
    expect(external.browser.mode).toBe("external")
    expect(decode(encode(external))).toEqual(external)
  })

  test("defaults invalid preferences locally while retaining valid siblings", () => {
    const settings = decode({
      general: {
        showTerminal: true,
        autoSave: false,
        releaseNotes: undefined,
        reasoningMode: 3,
        followUpBehavior: "invalid",
      },
      appearance: { fontSize: "large", mono: "Custom Mono", tabLayout: "vertical", showProjectName: true },
      permissions: { autoApprove: true, autoApproveProjects: { on: true, off: false, bad: "yes" } },
      workspaces: { defaultDestination: "new", lastUsed: { good: "workspace", bad: true } },
      keybinds: { good: "ctrl+k", bad: 3 },
      notifications: { agent: false, permissions: "yes", errors: true },
      sounds: { agent: "custom", agentEnabled: false, permissions: 3 },
    })

    expect(settings.general).toMatchObject({
      showTerminal: true,
      autoSave: false,
      timelineDetail: timelinePresets[2].value,
      followUpBehavior: "steer",
    })
    expect(settings.appearance).toEqual({
      fontSize: 14,
      chatFontSize: 13,
      menuFontSize: 13,
      zoom: 100,
      mono: "Custom Mono",
      sans: "",
      terminal: "",
      tabLayout: "horizontal",
    })
    expect(settings.permissions).toEqual({ autoApprove: true, autoApproveProjects: { on: true, off: false } })
    expect(settings.workspaces).toEqual({ defaultDestination: "new", lastUsed: { good: "workspace" } })
    expect(settings.keybinds).toEqual({ good: "ctrl+k" })
    expect(settings.notifications).toEqual({ agent: false, permissions: true, errors: true })
    expect(settings.sounds).toMatchObject({ agent: "custom", agentEnabled: false, permissions: "staplebops-02" })
    expect(decode(encode(settings))).toEqual(settings)
  })

  test.each([undefined, null, false, 7, "invalid", []].map((invalid) => [invalid]))(
    "defaults malformed sections without losing other sections: %j",
    (invalid) => {
      const defaults = decode({})
      expect(
        decode({
          general: invalid,
          appearance: { fontSize: 18 },
          keybinds: invalid,
          permissions: invalid,
          workspaces: invalid,
          notifications: invalid,
          sounds: invalid,
          profile: invalid,
        }),
      ).toEqual({
        ...defaults,
        appearance: { ...defaults.appearance, fontSize: 18 },
      })
    },
  )

  test("does not silently repair invalid values during encoding", () => {
    expect(() =>
      Schema.encodeUnknownSync(settingsSchema)({ ...decode({}), appearance: { fontSize: "large" } }),
    ).toThrow()
  })
})

test("font defaults are Inter and IBM Plex Mono", () => {
  expect(sansDefault).toBe("Inter")
  expect(monoDefault).toBe("IBM Plex Mono")
})

test.each([
  { name: "sans", family: sansFontFamily, font: undefined, prefix: '"Inter", ' },
  { name: "sans", family: sansFontFamily, font: "", prefix: '"Inter", ' },
  { name: "sans", family: sansFontFamily, font: "   ", prefix: '"Inter", ' },
  { name: "sans", family: sansFontFamily, font: "Custom Sans", prefix: '"Custom Sans", "Inter", ' },
  { name: "mono", family: monoFontFamily, font: undefined, prefix: '"IBM Plex Mono", ' },
  { name: "mono", family: monoFontFamily, font: "", prefix: '"IBM Plex Mono", ' },
  { name: "mono", family: monoFontFamily, font: "   ", prefix: '"IBM Plex Mono", ' },
  { name: "mono", family: monoFontFamily, font: "Custom Mono", prefix: '"Custom Mono", "IBM Plex Mono", ' },
  { name: "terminal", family: terminalFontFamily, font: undefined, prefix: '"JetBrainsMono Nerd Font Mono", ' },
])("$name font family for $font starts with $prefix", ({ family, font, prefix }) => {
  expect(family(font)).toStartWith(prefix)
})

describe("user profile", () => {
  test("starts with an empty preferred name", () => {
    expect(decode({}).profile).toEqual({ name: "" })
    expect(decode({ profile: { name: "" } }).profile).toEqual({ name: "" })
  })

  test("reads settings written before the profile existed", () => {
    const settings = decode({
      general: { showFileTree: true, followUpBehavior: "queue" },
      appearance: { fontSize: 18, mono: "Custom Mono" },
      keybinds: { "session.new": "mod+n" },
      notifications: { errors: true },
    })

    expect(settings.profile).toEqual({ name: "" })
    expect(settings.general).toMatchObject({ showFileTree: true, followUpBehavior: "queue" })
    expect(settings.appearance).toMatchObject({ fontSize: 18, mono: "Custom Mono" })
    expect(settings.keybinds).toEqual({ "session.new": "mod+n" })
    expect(settings.notifications.errors).toBe(true)
    expect(decode(encode(settings))).toMatchObject({ profile: { name: "" }, appearance: { fontSize: 18 } })
  })

  test.each([["junk"], [42], [null], [{ name: 42 }], [{ name: ["Ada"] }], [{}]])(
    "recovers a malformed profile without resetting other settings: %j",
    (profile) => {
      const settings = decode({ profile, appearance: { fontSize: 20 }, general: { showFileTree: true } })

      expect(settings.profile).toEqual({ name: "" })
      expect(settings.appearance.fontSize).toBe(20)
      expect(settings.general.showFileTree).toBe(true)
      expect(decode(encode(settings))).toEqual(settings)
    },
  )
})

describe("preferred name validation", () => {
  const validate = (input: string) => {
    const result = Schema.decodeUnknownResult(preferredNameSchema)(input)

    return Result.isSuccess(result) ? result.success : result.failure.message
  }

  test("accepts a name and trims surrounding whitespace", () => {
    expect(validate("Ada Lovelace")).toBe("Ada Lovelace")
    expect(validate("  Ada Lovelace  ")).toBe("Ada Lovelace")
  })

  test("rejects empty and whitespace-only names", () => {
    expect(validate("")).toBe("Enter a preferred name.")
    expect(validate("   ")).toBe("Enter a preferred name.")
    expect(validate(" \t ")).toBe("Enter a preferred name.")
  })

  test("accepts exactly the maximum length without truncating it", () => {
    const name = "a".repeat(preferredNameMaxLength)

    expect(validate(name)).toBe(name)
    expect(validate(name)).toHaveLength(preferredNameMaxLength)
  })

  test("rejects a name over the maximum length instead of truncating it", () => {
    expect(validate("a".repeat(preferredNameMaxLength + 1))).toBe(
      `Use ${preferredNameMaxLength} characters or fewer.`,
    )
  })

  test("keeps Unicode names intact and counts characters, not UTF-16 units", () => {
    expect(validate("  Zoë 李 🚀  ")).toBe("Zoë 李 🚀")
    expect(validate("مرحبا بالعالم")).toBe("مرحبا بالعالم")
    expect(validate("🚀".repeat(preferredNameMaxLength))).toBe("🚀".repeat(preferredNameMaxLength))
  })

  test("rejects control characters", () => {
    const error = "Remove control characters from the preferred name."

    expect(validate("Ada\u0000Lovelace")).toBe(error)
    expect(validate("Ada\nLovelace")).toBe(error)
    expect(validate("Ada\u007f")).toBe(error)
  })
})
