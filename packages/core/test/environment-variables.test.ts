import { describe, expect } from "bun:test"
import { eq } from "drizzle-orm"
import { Effect, Layer } from "effect"
import { CredentialEnvelope } from "@openbots/core/credential/envelope"
import { CredentialKeyStore } from "@openbots/core/credential/keystore"
import { Database } from "@openbots/core/database/database"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { EnvironmentVariables } from "@openbots/core/environment-variables"
import {
  EnvironmentAccessAuditTable,
  EnvironmentAccessGrantTable,
  EnvironmentVariableTable,
} from "@openbots/core/environment/sql"
import { ProjectV2ID } from "@openbots/schema/project-v2-id"
import { Environment } from "@openbots/schema/environment"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { testEffect } from "./lib/effect"

const key = new Uint8Array(32).fill(5)
const projectA = ProjectV2ID.ascending("prj_alpha")
const projectB = ProjectV2ID.ascending("prj_bravo")

const graph = (keys: Layer.Layer<CredentialKeyStore.Service>) =>
  AppNodeBuilder.build(LayerNode.group([EnvironmentVariables.node, Database.node]), [
    CredentialKeyStore.node.replace(keys),
  ])

const it = testEffect(graph(CredentialKeyStore.memory(key)))
const itUnavailable = testEffect(graph(CredentialKeyStore.failing("synthetic_missing_key")))

const rawRow = (id: string) =>
  Effect.gen(function* () {
    const { db } = yield* Database.Service
    return yield* db
      .select()
      .from(EnvironmentVariableTable)
      .where(eq(EnvironmentVariableTable.id, id))
      .get()
      .pipe(Effect.orDie)
  })

const audits = () =>
  Effect.gen(function* () {
    const { db } = yield* Database.Service
    return yield* db.select().from(EnvironmentAccessAuditTable).all().pipe(Effect.orDie)
  })

describe("key and value validation", () => {
  it.effect("accepts a conventional key and rejects invalid ones", () =>
    Effect.sync(() => {
      expect(EnvironmentVariables.validateKey("JIRA_API_TOKEN")).toBeUndefined()
      expect(EnvironmentVariables.validateKey("_private")).toBeUndefined()
      for (const invalid of ["1LEADING", "WITH SPACE", "DASHED-KEY", "DOTTED.KEY", "TRAILING "]) {
        expect(EnvironmentVariables.validateKey(invalid)?.code).toBe("invalid_key")
      }
      expect(EnvironmentVariables.validateKey("A".repeat(129))?.code).toBe("invalid_key")
    }),
  )

  it.effect("validates JSON, boolean, number and emptiness by type", () =>
    Effect.sync(() => {
      expect(EnvironmentVariables.validateValue("json", '{"a":1}')).toBeUndefined()
      expect(EnvironmentVariables.validateValue("json", "{broken")?.code).toBe("invalid_value")
      expect(EnvironmentVariables.validateValue("boolean", "true")).toBeUndefined()
      expect(EnvironmentVariables.validateValue("boolean", "yes")?.code).toBe("invalid_value")
      expect(EnvironmentVariables.validateValue("number", "42.5")).toBeUndefined()
      expect(EnvironmentVariables.validateValue("number", "Infinity")?.code).toBe("invalid_value")
      expect(EnvironmentVariables.validateValue("text", "")?.code).toBe("invalid_value")
    }),
  )

  it.effect("refuses an invalid key or value before storing anything", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      const invalidKey = yield* environment
        .create({ key: "BAD KEY" as Environment.Key, type: "text", value: "x" })
        .pipe(Effect.exit)
      expect(invalidKey._tag).toBe("Failure")
      const invalidValue = yield* environment
        .create({ key: Environment.Key.make("BROKEN_JSON"), type: "json", value: "{" })
        .pipe(Effect.exit)
      expect(invalidValue._tag).toBe("Failure")
      expect((yield* environment.list()).total).toBe(0)
    }),
  )

  it.effect("classifies secret types and never downgrades them silently", () =>
    Effect.gen(function* () {
      expect(EnvironmentVariables.isSecretType("password")).toBe(true)
      expect(EnvironmentVariables.isSecretType("api_key")).toBe(true)
      expect(EnvironmentVariables.isSecretType("token")).toBe(true)
      expect(EnvironmentVariables.isSecretType("secret")).toBe(true)
      expect(EnvironmentVariables.isSecretType("text")).toBe(false)

      const environment = yield* EnvironmentVariables.Service
      const created = yield* environment.create({ key: Environment.Key.make("TOKEN"), type: "token", value: "secret-value" })
      const downgrade = yield* environment
        .update({ variableID: created.id, type: "text" })
        .pipe(Effect.exit)
      expect(downgrade._tag).toBe("Failure")
    }),
  )
})

