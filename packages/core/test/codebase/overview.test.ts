import path from "node:path"
import { describe, expect, test } from "bun:test"
import { RepositoryOverview } from "@openbots/core/codebase/overview"

const root = path.join(import.meta.dirname, "..", "fixtures", "codebase-java")
const overview = () => RepositoryOverview.analyze({ root })

describe("RepositoryOverview", () => {
  test("discovers Maven and Gradle modules and skips build output", () => {
    const result = overview()

    expect(result.modules).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: ".", kind: "maven", name: "acme-parent" }),
        expect.objectContaining({ path: "orders-service", kind: "maven", name: "orders-service" }),
        expect.objectContaining({ path: "billing-service", kind: "gradle" }),
      ]),
    )
    expect(result.modules).toHaveLength(3)
    expect(result.modules.map((module) => module.path)).not.toEqual(
      expect.arrayContaining([expect.stringContaining("node_modules"), expect.stringContaining("target")]),
    )
    expect(result.truncated).toBe(false)
  })

  test("reports configuration keys, duplicate keys and references without values", () => {
    const result = overview()
    const yaml = result.configs.find((file) => file.path.endsWith("application.yml"))
    const properties = result.configs.find((file) => file.path.endsWith("application-prod.properties"))

    expect(yaml).toMatchObject({
      path: "orders-service/src/main/resources/application.yml",
      format: "yaml",
      references: ["DB_PASSWORD"],
    })
    // The fixture declares the `spring.datasource` block twice, so the parent path is duplicated
    // too; the last declaration wins at runtime.
    expect(yaml?.duplicates).toEqual(expect.arrayContaining(["spring.datasource.url", "spring.datasource"]))
    expect(yaml?.keys).toEqual(
      expect.arrayContaining([
        "spring.datasource.url",
        "spring.datasource.password",
        "spring.datasource.username",
        "feature.orders.enabled",
        "payment.endpoint",
      ]),
    )

    // The same password key is declared twice in the profile file; the last value wins at runtime.
    expect(properties).toMatchObject({
      path: "orders-service/src/main/resources/application-prod.properties",
      format: "properties",
      duplicates: ["spring.datasource.password"],
    })
    expect(properties?.keys).toContain("management.endpoints.web.exposure.include")

    // A configuration inventory must never carry values, connection strings or secrets.
    const serialized = JSON.stringify(result)
    expect(serialized).not.toContain("supersecret-value")
    expect(serialized).not.toContain("jdbc:postgresql")
    expect(serialized).not.toContain("payments.internal")
  })

  test("bounds the walk and reports truncation instead of silently stopping", () => {
    const result = RepositoryOverview.analyze({ root, maxFiles: 2 })

    expect(result.truncated).toBe(true)
  })
})
