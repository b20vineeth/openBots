import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, describe, expect, test } from "bun:test"
import { RepositoryOverview } from "@openbots/core/codebase/overview"

const root = path.join(import.meta.dirname, "..", "fixtures", "codebase-java")
const overview = () => RepositoryOverview.analyze({ root })
const temporary: string[] = []

const fixture = async (files: Readonly<Record<string, string>>) => {
  const directory = await mkdtemp(path.join(tmpdir(), "openbots-overview-"))
  temporary.push(directory)
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(directory, relative)
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, content)
  }
  return directory
}

afterAll(async () => {
  await Promise.all(temporary.map((directory) => rm(directory, { recursive: true, force: true })))
})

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

  test("keeps nested module ownership and never follows a junction out of the repository", async () => {
    const outside = await fixture({ "pom.xml": "<project><artifactId>outside</artifactId></project>\n" })
    const repository = await fixture({
      "pom.xml": "<project><artifactId>nested-parent</artifactId></project>\n",
      "modules/orders/pom.xml": "<project><artifactId>orders</artifactId></project>\n",
      "modules/billing/build.gradle.kts": "plugins { java }\n",
      "modules/billing/target/classes/pom.xml": "<project><artifactId>generated</artifactId></project>\n",
      "modules/billing/src/generated-sources/pom.xml": "<project><artifactId>generated-source</artifactId></project>\n",
    })
    await symlink(outside, path.join(repository, "linked"), "junction")

    const result = RepositoryOverview.analyze({ root: repository })

    expect(result.modules).toHaveLength(3)
    expect(result.modules).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: ".", kind: "maven", name: "nested-parent" }),
        expect.objectContaining({ path: "modules/billing", kind: "gradle" }),
        expect.objectContaining({ path: "modules/orders", kind: "maven", name: "orders" }),
      ]),
    )
    expect(result.modules.some((module) => module.name === "outside")).toBe(false)
    expect(result.modules.some((module) => module.name === "generated" || module.name === "generated-source")).toBe(
      false,
    )
    expect(result.skipped.symlinks).toBeGreaterThanOrEqual(1)
  })

  test("keeps profile files separate and caps an oversized key list without losing the file", async () => {
    const repository = await fixture({
      "application.properties": Array.from({ length: 500 }, (_, index) => `feature.key${index}=value`).join("\n"),
      "application-prod.properties": "spring.datasource.url=jdbc:postgresql://prod\nspring.datasource.url=jdbc:postgresql://override\n",
      "application-malformed.yml": ["spring:", "  datasource:", "   url: [unclosed", "broken line without separator"].join(
        "\n",
      ),
    })

    const result = RepositoryOverview.analyze({ root: repository })
    const base = result.configs.find((file) => file.path === "application.properties")
    const profile = result.configs.find((file) => file.path === "application-prod.properties")

    expect(base?.keys).toHaveLength(400)
    expect(profile).toMatchObject({ duplicates: ["spring.datasource.url"] })
    // A malformed file is still inventoried; the parser skips what it cannot read unambiguously.
    expect(result.configs.some((file) => file.path === "application-malformed.yml")).toBe(true)
    expect(JSON.stringify(result)).not.toContain("jdbc:postgresql")
    expect(JSON.stringify(result)).not.toContain("value")
  })
})