describe("storage", () => {
  it.effect("stores ordinary values in plaintext metadata and returns them", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      const created = yield* environment.create({
        key: Environment.Key.make("JIRA_URL"),
        type: "text",
        value: "https://jira.example.com",
        description: "Jira server URL",
      })
      expect(created).toMatchObject({
        key: "JIRA_URL",
        type: "text",
        isSecret: false,
        scope: "global",
        profile: "default",
        value: "https://jira.example.com",
        hasValue: true,
        description: "Jira server URL",
      })
      const row = yield* rawRow(created.id)
      expect(row?.value_text).toBe("https://jira.example.com")
      expect(row?.value_secret).toBeNull()
    }),
  )

  it.effect("encrypts a secret at rest and never returns plaintext through metadata", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      const created = yield* environment.create({
        key: Environment.Key.make("JIRA_API_TOKEN"),
        type: "api_key",
        value: "synthetic-token-123456789",
      })
      expect(created.isSecret).toBe(true)
      expect(created.value).toBeNull()
      expect(created.hasValue).toBe(true)
      const row = yield* rawRow(created.id)
      expect(row?.value_text).toBeNull()
      expect(CredentialEnvelope.is(row?.value_secret)).toBe(true)
      expect(JSON.stringify(row)).not.toContain("synthetic-token-123456789")
      expect((yield* environment.reveal(created.id))).toBe("synthetic-token-123456789")
    }),
  )

  it.effect("uses a fresh nonce for a secret rewritten under the same identity", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      const created = yield* environment.create({
        key: Environment.Key.make("DATABASE_PASSWORD"),
        type: "password",
        value: "first-password",
      })
      const before = yield* rawRow(created.id)
      yield* environment.update({ variableID: created.id, value: "second-password" })
      const after = yield* rawRow(created.id)
      expect(CredentialEnvelope.is(after?.value_secret)).toBe(true)
      if (!CredentialEnvelope.is(before?.value_secret) || !CredentialEnvelope.is(after?.value_secret)) return
      expect(before.value_secret.nonce).not.toBe(after.value_secret.nonce)
      expect(yield* environment.reveal(created.id)).toBe("second-password")
    }),
  )
})

describe("scopes and uniqueness", () => {
  it.effect("rejects a duplicate key in the same scope and profile", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      yield* environment.create({ key: Environment.Key.make("DUPLICATE"), type: "text", value: "one" })
      const duplicate = yield* environment
        .create({ key: Environment.Key.make("DUPLICATE"), type: "text", value: "two" })
        .pipe(Effect.exit)
      expect(duplicate._tag).toBe("Failure")
    }),
  )

  it.effect("allows the same key in a project scope and a different profile", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      yield* environment.create({ key: Environment.Key.make("REUSED"), type: "text", value: "global" })
      yield* environment.create({
        key: Environment.Key.make("REUSED"),
        type: "text",
        value: "project-a",
        scope: "project",
        projectID: projectA,
      })
      yield* environment.create({ key: Environment.Key.make("REUSED"), type: "text", value: "staging", profile: "staging" })
      expect((yield* environment.list()).total).toBe(3)
    }),
  )

  it.effect("requires a project for project scope and forbids one for global scope", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      const missingProject = yield* environment
        .create({ key: Environment.Key.make("NO_PROJECT"), type: "text", value: "x", scope: "project" })
        .pipe(Effect.exit)
      expect(missingProject._tag).toBe("Failure")
      const globalWithProject = yield* environment
        .create({
          key: Environment.Key.make("GLOBAL_WITH_PROJECT"),
          type: "text",
          value: "x",
          scope: "global",
          projectID: projectA,
        })
        .pipe(Effect.exit)
      expect(globalWithProject._tag).toBe("Failure")
    }),
  )

  it.effect("refuses an invalid profile name", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      const outcome = yield* environment
        .create({ key: Environment.Key.make("PROFILE"), type: "text", value: "x", profile: "bad profile" })
        .pipe(Effect.exit)
      expect(outcome._tag).toBe("Failure")
    }),
  )
})

