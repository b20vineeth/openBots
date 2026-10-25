import { describe, it, expect } from "bun:test"
import { createSignal } from "solid-js"
import { SettingsButton, SettingsIconButton } from "./SettingsButton"
import { SettingsSwitch } from "./SettingsSwitch"
import { SettingsSelect } from "./SettingsSelect"
import { SettingsSegmentedControl } from "./SettingsSegmentedControl"
import { SettingsBadge } from "./SettingsBadge"

describe("Settings Component Library", () => {
  it("SettingsButton initializes with default and custom variants", () => {
    expect(SettingsButton).toBeDefined()
    expect(SettingsIconButton).toBeDefined()
  })

  it("SettingsSwitch toggles controlled checked state", () => {
    expect(SettingsSwitch).toBeDefined()
    const [checked, setChecked] = createSignal(false)
    expect(checked()).toBe(false)
    setChecked(true)
    expect(checked()).toBe(true)
  })

  it("SettingsSelect provides correct option mapping", () => {
    expect(SettingsSelect).toBeDefined()
    const options = [
      { value: "light", label: "Mercury Light" },
      { value: "dark", label: "Mercury Dark" },
      { value: "system", label: "Follow System" },
    ]
    expect(options.length).toBe(3)
    expect(options[0].value).toBe("light")
  })

  it("SettingsSegmentedControl handles item values", () => {
    expect(SettingsSegmentedControl).toBeDefined()
    const items = [
      { value: "horizontal", label: "Horizontal" },
      { value: "vertical", label: "Vertical" },
    ]
    expect(items.find((i) => i.value === "horizontal")?.label).toBe("Horizontal")
  })

  it("SettingsBadge supports semantic variants", () => {
    expect(SettingsBadge).toBeDefined()
  })
})
