import { describe, expect, test } from "bun:test"
import { registrationName } from "./registration-file"

describe("registrationName", () => {
  test("release channels share service.json", () => {
    for (const channel of ["latest", "dev", "beta", "next"])
      expect(registrationName(`0.0.0-${channel}-202601011200`)).toBe("service.json")
  })

  test("a source run registers the local file", () => {
    expect(registrationName("local")).toBe("service-local.json")
    expect(registrationName("0.0.0-local-202601011200")).toBe("service-local.json")
  })

  test("a non-release channel registers its own file", () => {
    expect(registrationName("0.0.0-main-202611151406")).toBe("service-main.json")
    expect(registrationName("0.0.0-canary-202611151406")).toBe("service-canary.json")
  })

  test("a branch channel keeps its case and every separator", () => {
    // A build from `fix/OB-packaged-startup` embeds channel `fix-OB-packaged-startup`, and the CLI
    // registers exactly that name. A lower-case-only pattern dropped the `OB-…` part and named
    // `service-fix.json`, which no CLI writes.
    expect(registrationName("0.0.0-fix-OB-packaged-startup-202611221839")).toBe(
      "service-fix-OB-packaged-startup.json",
    )
    expect(registrationName("0.0.0-fix-OB-slash-with.spaces-202611221839")).toBe(
      "service-fix-OB-slash-with.spaces.json",
    )
  })

  test("a channel that ends in digits keeps them", () => {
    expect(registrationName("0.0.0-fix-OB-1234-202611221839")).toBe("service-fix-OB-1234.json")
  })

  test("an unparseable version keeps the shared name", () => {
    expect(registrationName("1.4.2")).toBe("service.json")
    expect(registrationName("0.0.0-nostamp")).toBe("service.json")
    expect(registrationName(undefined)).toBe("service.json")
  })
})