describe("updates and deletes", () => {
  it.effect("preserves an existing secret when only metadata changes", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      const created = yield* environment.create({
        key: Environment.Key.make("PRESERVED"),
        type: "token",
        value: "keep-this-secret",
        description: "before",
      })
      const updated = yield* environment.update({ variableID: created.id, description: "after" })
      expect(updated.description).toBe("after")
      expect(updated.value).toBeNull()
      expect(yield* environment.reveal(created.id)).toBe("keep-this-secret")
    }),
  )

  it.effect("moves a variable between scopes and reseals its secret", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      const created = yield* environment.create({
        key: Environment.Key.make("MOVED"),
        type: "password",
        value: "move-me",
      })
      const moved = yield* environment.update({ variableID: created.id, scope: "project", projectID: projectA })
      expect(moved).toMatchObject({ scope: "project", projectID: projectA })
      expect(yield* environment.reveal(created.id)).toBe("move-me")
    }),
  )

  it.effect("deletes a variable, keeps no value row and writes a delete audit row", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      const created = yield* environment.create({
        key: Environment.Key.make("GONE"),
        type: "secret",
        value: "delete-me",
      })
      yield* environment.remove(created.id)
      expect((yield* environment.list()).total).toBe(0)
      expect(yield* rawRow(created.id)).toBeUndefined()
      const written = yield* audits()
      expect(written.at(-1)).toMatchObject({ variable_id: created.id, operation: "delete", decision: "allowed" })
      expect(JSON.stringify(written)).not.toContain("delete-me")
    }),
  )

  it.effect("reports a missing variable instead of silently succeeding", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      const missing = yield* environment.remove(Environment.ID.create()).pipe(Effect.exit)
      expect(missing._tag).toBe("Failure")
    }),
  )
})

describe("resolution", () => {
  it.effect("prefers the project value over the global value in the same profile", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      yield* environment.create({ key: Environment.Key.make("HOST"), type: "text", value: "global.example.com" })
      yield* environment.create({
        key: Environment.Key.make("HOST"),
        type: "text",
        value: "project.example.com",
        scope: "project",
        projectID: projectA,
      })
      const resolved = yield* environment.resolve({ projectID: projectA, keys: [Environment.Key.make("HOST")] })
      expect(resolved.values.HOST).toBe("project.example.com")
      expect(resolved.missing).toEqual([])
    }),
  )

  it.effect("never resolves another project's value and never falls back across profiles", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      yield* environment.create({
        key: Environment.Key.make("SCOPED"),
        type: "text",
        value: "project-a",
        scope: "project",
        projectID: projectA,
      })
      yield* environment.create({ key: Environment.Key.make("PROFILE"), type: "text", value: "prod", profile: "production" })

      const otherProject = yield* environment.resolve({ projectID: projectB, keys: [Environment.Key.make("SCOPED")] })
      expect(otherProject.values.SCOPED).toBeUndefined()
      expect(otherProject.missing).toEqual(["SCOPED"])

      const otherProfile = yield* environment.resolve({
        profile: "development",
        keys: [Environment.Key.make("PROFILE")],
      })
      expect(otherProfile.missing).toEqual(["PROFILE"])
    }),
  )

  it.effect("resolves secrets through the broker call and audits each use", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      yield* environment.create({ key: Environment.Key.make("PLAIN"), type: "text", value: "plain" })
      const secret = yield* environment.create({
        key: Environment.Key.make("BROKERED"),
        type: "api_key",
        value: "broker-only-value",
      })
      const resolved = yield* environment.resolve({
        keys: [Environment.Key.make("PLAIN"), Environment.Key.make("BROKERED")],
      })
      expect(resolved.values).toEqual({ PLAIN: "plain", BROKERED: "broker-only-value" })
      const written = yield* audits()
      expect(written.filter((row) => row.variable_id === secret.id).map((row) => row.operation)).toEqual(["use"])
    }),
  )

  it.effect("checks requirements using metadata only", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      yield* environment.create({ key: Environment.Key.make("REQUIRED_OK"), type: "text", value: "x" })
      yield* environment.create({ key: Environment.Key.make("OPTIONAL_MISSING"), type: "text", value: "x" })
      const outcome = yield* environment.requirements({
        required: [Environment.Key.make("REQUIRED_OK")],
        optional: [Environment.Key.make("NOT_DEFINED")],
      })
      expect(outcome).toEqual({ ok: true, found: ["REQUIRED_OK"], missing: [] })

      const blocked = yield* environment.requirements({ required: [Environment.Key.make("NOT_DEFINED")], optional: [] })
      expect(blocked).toEqual({ ok: false, found: [], missing: ["NOT_DEFINED"] })
    }),
  )
})

