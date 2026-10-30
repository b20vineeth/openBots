import { describe, expect, test } from "bun:test"
import { classifyApiProvider, groupConnectivity, REMOTE_PROVIDERS } from "./sections"
import en from "@/runtime/i18n/en"

describe("provider connectivity grouping", () => {
  test("classifies catalog ids by how the provider is reached", () => {
    expect(classifyApiProvider("anthropic")).toBe("api")
    expect(classifyApiProvider("openai")).toBe("api")
    expect(classifyApiProvider("openrouter")).toBe("api")
    expect(classifyApiProvider("ollama")).toBe("local")
    expect(classifyApiProvider("lmstudio")).toBe("local")
  })

  test("retires OpenCode-hosted sign-in from the connectivity surface", () => {
    expect(classifyApiProvider("opencode")).toBe("legacy")
    expect(classifyApiProvider("opencode-go")).toBe("legacy")
    expect(classifyApiProvider("console-gpt")).toBe("legacy")

    const groups = groupConnectivity({
      api: [
        { id: "opencode-go", name: "OpenCode Go" },
        { id: "anthropic", name: "Anthropic" },
        { id: "console-zen", name: "Zen" },
        { id: "lmstudio", name: "LM Studio" },
      ],
    })

    expect(groups.api.map((provider) => provider.id)).toEqual(["anthropic"])

    expect(groups.local.map((provider) => provider.id)).toEqual(["lmstudio"])
  })

  test("keeps catalog order inside each group", () => {
    const groups = groupConnectivity({
      api: [
        { id: "anthropic", name: "Anthropic" },
        { id: "openai", name: "OpenAI" },
        { id: "google", name: "Google" },
        { id: "openrouter", name: "OpenRouter" },
      ],
    })

    expect(groups.api.map((provider) => provider.id)).toEqual(["anthropic", "openai", "google", "openrouter"])

    expect(groups.local).toEqual([])
  })

  test("remote transports are declared, never silently omitted", () => {
    const groups = groupConnectivity({ api: [] })
    expect(groups.remote).toEqual(REMOTE_PROVIDERS)
    expect([...REMOTE_PROVIDERS]).toEqual(["ssh", "gateway", "tunnel", "custom"])
  })
})

describe("connectivity copy", () => {
  const text: Record<string, string> = en

  test("/connect advertises provider connectivity, not a hosted sign-in", () => {
    expect(text["command.provider.connect.description"]).toBe("Connect and manage AI providers")
    expect(text["command.provider.connect.description"]).not.toMatch(/opencode/i)
  })

  test("the dialog is titled AI Provider Connectivity", () => {
    expect(text["connectivity.title"]).toBe("AI Provider Connectivity")
    expect(text["connectivity.subtitle"]).toBe("Connect API, CLI, local, and remote AI providers.")
  })

  test("every connectivity string is free of legacy OpenCode wording", () => {
    const connectivity = Object.entries(text).filter(([key]) => key.startsWith("connectivity."))

    expect(connectivity.length).toBeGreaterThan(10)

    for (const [key, value] of connectivity)
      expect({ key, legacy: /opencode|console\.opencode/i.test(value) }).toEqual({
        key,
        legacy: false,
      })
  })

  test("a missing CLI is reported with the required instruction", () => {
    expect(text["connectivity.cli.missing"]).toBe(
      "CLI not found. Select an executable or configure a custom CLI provider.",
    )
  })

  test("every remote transport has its own label", () => {
    for (const id of REMOTE_PROVIDERS) expect(text[`connectivity.remote.${id}`]).toBeString()
  })
})
