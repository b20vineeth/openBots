import { describe, expect, test } from "bun:test"
import type { PermissionRequest } from "@openbots/client/promise"
import { permissionCardModel, redactSensitiveText } from "./permission-card-model"

const request = (input: Partial<PermissionRequest> = {}): PermissionRequest => ({
  id: "per_1",
  sessionID: "ses_1",
  action: "shell",
  resources: [],
  metadata: {},
  ...input,
})

const detailValue = (model: ReturnType<typeof permissionCardModel>, labelKey: string) =>
  model.details.find((detail) => detail.labelKey === labelKey)?.value

describe("permissionCardModel", () => {
  test("a terminal command shows the real command, working directory and project", () => {
    const model = permissionCardModel(
      request({
        resources: ["echo build complete"],
        metadata: { command: "echo build complete", workdir: "D:/app/proj/openbots", risk: "low" },
      }),
      {},
      { project: "OpenBots" },
    )

    expect(model.category).toBe("terminal")
    expect(model.titleKey).toBe("session.permission.card.title.terminal")
    expect(model.icon).toBe("terminal")
    expect(model.details.map((detail) => detail.value)).toContain("echo build complete")
    expect(model.details.map((detail) => detail.value)).toContain("D:/app/proj/openbots")
    expect(model.details.map((detail) => detail.value)).toContain("OpenBots")
    expect(model.allowAlways).toBe(false)
  })

  test("a script request shows its purpose, runtime, grants, credentials and full-plan warning", () => {
    const model = permissionCardModel(
      request({
        resources: ["script:sha256-abc"],
        save: [],
        metadata: {
          kind: "script_execute",
          command: "import shutil\nshutil.rmtree('build')",
          workdir: "D:/app/proj/openbots",
          critical: ["destructive_shell", "file_delete"],
          risk: "high",
          script: {
            language: "python",
            purpose: "clean the build output",
            args: ["--force"],
            workdir: "D:/app/proj/openbots",
            runtime: "C:/Python/python.exe",
            timeoutMs: 60_000,
            filesystem: "project-root",
            network: "denied-by-confinement",
            credentials: ["DEPLOY_TOKEN"],
            scriptHash: "sha256-abc",
          },
        },
      }),
      {},
      { project: "OpenBots" },
    )

    expect(model.category).toBe("script")
    expect(model.titleKey).toBe("session.permission.card.title.script")
    expect(model.warningKey).toBe("session.permission.card.warning.script")
    expect(model.destructive).toBe(true)
    // A script is never a standing rule, whatever its source looks like.
    expect(model.allowAlways).toBe(false)
    expect(detailValue(model, "session.permission.script.purpose")).toBe("clean the build output")
    expect(detailValue(model, "session.permission.script.language")).toBe("python")
    expect(detailValue(model, "session.permission.script.runtime")).toBe("C:/Python/python.exe")
    expect(detailValue(model, "session.permission.script.arguments")).toBe("--force")
    expect(detailValue(model, "session.permission.script.credentials")).toBe("DEPLOY_TOKEN")
    expect(detailValue(model, "session.permission.script.filesystem")).toBe("project-root")
    expect(detailValue(model, "session.permission.script.network")).toBe("denied-by-confinement")
    expect(detailValue(model, "session.permission.script.preview")).toContain("shutil.rmtree")
  })

  test("file edits use the edit tool arguments and can offer a standing approval", () => {
    const model = permissionCardModel(
      request({
        action: "edit",
        resources: ["D:/app/proj/openbots/src/index.ts"],
        save: ["*"],
        metadata: { risk: "medium" },
      }),
      { path: "src/index.ts" },
      { project: "OpenBots" },
    )

    expect(model.category).toBe("file_write")
    expect(model.titleKey).toBe("session.permission.card.title.file_write")
    expect(detailValue(model, "session.permission.card.label.path")).toBe("src/index.ts")
    expect(model.warningKey).toBeUndefined()
    expect(model.allowAlways).toBe(true)
  })

  test("file deletion carries a permanent warning and still names the target", () => {
    const model = permissionCardModel(
      request({
        resources: ["rm -rf build"],
        save: ["*"],
        metadata: { command: "rm -rf build", workdir: "D:/app/proj/openbots", critical: ["file_delete"], risk: "high" },
      }),
      {},
      { project: "OpenBots" },
    )

    expect(model.category).toBe("file_delete")
    expect(model.titleKey).toBe("session.permission.inline.title.file_delete")
    expect(model.warningKey).toBe("session.permission.inline.warning.file_delete")
    expect(model.destructive).toBe(true)
    expect(detailValue(model, "session.permission.card.label.target")).toBe("build")
    expect(model.allowAlways).toBe(false)

    const windows = permissionCardModel(
      request({
        metadata: {
          command: "rd /s /q .permission-demo",
          critical: ["bulk_delete"],
          risk: "high",
        },
      }),
    )

    expect(detailValue(windows, "session.permission.card.label.target")).toBe(".permission-demo")
  })

  test("folder and bulk deletion keep their more specific heading", () => {
    const folder = permissionCardModel(
      request({ metadata: { critical: ["folder_delete"], risk: "high" } }),
    )
    const bulk = permissionCardModel(
      request({ metadata: { critical: ["bulk_delete"], risk: "high" } }),
    )

    expect(folder.titleKey).toBe("session.permission.inline.title.folder_delete")
    expect(bulk.titleKey).toBe("session.permission.inline.title.bulk_delete")
    expect(folder.category).toBe("file_delete")
    expect(bulk.category).toBe("file_delete")
  })

  test("credential files never render as a harmless file edit", () => {
    const model = permissionCardModel(
      request({
        action: "edit",
        resources: ["D:/app/proj/openbots/.env"],
        save: ["*"],
        metadata: { critical: ["sensitive_overwrite"], risk: "high" },
      }),
      { path: ".env" },
      { project: "OpenBots" },
    )

    expect(model.category).toBe("environment")
    expect(model.titleKey).toBe("session.permission.inline.title.sensitive_overwrite")
    expect(model.warningKey).toBe("session.permission.inline.warning.sensitive_overwrite")
    expect(model.allowAlways).toBe(false)
    expect(model.details.some((detail) => detail.value === ".env")).toBe(true)
  })

  test("git operations expose the subcommand and repository working directory", () => {
    const model = permissionCardModel(
      request({
        resources: ["git reset --hard"],
        metadata: {
          command: "git reset --hard",
          workdir: "D:/app/proj/openbots",
          critical: ["destructive_git"],
          risk: "high",
        },
      }),
      {},
      { project: "OpenBots" },
    )

    expect(model.category).toBe("git")
    expect(model.titleKey).toBe("session.permission.inline.title.destructive_git")
    expect(model.warningKey).toBe("session.permission.inline.warning.destructive_git")
    expect(detailValue(model, "session.permission.card.label.operation")).toBe("git reset")
  })

  test("browser requests show the URL and browser context", () => {
    const model = permissionCardModel(
      request({
        action: "playwright.click",
        resources: ["https://example.com/", "browser-1"],
        metadata: { critical: ["browser_action"], risk: "medium", save: ["*"] },
      }),
      { url: "https://example.com/", session: "browser-1" },
      { project: "Browser project" },
    )

    expect(model.category).toBe("browser")
    expect(model.titleKey).toBe("session.permission.inline.title.browser_action")
    expect(detailValue(model, "session.permission.card.label.target")).toBe("https://example.com/")
    expect(detailValue(model, "session.permission.card.label.browserContext")).toBe("browser-1")
    expect(detailValue(model, "session.permission.card.label.operation")).toBe("click")
  })

  test("MCP requests name the server, tool and safe target", () => {
    const model = permissionCardModel(
      request({
        action: "github_create_issue",
        resources: ["*"],
        save: ["*"],
        metadata: {
          server: "github",
          tool: "create_issue",
          input: { path: "openbots/issues/42", token: "ghp_123456789012345678901234567890" },
          risk: "medium",
        },
      }),
      {},
      { project: "OpenBots" },
    )

    expect(model.category).toBe("mcp")
    expect(detailValue(model, "session.permission.card.label.integration")).toBe("github")
    expect(detailValue(model, "session.permission.card.label.tool")).toBe("create_issue")
    expect(detailValue(model, "session.permission.card.label.target")).toBe("openbots/issues/42")
    expect(model.details.some((detail) => detail.value?.includes("ghp_"))).toBe(false)
  })

  test("UTCP and OpenAPI requests use their connection metadata", () => {
    const utcp = permissionCardModel(
      request({
        action: "utcp.call",
        metadata: {
          source: "utcp",
          provider: "weather",
          tool: "forecast",
          transport: "http",
          input: { url: "https://weather.example/forecast" },
          risk: "low",
        },
      }),
    )
    const openapi = permissionCardModel(
      request({
        action: "openapi.call",
        metadata: {
          source: "openapi",
          connection: "jira",
          operation: "issues.update",
          method: "PUT",
          path: "/rest/api/3/issue/OB-1",
          risk: "high",
        },
      }),
    )

    expect(utcp.category).toBe("utcp")
    expect(detailValue(utcp, "session.permission.card.label.integration")).toBe("weather")
    expect(detailValue(utcp, "session.permission.card.label.transport")).toBe("http")
    expect(openapi.category).toBe("openapi")
    expect(detailValue(openapi, "session.permission.card.label.connection")).toBe("jira")
    expect(detailValue(openapi, "session.permission.card.label.method")).toBe("PUT /rest/api/3/issue/OB-1")
  })

  test("extension operations use the shared plugin card with an extension warning", () => {
    const model = permissionCardModel(
      request({
        metadata: { critical: ["extension.install"], risk: "high" },
        resources: ["marketplace/example"],
      }),
    )

    expect(model.category).toBe("plugin")
    expect(model.titleKey).toBe("session.permission.card.title.plugin")
    expect(model.descriptionKey).toBe("session.permission.card.description.extension")
    expect(model.warningKey).toBe("session.permission.card.warning.extension")
    expect(model.allowAlways).toBe(false)
  })

  test("skills, subagents and network tools keep their own details", () => {
    const skill = permissionCardModel(
      request({ action: "skill", resources: ["frontend-design"], save: ["frontend-design"], metadata: { risk: "low" } }),
    )
    const subagent = permissionCardModel(
      request({ action: "subagent", resources: ["reviewer"], save: ["reviewer"], metadata: { risk: "low" } }),
    )
    const search = permissionCardModel(
      request({ action: "websearch", resources: ["OpenBots permission UI"], save: ["*"], metadata: { risk: "low" } }),
    )

    expect(skill.category).toBe("skill")
    expect(detailValue(skill, "session.permission.card.label.skill")).toBe("frontend-design")
    expect(skill.allowAlways).toBe(true)
    expect(subagent.category).toBe("subagent")
    expect(detailValue(subagent, "session.permission.card.label.agent")).toBe("reviewer")
    expect(search.category).toBe("network")
    expect(detailValue(search, "session.permission.card.label.target")).toBe("OpenBots permission UI")
    expect(detailValue(search, "session.permission.card.label.operation")).toBeUndefined()
    expect(
      search.details.find((detail) => detail.labelKey === "session.permission.card.label.operation")?.valueKey,
    ).toBe("session.permission.card.operation.search")
  })

  test("database, cloud and container shell commands are distinguished", () => {
    const database = permissionCardModel(
      request({
        resources: ['psql -c "DROP TABLE users"'],
        metadata: { command: 'psql -c "DROP TABLE users"', critical: ["database_change"], risk: "high" },
      }),
    )
    const cloud = permissionCardModel(
      request({ resources: ["aws s3 rm s3://bucket/key"], metadata: { command: "aws s3 rm s3://bucket/key", risk: "high" } }),
    )
    const container = permissionCardModel(
      request({ resources: ["kubectl delete deployment api"], metadata: { command: "kubectl delete deployment api", risk: "high" } }),
    )

    expect(database.category).toBe("database")
    expect(database.warningKey).toBe("session.permission.inline.warning.database_change")
    expect(cloud.category).toBe("cloud")
    expect(cloud.warningKey).toBe("session.permission.card.warning.cloud")
    expect(container.category).toBe("container")
    expect(container.warningKey).toBe("session.permission.card.warning.container")
  })

  test("security changes and unrecognised tools still render useful cards", () => {
    const security = permissionCardModel(
      request({
        action: "security.update",
        resources: ["project-policy"],
        metadata: { critical: ["security_credential_change"], risk: "high" },
      }),
    )
    const generic = permissionCardModel(
      request({ action: "custom_tool", resources: ["target-a", "target-b"], metadata: { risk: "low" } }),
      {},
      { project: "OpenBots" },
    )

    expect(security.category).toBe("security")
    expect(security.warningKey).toBe("session.permission.inline.warning.security_credential_change")
    expect(generic.category).toBe("generic")
    expect(generic.titleKey).toBe("session.permission.card.title.generic")
    expect(detailValue(generic, "session.permission.card.label.scope")).toBe("target-a, target-b")
  })

  test("reading a credential path is an environment request, not a plain read", () => {
    const model = permissionCardModel(
      request({ action: "read", resources: ["D:/app/proj/openbots/.env"], metadata: { risk: "high" } }),
      { path: ".env" },
    )

    expect(model.category).toBe("environment")
    expect(model.warningKey).toBe("session.permission.card.warning.environment")
  })

  test("a standing approval needs a save pattern and a low or medium risk", () => {
    const low = permissionCardModel(
      request({ action: "webfetch", resources: ["https://example.com"], save: ["*"], metadata: { risk: "low" } }),
    )
    const medium = permissionCardModel(
      request({ action: "webfetch", resources: ["https://example.com"], save: ["*"], metadata: { risk: "medium" } }),
    )
    const high = permissionCardModel(
      request({ action: "webfetch", resources: ["https://example.com"], save: ["*"], metadata: { risk: "high" } }),
    )
    const missing = permissionCardModel(
      request({ action: "webfetch", resources: ["https://example.com"], save: ["*"] }),
    )
    const noSave = permissionCardModel(
      request({ action: "webfetch", resources: ["https://example.com"], metadata: { risk: "low" } }),
    )

    expect(low.allowAlways).toBe(true)
    expect(medium.allowAlways).toBe(true)
    expect(high.allowAlways).toBe(false)
    expect(missing.allowAlways).toBe(false)
    expect(noSave.allowAlways).toBe(false)
  })

  test("commands, URLs and summaries redact credentials before display", () => {
    const model = permissionCardModel(
      request({
        resources: ["curl https://user:pass@example.com/report?token=abc123"],
        metadata: {
          command:
            "curl --password hunter2 -H 'Authorization: Bearer abc.def.ghi' 'https://user:pass@example.com/report?token=abc123'",
          summary: ["API_KEY=super-secret", "Keep this line"],
          risk: "low",
        },
      }),
    )

    const command = detailValue(model, "session.permission.card.label.command") ?? ""

    expect(command).toContain("[redacted]")
    expect(command).not.toContain("hunter2")
    expect(command).not.toContain("abc.def.ghi")
    expect(command).not.toContain("user:pass")
    expect(command).not.toContain("abc123")
    expect(model.notes).toContain("API_KEY=[redacted]")
    expect(model.notes).toContain("Keep this line")
  })

  test("long commands remain complete and are marked as monospace", () => {
    const command = `rm -rf ${Array.from({ length: 30 }, (_, index) => `./packages/example-${index}`).join(" ")}`
    const model = permissionCardModel(
      request({ metadata: { command, critical: ["bulk_delete"], risk: "high" } }),
    )
    const detail = model.details.find((item) => item.code === true)

    expect(detail?.value).toBe(command)
  })
})

describe("redactSensitiveText", () => {
  test("redacts common secret forms but leaves ordinary text alone", () => {
    expect(redactSensitiveText("PASSWORD=hunter2 npm test")).toBe("PASSWORD=[redacted] npm test")
    expect(redactSensitiveText("--token abc123 --verbose")).toBe("--token [redacted] --verbose")
    expect(redactSensitiveText("Bearer abc.def.ghi")).toBe("Bearer [redacted]")
    expect(redactSensitiveText("https://user:pass@example.com/a?token=abc&x=1")).toBe(
      "https://user:[redacted]@example.com/a?token=[redacted]&x=1",
    )
    expect(redactSensitiveText("echo build complete")).toBe("echo build complete")
  })
})