describe("import and export", () => {
  it.effect("infers types without promoting ordinary values to secrets", () =>
    Effect.sync(() => {
      expect(EnvironmentVariables.inferType("JIRA_URL", "https://jira.example.com")).toBe("text")
      expect(EnvironmentVariables.inferType("JIRA_API_TOKEN", "abcdef")).toBe("secret")
      expect(EnvironmentVariables.inferType("DATABASE_PASSWORD", "abcdef")).toBe("secret")
      expect(EnvironmentVariables.inferType("DEBUG_ENABLED", "true")).toBe("boolean")
      expect(EnvironmentVariables.inferType("RETRIES", "3")).toBe("number")
      expect(EnvironmentVariables.inferType("SETTINGS", '{"a":1}')).toBe("json")
      expect(EnvironmentVariables.inferType("JIRA_PROJECT_KEY", "OPS")).toBe("text")
    }),
  )

  it.effect("imports a .env file, seals inferred secrets and keeps comments out", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      const imported = yield* environment.importVariables({
        format: "dotenv",
        content: [
          "# Jira configuration",
          "JIRA_URL=https://jira.example.com",
          'JIRA_USERNAME="developer@example.com"',
          "JIRA_API_TOKEN=imported-token-123456",
          "DEBUG_ENABLED=true",
          "RETRIES=3",
          'SETTINGS={"a":1}',
        ].join("\n"),
      })
      expect(imported).toMatchObject({ created: 6, updated: 0, skipped: 0, failed: 0 })

      const listed = yield* environment.list()
      expect(listed.items.map((item) => [item.key, item.type])).toEqual([
        ["DEBUG_ENABLED", "boolean"],
        ["JIRA_API_TOKEN", "secret"],
        ["JIRA_URL", "text"],
        ["JIRA_USERNAME", "text"],
        ["RETRIES", "number"],
        ["SETTINGS", "json"],
      ])
      expect(JSON.stringify(listed)).not.toContain("imported-token-123456")
      const token = listed.items.find((item) => item.key === "JIRA_API_TOKEN")!
      expect(token.value).toBeNull()
      expect(yield* environment.reveal(token.id)).toBe("imported-token-123456")
      expect((yield* rawRow(token.id))?.value_text).toBeNull()
    }),
  )

  it.effect("skips duplicates unless the import asks to overwrite", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      yield* environment.create({ key: Environment.Key.make("EXISTING"), type: "text", value: "before" })
      const skipped = yield* environment.importVariables({ format: "dotenv", content: "EXISTING=after" })
      expect(skipped).toMatchObject({ created: 0, updated: 0, skipped: 1, failed: 0 })
      expect((yield* environment.list()).items[0]?.value).toBe("before")

      const updated = yield* environment.importVariables({ format: "dotenv", content: "EXISTING=after", overwrite: true })
      expect(updated).toMatchObject({ created: 0, updated: 1, skipped: 0, failed: 0 })
      expect((yield* environment.list()).items[0]?.value).toBe("after")
    }),
  )

  it.effect("imports JSON objects and reports invalid keys without storing them", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      const imported = yield* environment.importVariables({
        format: "json",
        content: JSON.stringify({ GOOD_KEY: "value", "BAD-KEY": "value" }),
      })
      expect(imported).toMatchObject({ created: 1, failed: 1 })
      expect(imported.results.find((result) => result.key === "BAD-KEY")?.action).toBe("failed")
      expect((yield* environment.list()).items.map((item) => item.key)).toEqual(["GOOD_KEY"])
    }),
  )

  it.effect("rejects malformed import documents instead of partially guessing", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      expect((yield* environment.importVariables({ format: "json", content: "{oops" }).pipe(Effect.exit))._tag).toBe(
        "Failure",
      )
      expect((yield* environment.importVariables({ format: "dotenv", content: "not an assignment" }).pipe(Effect.exit))._tag).toBe(
        "Failure",
      )
      expect((yield* environment.list()).total).toBe(0)
    }),
  )

  it.effect("exports names and non-secret values but redacts every secret", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      yield* environment.create({ key: Environment.Key.make("PUBLIC"), type: "text", value: "visible", description: "kept" })
      yield* environment.create({ key: Environment.Key.make("PRIVATE"), type: "token", value: "never-export-me" })
      const exported = yield* environment.exportVariables()
      expect(exported.version).toBe(1)
      expect(exported.variables).toEqual([
        { key: "PRIVATE", type: "token", isSecret: true, scope: "global", profile: "default", value: null },
        { key: "PUBLIC", type: "text", description: "kept", isSecret: false, scope: "global", profile: "default", value: "visible" },
      ])
      expect(JSON.stringify(exported)).not.toContain("never-export-me")
    }),
  )
})

