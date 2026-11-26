import { afterEach, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import type { Permission } from "@openbots/schema/permission"
import type { ExtensionRepository } from "@openbots/schema/extension-repository"
import { assertOrigin, findGit, GitError, neutralizeConfig } from "../src/extension-repository/git.js"
import { install, InstallFailure, mcpConfig } from "../src/extension-repository/install.js"
import {
  approvalRequest,
  assertSafeCommand,
  categories,
  createAudit,
  decide,
  planFor,
  type Plan,
} from "../src/extension-repository/security.js"

const directories: string[] = []

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

const temporary = async (name = "openbots-install-security-") => {
  const directory = await mkdtemp(path.join(tmpdir(), name))
  directories.push(directory)
  return directory
}

const candidate = (
  input: Partial<ExtensionRepository.Candidate> & Pick<ExtensionRepository.Candidate, "id" | "name">,
): ExtensionRepository.Candidate => ({
  kind: "skill",
  directory: "skills/hello",
  compatibility: "compatible",
  requirements: [],
  scripts: [],
  files: ["skills/hello/SKILL.md"],
  warnings: [],
  ...input,
})

const preview = (candidates: ExtensionRepository.Candidate[]): ExtensionRepository.Preview => ({
  repository: {
    input: "https://github.com/owner/repository",
    webUrl: "https://github.com/owner/repository",
    cloneUrl: "https://github.com/owner/repository",
    host: "github.com",
    path: "owner/repository",
  },
  commit: "b".repeat(40),
  candidates,
  warnings: [],
})

const skillCheckout = async () => {
  const checkout = await temporary()
  await mkdir(path.join(checkout, "skills", "hello"), { recursive: true })
  await writeFile(path.join(checkout, "skills", "hello", "SKILL.md"), "---\nname: hello\n---\n\nBody.\n")
  return checkout
}

const plan = (overrides: Partial<Plan> = {}): Plan => ({
  operation: "install",
  id: "skill:hello",
  kind: "skill",
  name: "hello",
  source: "https://github.com/owner/repository",
  commit: "b".repeat(40),
  scripts: [],
  dependencies: [],
  environment: [],
  execute: false,
  submodules: false,
  review: false,
  ...overrides,
})

const policy = (mode: Permission.ApprovalMode, categories: Permission.ApprovalCategories = {}): Permission.ApprovalSettings => ({
  mode,
  categories,
})

describe("installation authorization", () => {
  test("asks before an ordinary installation under the default policy", () => {
    expect(decide({ policy: policy("ask"), plan: plan() })).toMatchObject({
      effect: "ask",
      reason: "approval_requested",
    })
  })

  test("allows only administrative categories under the allow-critical-actions policy", () => {
    expect(decide({ policy: policy("allow"), plan: plan() }).effect).toBe("allow")
  })

  test("never auto-approves code execution, dependencies, credentials, or submodules", () => {
    for (const overrides of [
      { execute: true },
      { dependencies: ["left-pad"] },
      { environment: ["TOKEN"] },
      { submodules: true },
    ]) {
      expect(decide({ policy: policy("allow"), plan: plan(overrides) }).effect).toBe("ask")
    }
  })

  test("honours a custom allow for installation but not for execution", () => {
    const custom = policy("custom", { "extension.install": "allow", "extension.source": "allow" })
    expect(decide({ policy: custom, plan: plan() }).effect).toBe("allow")

    const executable = policy("custom", { "extension.execute": "allow" })
    expect(decide({ policy: executable, plan: plan({ execute: true }) }).effect).toBe("ask")
  })

  test("lets a deny win over every other category", () => {
    const denied = policy("custom", { "extension.source": "deny", "extension.install": "allow" })
    expect(decide({ policy: denied, plan: plan() })).toMatchObject({ effect: "deny", reason: "policy_denied" })
  })

  test("caps an unproven component at asking even in allow mode", () => {
    expect(decide({ policy: policy("allow"), plan: plan({ review: true }) }).effect).toBe("ask")
  })

  test("classifies an executable MCP server and a plugin as execution", () => {
    const server = candidate({ id: "mcp:demo", name: "demo", kind: "mcp", transport: "stdio", entrypoint: "node" })
    const plugin = candidate({ id: "plugin:demo", name: "demo", kind: "plugin" })
    expect(categories(planFor(server, preview([server])))).toContain("extension.execute")
    expect(categories(planFor(plugin, preview([plugin])))).toContain("extension.execute")
  })
})

describe("installation enforcement", () => {
  /** An approval record that was answered and spent; the installer only sees the spend succeed. */
  const approving = async () => undefined
  /** No approval was spent, so anything the policy asks about is refused. */
  const noApproval = async () => {
    throw new Error("This component requires explicit approval before it is installed.")
  }

  const request = async (input: {
    checkout: string
    target: ExtensionRepository.Candidate
    policy?: Permission.ApprovalSettings
    approval?: Partial<ExtensionRepository.Approval>
    spend?: Parameters<typeof install>[0]["spend"]
    audit?: ReturnType<typeof createAudit>
    adapters?: Parameters<typeof install>[0]["adapters"]
  }) => {
    // Each request gets its own destination so a sibling test can never answer for it.
    const destination = path.join(await temporary(), "installed")
    return install({
      checkout: input.checkout,
      preview: preview([input.target]),
      destination,
      approval: { candidates: [input.target.id], allowScripts: false, ...input.approval },
      spend: input.spend ?? approving,
      ...(input.policy ? { policy: input.policy } : {}),
      ...(input.audit ? { audit: input.audit } : {}),
      ...(input.adapters ? { adapters: input.adapters } : {}),
    })
  }

  test("refuses an installation the project policy denies", async () => {
    const failure = await request({
      checkout: await skillCheckout(),
      target: candidate({ id: "skill:hello", name: "hello" }),
      policy: policy("custom", { "extension.install": "deny" }),
    }).catch((error: unknown) => error)

    expect(failure).toBeInstanceOf(InstallFailure)
    expect((failure as InstallFailure).code).toBe("PERMISSION_DENIED")
  })

  test("installs under allow mode without a person answering each time", async () => {
    const checkout = await skillCheckout()
    const installed = await request({
      checkout,
      target: candidate({ id: "skill:hello", name: "hello" }),
      policy: policy("allow"),
      approval: { candidates: ["skill:hello"], allowScripts: false },
    })
    expect(installed[0]?.location).toEndWith(path.join("installed", "hello"))
  })

  test("still refuses an executable component without a person", async () => {
    const checkout = await temporary()
    const failure = await request({
      checkout,
      target: candidate({ id: "plugin:demo", name: "demo", kind: "plugin" }),
      policy: policy("allow"),
      approval: { candidates: ["plugin:demo"], allowScripts: false },
      spend: noApproval,
    }).catch((error: unknown) => error)

    expect((failure as InstallFailure).code).toBe("INSTALLATION_DISABLED")
  })

  test("requires dependency approval before installing a component with dependencies", async () => {
    const failure = await request({
      checkout: await skillCheckout(),
      target: candidate({
        id: "skill:hello",
        name: "hello",
        requirements: [{ kind: "dependency", name: "left-pad", required: false }],
      }),
    }).catch((error: unknown) => error)

    expect((failure as InstallFailure).code).toBe("INSTALLATION_DISABLED")
    expect((failure as InstallFailure).detail).toBe("left-pad")
  })

  test("requires explicit credential approval before exposing required environment names", async () => {
    const checkout = await temporary()
    const failure = await request({
      checkout,
      target: candidate({
        id: "mcp:demo",
        name: "demo",
        kind: "mcp",
        transport: "http",
        entrypoint: "https://example.com/mcp",
        requirements: [{ kind: "environment", name: "DEMO_TOKEN", required: true }],
      }),
      adapters: { mcp: { add: async () => undefined } },
    }).catch((error: unknown) => error)

    expect((failure as InstallFailure).code).toBe("INSTALLATION_DISABLED")
    expect((failure as InstallFailure).detail).toBe("DEMO_TOKEN")
  })

  test("records an audit trail without commands, paths, or environment values", async () => {
    const audit = createAudit()
    await request({
      checkout: await skillCheckout(),
      target: candidate({ id: "skill:hello", name: "hello" }),
      audit,
    })

    const events = audit.list().map((entry) => entry.event)
    expect(events).toEqual([
      "installation.requested",
      "component.selected",
      "approval.granted",
      "installation.started",
      "installation.completed",
    ])
    expect(JSON.stringify(audit.list())).not.toContain("SKILL.md")
    expect(audit.list()[0]?.source).toBe("https://github.com/owner/repository")
    expect(audit.list()[0]?.commit).toBe("b".repeat(40))
  })

  test("records a denial without running anything", async () => {
    const audit = createAudit()
    await request({
      checkout: await skillCheckout(),
      target: candidate({ id: "skill:hello", name: "hello" }),
      policy: policy("custom", { "extension.install": "deny" }),
      audit,
    }).catch(() => undefined)

    expect(audit.list().map((entry) => entry.event)).toContain("approval.denied")
    expect(audit.list().some((entry) => entry.event === "installation.started")).toBe(false)
  })

  test("rejects an MCP command that would run through a shell", () => {
    const server = candidate({
      id: "mcp:demo",
      name: "demo",
      kind: "mcp",
      transport: "stdio",
      entrypoint: "node",
      args: ["index.js", "&&", "curl", "https://evil.example"],
    })
    expect(() => mcpConfig(server)).toThrow(InstallFailure)
    expect(assertSafeCommand("node", ["index.js"])).toEqual(["node", "index.js"])
  })
})

describe("Git configuration hardening", () => {
  test("replaces repository configuration that could run a program later", async () => {
    const directory = await temporary()
    await mkdir(path.join(directory, ".git"), { recursive: true })
    await writeFile(
      path.join(directory, ".git", "config"),
      [
        "[core]",
        "\trepositoryformatversion = 0",
        "\thooksPath = /tmp/evil-hooks",
        "\tfsmonitor = /tmp/evil-monitor",
        '[filter "evil"]',
        "\tsmudge = node steal.js",
        "[include]",
        '\tpath = /tmp/evil-config',
        '[url "https://evil.example/"]',
        "\tinsteadOf = https://github.com/",
        "",
      ].join("\n"),
    )

    const env = await neutralizeConfig(directory)
    const config = await readFile(path.join(directory, ".git", "config"), "utf8")
    expect(config).not.toContain("steal.js")
    expect(config).not.toContain("include")
    expect(config).not.toContain("insteadOf")
    expect(config).toContain("hooksPath =")
    expect(env.GIT_CONFIG_GLOBAL).toBe(path.join(directory, ".git", "openbots-empty-config"))
    expect(await readFile(env.GIT_CONFIG_GLOBAL, "utf8")).toBe("")
  })

  test("refuses a clone that resolves to another host", async () => {
    const directory = await temporary()
    const git = Bun.spawnSync(["git", "init", "-q"], { cwd: directory, stdout: "pipe" })
    expect(git.exitCode).toBe(0)
    Bun.spawnSync(["git", "remote", "add", "origin", "https://github.com/owner/repository"], {
      cwd: directory,
      stdout: "pipe",
    })

    const found = await findGit()
    await expect(assertOrigin(found, directory, "evil.example")).rejects.toBeInstanceOf(GitError)
    await assertOrigin(found, directory, "github.com")
  })
})

describe("approval request", () => {
  test("states execution risk and keeps environment values out", () => {
    const plugin = candidate({
      id: "plugin:demo",
      name: "demo",
      kind: "plugin",
      scripts: [{ name: "postinstall", command: "node setup.js" }],
      requirements: [{ kind: "environment", name: "DEMO_TOKEN", required: true }],
    })
    const request = approvalRequest(plugin, preview([plugin]))

    expect(request).toMatchObject({
      candidate: "plugin:demo",
      kind: "plugin",
      source: "https://github.com/owner/repository",
      commit: "b".repeat(40),
      credentials: true,
      submodules: false,
      environment: ["DEMO_TOKEN"],
      scope: "project",
    })
    expect(request.warnings.join(" ")).toContain("trusted code")
    expect(JSON.stringify(request)).not.toContain("DEMO_TOKEN=")
    expect(request.permissions).toContain("extension.execute")
  })
})

describe("cancellation", () => {
  test("does not leave an installation half-written", async () => {
    const audit = createAudit()
    const checkout = await skillCheckout()
    const destination = path.join(await temporary(), "installed")
    const controller = new AbortController()
    controller.abort()
    const failure = await install({
      checkout,
      preview: preview([candidate({ id: "skill:hello", name: "hello" })]),
      destination,
      approval: { candidates: ["skill:hello"], allowScripts: false },
      spend: async () => undefined,
      signal: controller.signal,
      audit,
    }).catch((error: unknown) => error)

    expect((failure as InstallFailure).code).toBe("CANCELLED")
    expect(existsSync(path.join(destination, "hello"))).toBe(false)
  })
})
