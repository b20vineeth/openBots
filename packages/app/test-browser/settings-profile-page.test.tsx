import { expect, mock, test } from "bun:test"
import { Result, Schema } from "effect"
import { createRoot, createSignal } from "solid-js"
import { createStore } from "solid-js/store"
import { render } from "solid-js/web"
import en from "@/runtime/i18n/en"
import { preferredNameMaxLength, preferredNameSchema } from "@/settings/model"
import { pageIcons, pageLabels } from "@/settings/pages"
import { createProfileDraft } from "@/settings/profile/controller"
import { parseSettingsView } from "@/settings/route"

// The test JSX runtime evaluates provider children eagerly and does not re-evaluate reactive props, so contexts
// cannot be mounted and DOM assertions cover the first render. Behaviour runs against the real controller below.
const model = await import("@/settings/model")

type SettingsContext = ReturnType<typeof model.useSettings>

let context: SettingsContext | undefined

mock.module("@/settings/model", () => ({ ...model, useSettings: () => context }))
mock.module("@/runtime/i18n/language", () => ({
  useLanguage: () => ({
    locale: "en",
    t: (key: string, params?: Record<string, string | number | boolean>) =>
      Object.entries(params ?? {}).reduce(
        (text, [name, value]) => text.replaceAll(`{{${name}}}`, String(value)),
        (en as Record<string, string>)[key] ?? key,
      ),
  }),
}))

const { SettingsProfile } = await import("@/settings/profile/profile")

function setup(
  initial = "",
  overrides: {
    setName?(value: string): Result.Result<string, string>
    persist?(): void | Promise<void>
  } = {},
) {
  return createRoot((dispose) => {
    const [saved, setSaved] = createSignal(initial)
    const calls = { names: [] as string[], writes: 0 }
    const form = createProfileDraft({
      name: saved,
      setName(value) {
        calls.names.push(value)
        const result = overrides.setName
          ? overrides.setName(value)
          : Schema.decodeUnknownResult(preferredNameSchema)(value)

        if (Result.isSuccess(result)) setSaved(result.success)

        return result
      },
      persist() {
        calls.writes += 1

        return overrides.persist?.()
      },
    })

    return { form, saved, setSaved, calls, dispose }
  })
}

test("an existing profile with no name shows an empty draft and cannot save yet", () => {
  const value = setup()

  expect(value.form.value()).toBe("")
  expect(value.form.error()).toBeUndefined()
  expect(value.form.dirty()).toBe(false)
  expect(value.form.canSave()).toBe(false)
  value.dispose()
})

test("shows the saved name and enables saving only after a valid change", () => {
  const value = setup("Grace")

  expect(value.form.value()).toBe("Grace")
  expect(value.form.canSave()).toBe(false)

  value.form.edit("Grace Hopper")
  expect(value.form.canSave()).toBe(true)
  expect(value.form.error()).toBeUndefined()
  value.dispose()
})

test("rejects empty and whitespace-only names while editing", () => {
  const value = setup("Grace")

  value.form.edit("")
  expect(value.form.error()).toBe("Enter a preferred name.")
  expect(value.form.canSave()).toBe(false)

  value.form.edit("   ")
  expect(value.form.error()).toBe("Enter a preferred name.")
  expect(value.form.canSave()).toBe(false)
  value.dispose()
})

test("accepts a Unicode name, trims its edges, and stores the trimmed value", async () => {
  const value = setup()

  value.form.edit("  Zoë 李 🚀  ")
  expect(value.form.canSave()).toBe(true)
  await value.form.save()

  expect(value.calls.names).toEqual(["Zoë 李 🚀"])
  expect(value.form.value()).toBe("Zoë 李 🚀")
  expect(value.saved()).toBe("Zoë 李 🚀")
  expect(value.form.status()).toBe("saved")
  value.dispose()
})

test("accepts exactly the maximum length but never truncates a longer name", () => {
  const value = setup()
  const maximum = "a".repeat(preferredNameMaxLength)

  value.form.edit(maximum)
  expect(value.form.canSave()).toBe(true)
  expect(value.form.count()).toBe(preferredNameMaxLength)

  const longer = `${maximum}a`
  value.form.edit(longer)
  expect(value.form.value()).toBe(longer)
  expect(value.form.error()).toBe(`Use ${preferredNameMaxLength} characters or fewer.`)
  expect(value.form.canSave()).toBe(false)
  value.dispose()
})

test("rejects control characters", () => {
  const value = setup()

  value.form.edit("Ada\nLovelace")
  expect(value.form.error()).toBe("Remove control characters from the preferred name.")
  expect(value.form.canSave()).toBe(false)
  value.dispose()
})