describe("listing", () => {
  it.effect("searches metadata, filters, sorts and paginates without reading secrets", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      yield* environment.create({ key: Environment.Key.make("ZEBRA"), type: "text", value: "z", description: "last" })
      yield* environment.create({ key: Environment.Key.make("ALPHA"), type: "boolean", value: "true" })
      yield* environment.create({
        key: Environment.Key.make("SECRET_ONE"),
        type: "token",
        value: "filter-me-not",
        description: "credential for jira",
      })
      yield* environment.create({
        key: Environment.Key.make("PROJECT_ONLY"),
        type: "text",
        value: "p",
        scope: "project",
        projectID: projectA,
      })

      const all = yield* environment.list()
      expect(all.total).toBe(4)
      expect(all.items.map((item) => item.key)).toEqual(["ALPHA", "PROJECT_ONLY", "SECRET_ONE", "ZEBRA"])

      const firstPage = yield* environment.list({ page: 1, pageSize: 10 })
      expect(firstPage.items).toHaveLength(4)

      const searched = yield* environment.list({ search: "jira" })
      expect(searched.items.map((item) => item.key)).toEqual(["SECRET_ONE"])
      expect(JSON.stringify(searched)).not.toContain("filter-me-not")

      const secrets = yield* environment.list({ filter: "secret" })
      expect(secrets.items.map((item) => item.key)).toEqual(["SECRET_ONE"])
      const plain = yield* environment.list({ filter: "nonsecret" })
      expect(plain.total).toBe(3)

      const projectOnly = yield* environment.list({ filter: "project" })
      expect(projectOnly.items.map((item) => item.key)).toEqual(["PROJECT_ONLY"])

      const booleans = yield* environment.list({ type: "boolean" })
      expect(booleans.items.map((item) => item.key)).toEqual(["ALPHA"])
    }),
  )

  it.effect("paginates by the supported page sizes and reports the page", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      for (const name of ["A1", "A2", "A3", "B1", "B2", "B3", "C1", "C2", "C3", "D1", "D2"]) {
        yield* environment.create({ key: Environment.Key.make(name), type: "text", value: name })
      }
      const first = yield* environment.list({ page: 1, pageSize: 10 })
      expect(first).toMatchObject({ total: 11, page: 1, pageSize: 10 })
      expect(first.items).toHaveLength(10)
      const second = yield* environment.list({ page: 2, pageSize: 10 })
      expect(second.items.map((item) => item.key)).toEqual(["D2"])
    }),
  )

  itUnavailable.effect("fails closed and stores nothing when the key store is unavailable", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      const outcome = yield* environment
        .create({ key: Environment.Key.make("UNAVAILABLE"), type: "secret", value: "value" })
        .pipe(Effect.exit)
      expect(outcome._tag).toBe("Failure")
      expect((yield* environment.list()).total).toBe(0)
    }),
  )

  it.effect("scopes project listing to the requested project", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      yield* environment.create({
        key: Environment.Key.make("FOR_A"),
        type: "text",
        value: "a",
        scope: "project",
        projectID: projectA,
      })
      yield* environment.create({
        key: Environment.Key.make("FOR_B"),
        type: "text",
        value: "b",
        scope: "project",
        projectID: projectB,
      })
      const listed = yield* environment.list({ projectID: projectB })
      expect(listed.items.map((item) => item.key)).toEqual(["FOR_B"])
    }),
  )
})

const profile = (value: string) => Environment.Profile.make(value)
const integration = (value: string) => Environment.Integration.make(value)

const createKibana = (
  environment: EnvironmentVariables.Interface,
  environmentName: string,
  integrationName: string,
  values: Readonly<Record<string, string>>,
) =>
  Effect.forEach(
    Object.entries(values),
    ([key, value]) =>
      environment.create({
        key: Environment.Key.make(key),
        type: key === "password" || key === "api_key" ? "api_key" : "text",
        value,
        scope: "project",
        projectID: projectA,
        profile: profile(environmentName),
        integration: integration(integrationName),
      }),
    { concurrency: 1 },
  )

