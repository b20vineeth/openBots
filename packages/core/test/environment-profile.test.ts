import { describe, expect, it } from "bun:test"
import { EnvironmentProfile } from "@openbots/schema/environment-profile"
import { Credential } from "@openbots/schema/credential"
import { ProjectV2 } from "@openbots/schema/project-v2"
import { AbsolutePath } from "@openbots/schema/schema"
import * as Environment from "../src/environment-profile"

const projectA = ProjectV2.ID.make("prj_a")
const projectB = ProjectV2.ID.make("prj_b")

const runtime = (id: string, command: string, required?: boolean): EnvironmentProfile.Runtime => ({
  id,
  command,
  required,
})

const probe = (overrides: Partial<Environment.Probe> = {}): Environment.Probe => ({
  platform: "linux",
  commandAvailable: () => true,
  pathExists: () => true,
  credentialIDs: new Set<string>(),
  ...overrides,
})

const created = (input: EnvironmentProfile.CreateInput) => {
  const outcome = Environment.createProfile(Environment.empty, input)
  if (!outcome.ok) throw new Error(outcome.message)
  return outcome.value
}

describe("EnvironmentProfile", () => {
  it("creates a global profile with a stable identity and sandbox on by default", () => {
    const { profile } = created({ name: "Spring Boot", description: "Java 21" })

    expect(profile.id.startsWith("envp_")).toBe(true)
    expect(profile.scope).toBe("global")
    expect(profile.version).toBe(1)
    expect(profile.sandbox).toBe(true)
    expect(profile.projectID).toBeUndefined()
    expect(profile.variables).toEqual([])
  })

  it("rejects empty and duplicate names", () => {
    const { document } = created({ name: "Node" })

    expect(Environment.createProfile(Environment.empty, { name: "   " }).ok).toBe(false)
    expect(Environment.createProfile(document, { name: "node" }).ok).toBe(false)
  })

  it("requires a project for project scope and forbids it for global scope", () => {
    expect(Environment.createProfile(Environment.empty, { name: "P", scope: "project" }).ok).toBe(false)
    expect(
      Environment.createProfile(Environment.empty, { name: "P", scope: "global", projectID: projectA }).ok,
    ).toBe(false)

    const scoped = Environment.createProfile(Environment.empty, { name: "P", scope: "project", projectID: projectA })
    expect(scoped.ok).toBe(true)
  })

  it("edits runtimes and bumps the version only when execution inputs change", () => {
    const { document, profile } = created({ name: "Python", runtimes: [runtime("python", "python3")] })

    const renamed = Environment.updateProfile(document, { profileID: profile.id, name: "Python 3.12" })
    expect(renamed.ok).toBe(true)
    if (!renamed.ok) return
    expect(renamed.value.profile.version).toBe(1)

    const edited = Environment.updateProfile(renamed.value.document, {
      profileID: profile.id,
      runtimes: [runtime("python", "python3"), runtime("maven", "mvn", false)],
    })
    expect(edited.ok).toBe(true)
    if (!edited.ok) return
    expect(edited.value.profile.version).toBe(2)
    expect(edited.value.profile.runtimes).toHaveLength(2)
  })

  it("duplicates a profile under a new identity without sharing state", () => {
    const { document, profile } = created({ name: "Docker", runtimes: [runtime("docker", "docker")] })
    const duplicate = Environment.duplicateProfile(document, profile.id, "Docker copy")

    expect(duplicate.ok).toBe(true)
    if (!duplicate.ok) return
    expect(duplicate.value.profile.id).not.toBe(profile.id)
    expect(duplicate.value.profile.runtimes).toEqual(profile.runtimes)
    expect(duplicate.value.document.profiles).toHaveLength(2)
  })

  it("removes a profile and clears the default when it pointed at it", () => {
    const { document, profile } = created({ name: "Flutter" })
    const selected = Environment.setDefaultProfile(document, profile.id)
    expect(selected.ok).toBe(true)
    if (!selected.ok) return

    const removed = Environment.removeProfile(selected.value.document, profile.id)
    expect(removed.ok).toBe(true)
    if (!removed.ok) return
    expect(removed.value.document.defaultProfileID).toBeUndefined()
    expect(removed.value.document.profiles).toHaveLength(0)
  })

  it("refuses a project profile as the machine default", () => {
    const { document, profile } = created({ name: "Scoped", scope: "project", projectID: projectA })
    const outcome = Environment.setDefaultProfile(document, profile.id)

    expect(outcome.ok).toBe(false)
    if (!outcome.ok) expect(outcome.field).toBe("scope")
  })

  it("resolves the project profile before the global default and captures its version", () => {
    const global = created({ name: "Global" })
    const scoped = Environment.createProfile(global.document, {
      name: "Project A",
      scope: "project",
      projectID: projectA,
      runtimes: [runtime("java", "java")],
    })
    expect(scoped.ok).toBe(true)
    if (!scoped.ok) return

    const selected = Environment.setDefaultProfile(scoped.value.document, global.profile.id)
    expect(selected.ok).toBe(true)
    if (!selected.ok) return

    const resolved = Environment.resolveFrom(selected.value.document, projectA)
    expect(resolved?.source).toBe("project")
    expect(resolved?.capturedVersion).toBe(1)

    const fallback = Environment.resolveFrom(selected.value.document, projectB)
    expect(fallback?.source).toBe("default")
    expect(fallback?.profile.id).toBe(global.profile.id)
  })

  it("never resolves another project's profile", () => {
    const scoped = Environment.createProfile(Environment.empty, {
      name: "Project A only",
      scope: "project",
      projectID: projectA,
    })
    expect(scoped.ok).toBe(true)
    if (!scoped.ok) return

    expect(Environment.resolveFrom(scoped.value.document, projectB)).toBeUndefined()
    expect(Environment.resolveFrom(scoped.value.document)).toBeUndefined()
  })

  it("reports a missing required runtime as blocking and an optional one as a warning", () => {
    const { profile } = created({
      name: "Java",
      runtimes: [runtime("java", "java"), runtime("gradle", "gradle", false)],
    })

    const missing = Environment.validateProfile(profile, probe({ commandAvailable: (command) => command !== "java" }))
    expect(missing.ok).toBe(false)
    expect(missing.issues.map((issue) => issue.kind)).toContain("missing-runtime")

    const optional = Environment.validateProfile(
      profile,
      probe({ commandAvailable: (command) => command !== "gradle" }),
    )
    expect(optional.ok).toBe(true)
    expect(optional.issues.map((issue) => issue.kind)).toEqual(["optional-runtime"])
  })

  it("fails closed on an unsupported platform, a missing executable and an unknown credential", () => {
    const missingCredential = Environment.createProfile(Environment.empty, {
      name: "AWS",
      platforms: ["win32"],
      variables: [{ source: "secret", name: "AWS_PROFILE", credentialID: Credential.ID.create() }],
    })
    expect(missingCredential.ok).toBe(true)
    if (!missingCredential.ok) return

    const validation = Environment.validateProfile(
      missingCredential.value.profile,
      probe({ platform: "linux", credentialIDs: new Set() }),
    )
    expect(validation.ok).toBe(false)
    const kinds = validation.issues.map((issue) => issue.kind)
    expect(kinds).toContain("platform")
    expect(kinds).toContain("missing-secret")

    const cli = Environment.createProfile(Environment.empty, {
      name: "Custom",
      cli: { executable: AbsolutePath.make("/opt/tools/agent"), args: ["--json"], timeoutMs: 1000, sandbox: true },
    })
    expect(cli.ok).toBe(true)
    if (!cli.ok) return
    const cliValidation = Environment.validateProfile(cli.value.profile, probe({ pathExists: () => false }))
    expect(cliValidation.ok).toBe(false)
    expect(cliValidation.issues[0].kind).toBe("missing-cli")
  })

  it("resolves literal values and stored secrets, and refuses an unavailable credential", () => {
    const credentialID = Credential.ID.create()
    const { profile } = created({
      name: "Secrets",
      variables: [
        { source: "literal", name: "NODE_ENV", value: "development" },
        { source: "secret", name: "API_KEY", credentialID },
      ],
    })

    const resolved = Environment.resolveVariables(profile, new Map([[credentialID, "sk-test-value"]]))
    expect(resolved.ok).toBe(true)
    if (!resolved.ok) return
    expect(resolved.value.NODE_ENV).toBe("development")
    expect(resolved.value.API_KEY).toBe("sk-test-value")

    const missing = Environment.resolveVariables(profile, new Map())
    expect(missing.ok).toBe(false)
  })

  it("exports requirements without any value, secret or permission reference", () => {
    const credentialID = Credential.ID.create()
    const { profile } = created({
      name: "Exported",
      runtimes: [runtime("node", "node")],
      variables: [
        { source: "literal", name: "NODE_ENV", value: "production" },
        { source: "secret", name: "TOKEN", credentialID },
      ],
    })

    const exported = Environment.exportProfile(profile)
    const serialized = JSON.stringify(exported)

    expect(exported.variableNames).toEqual(["NODE_ENV", "TOKEN"])
    expect(serialized).not.toContain("production")
    expect(serialized).not.toContain(credentialID)
    expect(serialized).not.toContain("permission")
  })

  it("rejects an import that carries values, secrets or permissions", () => {
    const { profile } = created({ name: "Source" })
    const exported = Environment.exportProfile(profile)

    const withValue = Environment.importProfile(Environment.empty, { ...exported, values: { TOKEN: "leak" } })
    expect(withValue.ok).toBe(false)

    const withPermission = Environment.importProfile(Environment.empty, {
      ...exported,
      permissionPolicy: { mode: "allow" },
    })
    expect(withPermission.ok).toBe(false)

    const tampered = Environment.importProfile(Environment.empty, { kind: "wrong", version: 1 })
    expect(tampered.ok).toBe(false)
  })

  it("imports a valid file as a sandboxed global profile with no inherited variables", () => {
    const credentialID = Credential.ID.create()
    const { profile } = created({
      name: "Round trip",
      runtimes: [runtime("bun", "bun")],
      variables: [{ source: "secret", name: "TOKEN", credentialID }],
    })

    const outcome = Environment.importProfile(
      Environment.empty,
      Environment.exportProfile(profile),
      "Imported Profile",
    )
    if (!outcome.ok) throw new Error(outcome.message)

    expect(outcome.value.profile.scope).toBe("global")
    expect(outcome.value.profile.projectID).toBeUndefined()
    expect(outcome.value.profile.sandbox).toBe(true)
    expect(outcome.value.profile.variables).toEqual([])
    expect(outcome.value.profile.runtimes).toEqual(profile.runtimes)

    const duplicate = Environment.importProfile(outcome.value.document, Environment.exportProfile(profile), "Imported Profile")
    expect(duplicate.ok).toBe(false)
  })

  it("recovers an empty document from a corrupt file instead of losing the store", () => {
    expect(Environment.fromJson("{ not json").profiles).toEqual([])
    expect(Environment.fromJson("").profiles).toEqual([])

    const { document } = created({ name: "Persisted" })
    const roundTrip = Environment.fromJson(JSON.stringify(document))
    expect(roundTrip.profiles[0].name).toBe("Persisted")
    expect(roundTrip.profiles[0].id).toBe(document.profiles[0].id)
  })
})