test("cancel restores the last saved value and clears feedback", () => {
  const value = setup("Grace")

  value.form.edit("  Ada  ")
  value.form.cancel()

  expect(value.form.value()).toBe("Grace")
  expect(value.form.error()).toBeUndefined()
  expect(value.form.canSave()).toBe(false)
  expect(value.form.status()).toBe("idle")
  expect(value.calls.names).toEqual([])
  value.dispose()
})

test("a rejected save keeps the draft and explains the failure", async () => {
  const value = setup("", { setName: () => Result.fail("Your name could not be saved.") })

  value.form.edit("Ada")
  expect(value.form.canSave()).toBe(true)
  await value.form.save()

  expect(value.form.value()).toBe("Ada")
  expect(value.form.failure()).toBe("Your name could not be saved.")
  expect(value.form.status()).toBe("idle")
  expect(value.saved()).toBe("")
  value.dispose()
})

test("a save in flight cannot be submitted twice", async () => {
  const pending = Promise.withResolvers<void>()
  const value = setup("", { persist: () => pending.promise })

  value.form.edit("Ada")
  const first = value.form.save()
  const second = value.form.save()

  expect(value.calls.names).toEqual(["Ada"])
  expect(value.form.status()).toBe("saving")

  pending.resolve()
  await Promise.all([first, second])
  expect(value.form.status()).toBe("saved")
  expect(value.calls.writes).toBe(1)
  value.dispose()
})

test("adopts a name saved elsewhere only while the draft is untouched", () => {
  const value = setup("Grace")

  value.setSaved("Ada")
  expect(value.form.value()).toBe("Ada")

  value.form.edit("Draft")
  value.setSaved("Hopper")
  expect(value.form.value()).toBe("Draft")
  value.dispose()
})

test("Profile is the first settings destination and routes to the profile tab", () => {
  expect(Object.keys(pageLabels)[0]).toBe("profile")
  expect(Object.keys(pageIcons)[0]).toBe("profile")
  expect(pageLabels.profile).toBe("settings.tab.profile")
  expect(pageIcons.profile).toBe("user")
  expect(parseSettingsView("?tab=profile", false)).toMatchObject({ type: "root", tab: "profile" })
})

function mount() {
  const root = document.createElement("div")
  document.body.append(root)
  const seed = JSON.parse(localStorage.getItem("settings.v3") ?? "{}")

  const dispose = render(() => {
    // createStore mutates its initial value, so each mount starts from its own copy of the defaults.
    const [store, setStore] = createStore(structuredClone(model.defaultSettings))
    setStore(seed)
    context = {
      profile: model.createProfileSettings(store, setStore),
      flush: () => localStorage.setItem("settings.v3", JSON.stringify(store)),
    } as unknown as SettingsContext

    return <SettingsProfile />
  }, root)

  return {
    root,
    input: () => root.querySelector<HTMLInputElement>('[data-action="settings-profile-name"]')!,
    save: () => root.querySelector<HTMLButtonElement>('[data-action="settings-profile-save"]')!,
    alert: () => root.querySelector('[role="alert"]'),
    dispose: () => {
      dispose()
      root.remove()
    },
  }
}

test("renders the profile header, labelled input, and saved name", () => {
  localStorage.setItem("settings.v3", JSON.stringify({ profile: { name: "Grace" } }))
  const page = mount()

  try {
    expect(page.root.textContent).toContain("Profile")
    expect(page.root.textContent).toContain("Manage how OpenBots addresses you.")

    const label = page.root.querySelector("label")!
    expect(label.textContent).toBe("Preferred Name")
    expect(label.getAttribute("for")).toBe(page.input().id)
    expect(page.input().value).toBe("Grace")
    expect(page.input().getAttribute("aria-describedby")).toContain("settings-profile-name-description")

    // The error and saved messages own their announcements; a second live region would repeat them.
    expect(page.root.querySelector('[aria-live]')).toBeNull()

    const cancel = page.root.querySelector<HTMLButtonElement>('[data-action="settings-profile-cancel"]')!
    expect(cancel.textContent).toBe("Cancel")
    expect(page.save().textContent).toBe("Save Changes")
    expect(page.save().disabled).toBe(true)
  } finally {
    page.dispose()
  }
})

test("an empty saved name renders without an error", () => {
  localStorage.setItem("settings.v3", JSON.stringify({}))
  const page = mount()

  try {
    expect(page.input().value).toBe("")
    expect(page.input().getAttribute("aria-invalid")).toBeNull()
    expect(page.alert()).toBeNull()
    expect(page.root.textContent).toContain(`0/${preferredNameMaxLength}`)
  } finally {
    page.dispose()
  }
})