describe("environment-specific configuration", () => {
  it.effect("stores the same integration key independently in Alpha and Beta", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      yield* createKibana(environment, "alpha", "kibana", {
        url: "https://alpha-kibana.example.com",
        password: "alpha-secret",
      })
      yield* createKibana(environment, "beta", "kibana", {
        url: "https://beta-kibana.example.com",
        password: "beta-secret",
      })

      const alpha = yield* environment.resolve({
        projectID: projectA,
        environment: profile("alpha"),
        integration: integration("kibana"),
        keys: [Environment.Key.make("url"), Environment.Key.make("password")],
      })
      const beta = yield* environment.resolve({
        projectID: projectA,
        environment: profile("beta"),
        integration: integration("kibana"),
        keys: [Environment.Key.make("url"), Environment.Key.make("password")],
      })
      expect(alpha.values.url).toBe("https://alpha-kibana.example.com")
      expect(alpha.values.password).toBe("alpha-secret")
      expect(beta.values.url).toBe("https://beta-kibana.example.com")
      expect(beta.values.password).toBe("beta-secret")

      const betaList = yield* environment.list({
        projectID: projectA,
        profile: profile("beta"),
        integration: integration("kibana"),
      })
      expect(betaList.total).toBe(2)
      expect(betaList.items.map((item) => item.key)).toEqual(["password", "url"])

      const references = yield* environment.resolve({
        projectID: projectA,
        keys: ["alpha.kibana.url" as Environment.Key, "beta.kibana.url" as Environment.Key],
      })
      expect(references.values).toEqual({
        "alpha.kibana.url": "https://alpha-kibana.example.com",
        "beta.kibana.url": "https://beta-kibana.example.com",
      })
    }),
  )

  it.effect("creates a dotted reference as the same canonical record and rejects a duplicate", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      const created = yield* environment.create({
        key: "alpha.kibana.url" as Environment.Key,
        type: "text",
        value: "https://alpha-kibana.example.com",
        scope: "project",
        projectID: projectA,
      })
      expect(created).toMatchObject({ key: "url", profile: "alpha", integration: "kibana" })
      const duplicate = yield* environment
        .create({
          key: Environment.Key.make("url"),
          type: "text",
          value: "again",
          scope: "project",
          projectID: projectA,
          profile: profile("alpha"),
          integration: integration("kibana"),
        })
        .pipe(Effect.exit)
      expect(duplicate._tag).toBe("Failure")
      expect((yield* environment.list({ projectID: projectA })).total).toBe(1)
    }),
  )

  it.effect("keeps legacy flat keys working and does not reinterpret them", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      yield* environment.create({ key: Environment.Key.make("JIRA_URL"), type: "text", value: "https://jira" })
      yield* environment.create({ key: Environment.Key.make("JIRA_API_TOKEN"), type: "token", value: "legacy" })
      const resolved = yield* environment.resolve({ keys: [Environment.Key.make("JIRA_URL")] })
      expect(resolved.values.JIRA_URL).toBe("https://jira")
      expect((yield* environment.list()).items.map((item) => item.integration)).toEqual([undefined, undefined])
    }),
  )

  it.effect("resolves explicit selection before integration, project, and global defaults", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      yield* createKibana(environment, "alpha", "kibana", { url: "https://alpha" })
      yield* createKibana(environment, "beta", "kibana", { url: "https://beta" })
      yield* createKibana(environment, "alpha", "jira", { url: "https://jira-alpha" })

      expect((yield* environment.resolveEnvironment({ projectID: projectA, integration: integration("kibana") })).status).toBe(
        "ambiguous",
      )

      yield* environment.setDefaults({ projectID: projectA, environment: profile("alpha") })
      const project = yield* environment.resolveEnvironment({ projectID: projectA, integration: integration("kibana") })
      expect(project).toMatchObject({ status: "resolved", source: "project-default", environment: "alpha" })

      yield* environment.setDefaults({ projectID: projectA, integrations: { kibana: profile("beta") } })
      const integrationDefault = yield* environment.resolveEnvironment({
        projectID: projectA,
        integration: integration("kibana"),
      })
      expect(integrationDefault).toMatchObject({ status: "resolved", source: "integration-default", environment: "beta" })

      const explicit = yield* environment.resolveEnvironment({
        projectID: projectA,
        integration: integration("kibana"),
        environment: profile("alpha"),
      })
      expect(explicit).toMatchObject({ status: "resolved", source: "explicit", environment: "alpha" })

      const jira = yield* environment.resolveEnvironment({ projectID: projectA, integration: integration("jira") })
      expect(jira).toMatchObject({ status: "resolved", source: "project-default", environment: "alpha" })

      yield* environment.create({
        key: Environment.Key.make("url"),
        type: "text",
        value: "https://beta-global",
        profile: profile("beta"),
        integration: integration("kibana"),
      })
      yield* environment.setDefaults({ environment: profile("beta") })
      const global = yield* environment.resolveEnvironment({ integration: integration("kibana") })
      expect(global).toMatchObject({ status: "resolved", source: "global-default", environment: "beta" })
    }),
  )

  it.effect("uses a unique environment and reports a deleted default without falling back", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      const only = yield* createKibana(environment, "alpha", "kibana", { url: "https://alpha" })
      const unique = yield* environment.resolveEnvironment({ projectID: projectA, integration: integration("kibana") })
      expect(unique).toMatchObject({ status: "resolved", source: "unique", environment: "alpha" })

      yield* environment.setDefaults({ projectID: projectA, environment: profile("alpha") })
      for (const entry of only) yield* environment.remove(entry.id)
      const deleted = yield* environment.resolveEnvironment({ projectID: projectA, integration: integration("kibana") })
      expect(deleted).toMatchObject({ status: "missing", source: "project-default" })

      const invalid = yield* environment.setDefaults({ projectID: projectA, environment: profile("missing") }).pipe(Effect.exit)
      expect(invalid._tag).toBe("Failure")
    }),
  )

  it.effect("never falls back to another environment when a required value is absent", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      yield* createKibana(environment, "alpha", "kibana", { url: "https://alpha" })
      yield* createKibana(environment, "beta", "kibana", { url: "https://beta", password: "beta-secret" })
      const resolved = yield* environment.resolve({
        projectID: projectA,
        environment: profile("alpha"),
        integration: integration("kibana"),
        keys: [Environment.Key.make("url"), Environment.Key.make("password")],
      })
      expect(resolved.values.url).toBe("https://alpha")
      expect(resolved.values.password).toBeUndefined()
      expect(resolved.missing).toEqual(["password"])
    }),
  )

  it.effect("requires a grant before integration values are resolved and enforces deny, once, expiry, and revocation", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      yield* createKibana(environment, "alpha", "kibana", { url: "https://alpha", password: "alpha-secret" })
      const keys = [Environment.Key.make("url"), Environment.Key.make("password")]
      const request = { projectID: projectA, integration: integration("kibana"), environment: profile("alpha"), keys }

      const denied = yield* environment.resolveIntegration(request).pipe(Effect.flip)
      expect(denied.code).toBe("unauthorized")

      const denyGrant = yield* environment.grant({
        projectID: projectA,
        environment: profile("alpha"),
        integration: integration("kibana"),
        operation: "use",
        decision: "deny",
        scope: "project",
      })
      expect((yield* environment.resolveIntegration(request).pipe(Effect.exit))._tag).toBe("Failure")
      yield* environment.revokeGrant(denyGrant.id)

      yield* environment.grant({
        projectID: projectA,
        environment: profile("alpha"),
        integration: integration("kibana"),
        operation: "use",
        decision: "allow",
        scope: "once",
      })
      const allowed = yield* environment.resolveIntegration(request)
      expect(allowed.values.password).toBe("alpha-secret")
      const reused = yield* environment.resolveIntegration(request).pipe(Effect.exit)
      expect(reused._tag).toBe("Failure")

      const projectGrant = yield* environment.grant({
        projectID: projectA,
        environment: profile("alpha"),
        integration: integration("kibana"),
        operation: "use",
        decision: "allow",
        scope: "project",
      })
      expect((yield* environment.resolveIntegration(request)).values.url).toBe("https://alpha")
      yield* environment.revokeGrant(projectGrant.id)
      expect((yield* environment.resolveIntegration(request).pipe(Effect.exit))._tag).toBe("Failure")

      const { db } = yield* Database.Service
      yield* db
        .insert(EnvironmentAccessGrantTable)
        .values({
          id: "envg_expired",
          project_id: projectA,
          environment: profile("alpha"),
          integration: integration("kibana"),
          variable_id: "",
          operation: "use",
          decision: "allow",
          scope: "project",
          execution_id: "",
          expires_at: Date.now() - 1_000,
          time_created: Date.now() - 2_000,
          time_updated: Date.now() - 2_000,
        })
        .run()
        .pipe(Effect.orDie)
      expect(
        yield* environment.authorize({
          projectID: projectA,
          environment: profile("alpha"),
          integration: integration("kibana"),
          operation: "use",
        }),
      ).toMatchObject({ allowed: false, decision: "ask" })

      yield* environment.grant({
        projectID: projectA,
        environment: profile("alpha"),
        integration: integration("kibana"),
        operation: "use",
        decision: "allow",
        scope: "session",
        executionID: "execution-1",
      })
      expect(
        yield* environment.authorize({
          projectID: projectA,
          environment: profile("alpha"),
          integration: integration("kibana"),
          operation: "use",
          executionID: "execution-2",
        }),
      ).toMatchObject({ allowed: false, decision: "ask" })
      expect(
        yield* environment.authorize({
          projectID: projectA,
          environment: profile("alpha"),
          integration: integration("kibana"),
          operation: "use",
          executionID: "execution-1",
        }),
      ).toMatchObject({ allowed: true, decision: "allow" })
    }),
  )

  it.effect("keeps concurrent runs on different environments isolated", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      yield* createKibana(environment, "alpha", "kibana", { url: "https://alpha" })
      yield* createKibana(environment, "beta", "kibana", { url: "https://beta" })
      for (const name of ["alpha", "beta"])
        yield* environment.grant({
          projectID: projectA,
          environment: profile(name),
          integration: integration("kibana"),
          operation: "use",
          decision: "allow",
          scope: "project",
        })
      const [alpha, beta] = yield* Effect.all(
        ["alpha", "beta"].map((name) =>
          environment.resolveIntegration({
            projectID: projectA,
            integration: integration("kibana"),
            environment: profile(name),
            keys: [Environment.Key.make("url")],
          }),
        ),
        { concurrency: "unbounded" },
      )
      expect(alpha?.values.url).toBe("https://alpha")
      expect(beta?.values.url).toBe("https://beta")
    }),
  )

  it.effect("keeps default persistence and integration metadata in exports while redacting secrets", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      yield* createKibana(environment, "alpha", "kibana", { url: "https://alpha", password: "never-export-me" })
      yield* environment.setDefaults({ projectID: projectA, environment: profile("alpha"), integrations: { kibana: profile("alpha") } })
      expect(yield* environment.defaults({ projectID: projectA })).toMatchObject({
        environment: "alpha",
        integrations: [{ integration: "kibana", environment: "alpha" }],
      })
      expect(yield* environment.options({ projectID: projectA })).toEqual({
        environments: ["alpha"],
        integrations: ["kibana"],
      })
      const exported = yield* environment.exportVariables({ projectID: projectA })
      expect(exported.variables).toEqual([
        {
          key: "password",
          type: "api_key",
          isSecret: true,
          scope: "project",
          projectID: projectA,
          profile: "alpha",
          integration: "kibana",
          value: null,
        },
        {
          key: "url",
          type: "text",
          isSecret: false,
          scope: "project",
          projectID: projectA,
          profile: "alpha",
          integration: "kibana",
          value: "https://alpha",
        },
      ])
      expect(JSON.stringify(exported)).not.toContain("never-export-me")
      expect((yield* environment.defaults({ projectID: projectA })).integrations).toHaveLength(1)
    }),
  )

  it.effect("imports integration-scoped values from a dotted key without duplicating storage", () =>
    Effect.gen(function* () {
      const environment = yield* EnvironmentVariables.Service
      const imported = yield* environment.importVariables({
        format: "dotenv",
        content: "beta.kibana.url=https://beta-kibana.example.com\nKIBANA_TOKEN=plain-token",
        scope: "project",
        projectID: projectA,
      })
      expect(imported).toMatchObject({ created: 2, failed: 0 })
      const listed = yield* environment.list({ projectID: projectA })
      expect(listed.items.map((item) => [item.key, item.profile, item.integration])).toEqual([
        ["KIBANA_TOKEN", "default", undefined],
        ["url", "beta", "kibana"],
      ])
      expect(listed.items[1]).toMatchObject({ value: "https://beta-kibana.example.com" })
    }),
  )
})

