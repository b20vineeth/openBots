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

  test("an unparseable version keeps the shared name", () => {
    expect(registrationName("1.4.2")).toBe("service.json")
    expect(registrationName(undefined)).toBe("service.json")
  })
})
