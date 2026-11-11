import { describe, expect, test } from "bun:test"
import { Model } from "@openbots/schema/model"
import { Money } from "@openbots/schema/money"
import { Provider } from "@openbots/schema/provider"
import { NoEligibleModelError, select, type Policy } from "./model-routing"

const provider = (id: string) => Provider.ID.make(id)

function model(
  providerID: string,
  id: string,
  overrides: Omit<Partial<Model.Info>, "capabilities" | "limit" | "cost"> & {
    input?: number
    capabilities?: Partial<Model.Capabilities>
    context?: number
  } = {},
): Model.Info {
  const base = Model.Info.default(provider(providerID), Model.ID.make(id))
  const { input, capabilities, context, ...rest } = overrides
  const price = input === undefined ? undefined : Money.USDPerMillionTokens.make(input)

  return {
    ...base,
    ...rest,
    capabilities: { ...base.capabilities, ...capabilities },
    limit: { ...base.limit, context: context ?? base.limit.context },
    cost: price === undefined ? base.cost : [{ input: price, output: price, cache: { read: price, write: price } }],
  }
}

const automatic: Policy = { mode: "automatic" }

describe("model routing", () => {
  test("automatic routing prefers the cheapest eligible model", () => {
    const cheap = model("local", "small", { input: 1 })
    const pricey = model("cloud", "large", { input: 15 })

    const decision = select(automatic, [pricey, cheap])

    expect(decision).toMatchObject({ selection: { providerID: "local", id: "small" }, reason: "ranked" })
  })

  test("filters models that cannot use tools", () => {
    const noTools = model("a", "chat", { capabilities: { tools: false }, input: 1 })
    const tools = model("b", "agent", { capabilities: { tools: true }, input: 5 })

    const decision = select({ ...automatic, requireTools: true }, [noTools, tools])

    expect(decision).toMatchObject({ selection: { providerID: "b", id: "agent" } })
    expect(decision).toMatchObject({ rejected: [{ model: { providerID: "a", id: "chat" }, code: "missing_tools" }] })
  })

  test("filters models missing a required input modality", () => {
    const textOnly = model("a", "text", { input: 1, capabilities: { input: ["text"] } })
    const vision = model("b", "vision", { input: 2, capabilities: { input: ["text", "image"] } })

    const decision = select({ ...automatic, requireInput: ["image"] }, [textOnly, vision])

    expect(decision).toMatchObject({ selection: { providerID: "b", id: "vision" } })
    expect(decision).toMatchObject({ rejected: [{ model: { providerID: "a", id: "text" }, code: "missing_input" }] })
  })

  test("enforces provider allowlists, denylists and privacy boundaries", () => {
    const local = model("local", "small", { input: 1 })
    const cloud = model("cloud", "large", { input: 2 })

    const allowlisted = select({ ...automatic, allowProviders: [provider("local")] }, [cloud, local])
    expect(allowlisted).toMatchObject({ selection: { providerID: "local" } })
    expect(allowlisted).toMatchObject({
      rejected: [{ model: { providerID: "cloud" }, code: "provider_not_allowed" }],
    })

    const denied = select({ ...automatic, denyProviders: [provider("cloud")] }, [cloud, local])
    expect(denied).toMatchObject({ selection: { providerID: "local" } })
    expect(denied).toMatchObject({ rejected: [{ model: { providerID: "cloud" }, code: "provider_denied" }] })
  })

  test("respects a context requirement and a cost ceiling", () => {
    const small = model("a", "small", { input: 1, context: 8_000 })
    const expensive = model("b", "large", { input: 40, context: 200_000 })
    const value = model("c", "mid", { input: 3, context: 128_000 })

    const decision = select({ ...automatic, minContext: 100_000, maxInputCostPerMillionTokens: 5 }, [
      small,
      expensive,
      value,
    ])

    expect(decision).toMatchObject({ selection: { providerID: "c", id: "mid" } })
    expect(decision).toMatchObject({
      rejected: [
        { model: { providerID: "a", id: "small" }, code: "context_too_small" },
        { model: { providerID: "b", id: "large" }, code: "over_budget" },
      ],
    })
  })

  test("skips models whose circuit breaker is open", () => {
    const failing = model("a", "flaky", { input: 1 })
    const healthy = model("b", "steady", { input: 2 })

    const decision = select(automatic, [failing, healthy], { "a/flaky": { circuitOpen: true } })

    expect(decision).toMatchObject({ selection: { providerID: "b" } })
    expect(decision).toMatchObject({ rejected: [{ model: { providerID: "a" }, code: "circuit_open" }] })
  })

  test("ranks equal prices by latency, then reliability", () => {
    const slow = model("a", "slow", { input: 1 })
    const fast = model("b", "fast", { input: 1 })

    const decision = select(automatic, [slow, fast], { "a/slow": { latencyMs: 900 }, "b/fast": { latencyMs: 120 } })

    expect(decision).toMatchObject({ selection: { providerID: "b", id: "fast" } })
  })

  test("is deterministic when every signal is equal", () => {
    const first = model("a", "one", { input: 1 })
    const second = model("b", "two", { input: 1 })

    expect(select(automatic, [second, first])).toMatchObject({ selection: { providerID: "a", id: "one" } })
    expect(select(automatic, [first, second])).toMatchObject({ selection: { providerID: "a", id: "one" } })
  })

  test("fixed routing never silently switches provider", () => {
    const local = model("local", "small", { input: 1 })
    const cloud = model("cloud", "large", { input: 2 })
    const policy: Policy = { mode: "fixed", preferred: { providerID: provider("cloud"), id: Model.ID.make("large") } }

    expect(select(policy, [local, cloud])).toMatchObject({
      selection: { providerID: "cloud", id: "large" },
      reason: "fixed",
    })

    const denied = select({ ...policy, denyProviders: [provider("cloud")] }, [local, cloud])
    expect(denied).toBeInstanceOf(NoEligibleModelError)
    expect(denied).toMatchObject({ reason: "fixed model rejected: provider_denied" })
  })

  test("preferred routing falls back only to eligible models", () => {
    const preferred = model("cloud", "large", { input: 20 })
    const cheap = model("local", "small", { input: 1 })
    const policy: Policy = {
      mode: "preferred",
      preferred: { providerID: provider("cloud"), id: Model.ID.make("large") },
    }

    expect(select(policy, [cheap, preferred])).toMatchObject({
      selection: { providerID: "cloud" },
      reason: "preferred",
    })

    const withoutPreferred = select({ ...policy, denyProviders: [provider("cloud")] }, [preferred, cheap])
    expect(withoutPreferred).toMatchObject({ selection: { providerID: "local" }, reason: "preferred_fallback" })
  })

  test("reports every rejection when nothing is eligible", () => {
    const decision = select({ ...automatic, requireTools: true }, [
      model("a", "chat", { capabilities: { tools: false } }),
    ])

    expect(decision).toBeInstanceOf(NoEligibleModelError)
    expect(decision).toMatchObject({
      mode: "automatic",
      reason: "no candidate passed eligibility",
      rejected: [{ model: { providerID: "a", id: "chat" }, code: "missing_tools" }],
    })
  })

  test("preferred mode without a preference fails clearly", () => {
    expect(select({ mode: "preferred" }, [model("a", "one")])).toMatchObject({ reason: "no preferred model" })
  })
})
