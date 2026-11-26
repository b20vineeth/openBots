import { afterEach, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import type { ExtensionRepository } from "@openbots/schema/extension-repository"
import { detectComponents } from "../src/extension-repository/detect.js"
import { classify, clone, findGit, GitError, inspectTree, runGit } from "../src/extension-repository/git.js"
import { ExtensionFailure, inspectRepository } from "../src/extension-repository/inspect.js"
import { install, InstallFailure, mcpConfig, pluginSpec } from "../src/extension-repository/install.js"
import { parseSource } from "../src/extension-repository/source.js"

const directories: string[] = []

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

const temporary = async (name = "openbots-extension-test-") => {
  const directory = await mkdtemp(path.join(tmpdir(), name))
  directories.push(directory)
  return directory
}

const git = async (cwd: string, ...args: string[]) => {
  const result = Bun.spawnSync(["git", "-c", "user.email=test@example.com", "-c", "user.name=Test", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  })
  if (result.exitCode !== 0) throw new Error(`${args.join(" ")}: ${result.stderr.toString()}`)
  return result.stdout.toString().trim()
}

/** A local repository with one commit, so acquisition runs the real Git binary without a network. */
const repository = async (files: Record<string, string>) => {
  const directory = await temporary("openbots-extension-repo-")
  const work = path.join(directory, "work")
  await mkdir(work, { recursive: true })
  await git(work, "init", "-q", "-b", "main")
  await write(work, files)
  await git(work, "add", "-A")
  await git(work, "commit", "-q", "-m", "initial")
  return { directory: work, commit: await git(work, "rev-parse", "HEAD") }
}

const write = async (root: string, files: Record<string, string>) => {
  for (const [file, content] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true })
    await writeFile(path.join(root, file), content)
  }
}

const skill = async (name: string, description = "A test skill") =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\nUse this skill.\n`

const candidate = (input: Partial<ExtensionRepository.Candidate> & Pick<ExtensionRepository.Candidate, "id" | "name">) => {
  return {
    kind: "skill",
    directory: "skills/hello",
    compatibility: "compatible",
    requirements: [],
    scripts: [],
    files: ["skills/hello/SKILL.md"],
    warnings: [],
    ...input,
  } satisfies ExtensionRepository.Candidate
}

const preview = (candidates: ExtensionRepository.Candidate[], cloneUrl = "https://github.com/owner/repository") =>
  ({
    repository: {
      input: cloneUrl,
      webUrl: cloneUrl,
      cloneUrl,
      host: "github.com",
      path: "owner/repository",
    },
    commit: "a".repeat(40),
    candidates,
    warnings: [],
  }) satisfies ExtensionRepository.Preview

describe("repository URLs", () => {
  test("parses a GitHub HTTPS URL", () => {
    const parsed = parseSource("https://github.com/owner/repository")
    expect(parsed.ok && parsed.source).toMatchObject({
      host: "github.com",
      path: "owner/repository",
      webUrl: "https://github.com/owner/repository",
      cloneUrl: "https://github.com/owner/repository",
    })
  })

  test("keeps a .git suffix without appending one blindly", () => {
    const parsed = parseSource("https://github.com/owner/repository.git")
    expect(parsed.ok && parsed.source.path).toBe("owner/repository")
    expect(parsed.ok && parsed.source.cloneUrl).toBe("https://github.com/owner/repository.git")

    const selfHosted = parseSource("https://git.example.com/team/project")
    expect(selfHosted.ok && selfHosted.source.cloneUrl).toBe("https://git.example.com/team/project")
  })

  test("parses a GitLab repository with subgroups and a tree path", () => {
    const parsed = parseSource("https://gitlab.com/group/subgroup/repository/-/tree/main/skills/example")
    expect(parsed.ok && parsed.source).toMatchObject({
      host: "gitlab.com",
      path: "group/subgroup/repository",
      cloneUrl: "https://gitlab.com/group/subgroup/repository",
    })
    expect(parsed.ok && parsed.source.reference).toEqual({ type: "branch", value: "main" })
    expect(parsed.ok && parsed.source.subdirectory).toBe("skills/example")
  })

  test("parses a Bitbucket source path", () => {
    const parsed = parseSource("https://bitbucket.org/team/repository/src/develop/plugins/example")
    expect(parsed.ok && parsed.source.path).toBe("team/repository")
    expect(parsed.ok && parsed.source.reference).toEqual({ type: "branch", value: "develop" })
    expect(parsed.ok && parsed.source.subdirectory).toBe("plugins/example")
  })

  test("selects a branch, tag, or commit explicitly", () => {
    for (const type of ["branch", "tag", "commit"] as const) {
      const value = type === "commit" ? "0123456789abcdef0123456789abcdef01234567" : "release"
      const parsed = parseSource("https://github.com/owner/repository", { reference: { type, value } })
      expect(parsed.ok && parsed.source.reference).toEqual({ type, value })
    }
  })

  test("rejects a branch that could be read as a Git option", () => {
    const parsed = parseSource("https://github.com/owner/repository", { reference: { type: "branch", value: "--upload-pack" } })
    expect(parsed.ok).toBe(false)
    expect(parsed.ok ? "" : parsed.code).toBe("UNSUPPORTED_REFERENCE")
  })

  test("rejects a subdirectory that escapes the repository", () => {
    for (const subdirectory of ["../etc", "/etc", "skills/../../etc", "skills\\example"]) {
      const parsed = parseSource("https://github.com/owner/repository", { subdirectory })
      expect(parsed.ok ? "" : parsed.code).toBe("INVALID_SUBDIRECTORY")
    }
  })

  test("asks for an explicit reference instead of guessing a self-hosted path", () => {
    const parsed = parseSource("https://git.example.com/team/repository/tree/main")
    expect(parsed.ok).toBe(false)
    expect(parsed.ok ? "" : parsed.code).toBe("UNSUPPORTED_REFERENCE")
  })

  test("rejects loopback targets, credentials in the URL, and plain HTTP", () => {
    expect(parseSource("https://localhost:3000/owner/repository").ok).toBe(false)
    expect(parseSource("https://127.0.0.1/owner/repository").ok).toBe(false)
    expect(parseSource("https://user:secret@github.com/owner/repository").ok).toBe(false)
    expect(parseSource("http://github.com/owner/repository").ok).toBe(false)
  })

  test("accepts an SSH repository reference", () => {
    const parsed = parseSource("git@github.com:owner/repository.git")
    expect(parsed.ok && parsed.source).toMatchObject({ host: "github.com", path: "owner/repository" })
    expect(parsed.ok && parsed.source.cloneUrl).toBe("git@github.com:owner/repository.git")
  })
})

describe("Git discovery and acquisition", () => {
  test("reports a missing Git executable", async () => {
    const failure = await findGit({ executable: path.join(await temporary(), "not-git") }).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(GitError)
    expect((failure as GitError).code).toBe("GIT_UNAVAILABLE")
  })

  test("kills a Git command that outlives its timeout", async () => {
    const failure = await runGit({
      executable: process.execPath,
      args: ["-e", "setTimeout(() => {}, 5000)"],
      timeoutMs: 200,
    }).catch((error: unknown) => error)
    expect((failure as GitError).code).toBe("CLONE_TIMEOUT")
  })

  test("cancels a running Git command", async () => {
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 50)
    const failure = await runGit({
      executable: process.execPath,
      args: ["-e", "setTimeout(() => {}, 5000)"],
      signal: controller.signal,
      timeoutMs: 10_000,
    }).catch((error: unknown) => error)
    expect((failure as GitError).code).toBe("CANCELLED")
  })

  test("clones a branch, a tag, and a commit", async () => {
    const repo = await repository({ "SKILL.md": await skill("hello"), "README.md": "readme" })
    await git(repo.directory, "checkout", "-q", "-b", "feature")
    await write(repo.directory, { "feature.txt": "feature" })
    await git(repo.directory, "add", "-A")
    await git(repo.directory, "commit", "-q", "-m", "feature")
    await git(repo.directory, "tag", "v1")
    await git(repo.directory, "checkout", "-q", "main")

    const found = await findGit()
    const url = pathToFileURL(repo.directory).href
    const branch = await temporary()
    const tag = await temporary()
    const pinned = await temporary()

    await clone({ git: found, url, directory: branch, reference: { type: "branch", value: "feature" } })
    expect((await inspectTree(branch)).files).toContain("feature.txt")

    await clone({ git: found, url, directory: tag, reference: { type: "tag", value: "v1" } })
    expect((await inspectTree(tag)).files).toContain("feature.txt")

    await clone({ git: found, url, directory: pinned, reference: { type: "commit", value: repo.commit } })
    const head = Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd: pinned, stdout: "pipe" }).stdout.toString().trim()
    expect(head).toBe(repo.commit)
  })

  test("rejects a checkout that declares submodules", async () => {
    const directory = await temporary()
    await write(directory, { ".gitmodules": '[submodule "x"]\n\tpath = x\n\turl = https://example.com/x.git' })
    const failure = await inspectTree(directory).catch((error: unknown) => error)
    expect((failure as GitError).code).toBe("SUBMODULES_NOT_ALLOWED")
  })

  test("rejects a checkout that exceeds its size limit", async () => {
    const directory = await temporary()
    await write(directory, { "large.txt": "x".repeat(4096) })
    const failure = await inspectTree(directory, { maxBytes: 64 }).catch((error: unknown) => error)
    expect((failure as GitError).code).toBe("REPOSITORY_TOO_LARGE")
  })

  test("rejects a symlink that leaves the checkout", async () => {
    const directory = await temporary()
    const outside = await temporary()
    await write(outside, { "secret.txt": "secret" })
    try {
      await symlink(path.join(outside, "secret.txt"), path.join(directory, "link.txt"))
    } catch {
      // Creating symlinks on Windows needs a developer-mode privilege; the platform matrix covers it elsewhere.
      return
    }
    const failure = await inspectTree(directory).catch((error: unknown) => error)
    expect((failure as GitError).code).toBe("INVALID_SYMLINK")
  })
})

describe("component detection", () => {
  test("returns every skill in a monorepository plus a plugin and an MCP server", async () => {
    const root = await temporary()
    const files = [
      "skills/alpha/SKILL.md",
      "skills/alpha/scripts/run.sh",
      "skills/team/beta/SKILL.md",
      "plugins/example/package.json",
      "plugins/example/index.js",
      "servers/example/package.json",
    ]
    await write(root, {
      "skills/alpha/SKILL.md": await skill("alpha"),
      "skills/alpha/scripts/run.sh": "#!/bin/sh\n",
      "skills/team/beta/SKILL.md": await skill("beta"),
      "plugins/example/package.json": JSON.stringify({
        name: "example-plugin",
        description: "An example plugin",
        openbots: { api: "1", entry: "index.js" },
      }),
      "plugins/example/index.js": "export default {}",
      "servers/example/package.json": JSON.stringify({
        name: "example-server",
        mcp: { command: "node", args: ["index.js"], env: { EXAMPLE_TOKEN: "" } },
      }),
    })

    const detected = await detectComponents({ root, files })
    const skills = detected.candidates.filter((item) => item.kind === "skill")
    expect(skills.map((item) => item.name).toSorted()).toEqual(["alpha", "beta"])
    expect(skills[0]?.files).toContain("skills/alpha/scripts/run.sh")

    const plugin = detected.candidates.find((item) => item.kind === "plugin")
    expect(plugin).toMatchObject({ name: "example-plugin", compatibility: "compatible", entrypoint: "plugins/example/index.js" })

    const mcp = detected.candidates.find((item) => item.kind === "mcp")
    expect(mcp).toMatchObject({ name: "example-server", transport: "stdio", entrypoint: "node", args: ["index.js"] })
    expect(mcp?.requirements).toContainEqual(expect.objectContaining({ kind: "environment", name: "EXAMPLE_TOKEN" }))
  })

  test("does not treat an ordinary Node package as a plugin", async () => {
    const root = await temporary()
    await write(root, { "package.json": JSON.stringify({ name: "utility", main: "index.js" }) })
    const detected = await detectComponents({ root, files: ["package.json"] })
    expect(detected.candidates).toEqual([])
  })

  test("marks a skill without frontmatter as needing review", async () => {
    const root = await temporary()
    await write(root, { "skills/plain/SKILL.md": "no frontmatter here" })
    const detected = await detectComponents({ root, files: ["skills/plain/SKILL.md"] })
    expect(detected.candidates[0]).toMatchObject({ name: "plain", compatibility: "needs-review" })
  })

  test("flags a plugin whose API version this application does not support", async () => {
    const root = await temporary()
    await write(root, {
      "package.json": JSON.stringify({ name: "future", openbots: { api: "9", entry: "index.js" } }),
      "index.js": "export default {}",
    })
    const detected = await detectComponents({ root, files: ["package.json", "index.js"] })
    expect(detected.candidates[0]).toMatchObject({ compatibility: "unsupported" })
  })

  test("reports plugin lifecycle scripts instead of running them", async () => {
    const root = await temporary()
    await write(root, {
      "package.json": JSON.stringify({
        name: "scripted",
        openbots: { api: "1", entry: "index.js" },
        scripts: { postinstall: "node setup.js" },
      }),
      "index.js": "export default {}",
    })
    const detected = await detectComponents({ root, files: ["package.json", "index.js"] })
    expect(detected.candidates[0]?.scripts).toEqual([{ name: "postinstall", command: "node setup.js" }])
  })
})

describe("Git failure classification", () => {
  test("recognizes an authentication failure without echoing a credential", () => {
    const error = classify("fatal: Authentication failed for 'https://ghp_secretsecretsecret@github.com/owner/repository'", "")
    expect(error.code).toBe("AUTHENTICATION_REQUIRED")
    expect(error.detail).not.toContain("ghp_secretsecretsecret")
  })

  test("recognizes a repository the account cannot see", () => {
    expect(classify("remote: Repository not found.", "").code).toBe("REPOSITORY_NOT_FOUND")
  })
})

describe("inspectRepository", () => {
  test("inspects a local fixture end to end and removes its checkout", async () => {
    const repo = await repository({
      "skills/hello/SKILL.md": await skill("hello"),
      "skills/hello/reference.md": "reference",
      "plugins/demo/package.json": JSON.stringify({ name: "demo", openbots: { api: "1", entry: "index.js" } }),
      "plugins/demo/index.js": "export default {}",
    })
    const phases: string[] = []
    const result = await inspectRepository(pathToFileURL(repo.directory).href, {
      allowLocalNetwork: true,
      keepCheckout: true,
      onProgress: (event) => phases.push(event.phase),
    })

    expect(result.preview.commit).toBe(repo.commit)
    expect(result.preview.candidates.map((item) => item.kind).toSorted()).toEqual(["plugin", "skill"])
    expect(phases).toContain("cloning")
    expect(phases.at(-1)).toBe("completed")
    expect(existsSync(result.checkout!)).toBe(true)

    await result.cleanup()
    expect(existsSync(result.checkout!)).toBe(false)
  })

  test("reports a repository without compatible components", async () => {
    const repo = await repository({ "README.md": "nothing to install" })
    const failure = await inspectRepository(pathToFileURL(repo.directory).href, { allowLocalNetwork: true }).catch(
      (error: unknown) => error,
    )
    expect(failure).toBeInstanceOf(ExtensionFailure)
    expect((failure as ExtensionFailure).code).toBe("NO_COMPATIBLE_COMPONENTS")
  })

  test("enforces the repository size limit", async () => {
    const repo = await repository({ "SKILL.md": await skill("large"), "notes.md": "x".repeat(4096) })
    const failure = await inspectRepository(pathToFileURL(repo.directory).href, {
      allowLocalNetwork: true,
      maxBytes: 128,
    }).catch((error: unknown) => error)
    expect((failure as ExtensionFailure).code).toBe("REPOSITORY_TOO_LARGE")
  })

  test("stops before cloning when the request is already cancelled", async () => {
    const controller = new AbortController()
    controller.abort()
    const failure = await inspectRepository("https://github.com/owner/repository", { signal: controller.signal }).catch(
      (error: unknown) => error,
    )
    expect((failure as ExtensionFailure).code).toBe("CANCELLED")
  })

  test("refuses a local repository unless the caller opts in", async () => {
    const repo = await repository({ "SKILL.md": await skill("hello") })
    const failure = await inspectRepository(pathToFileURL(repo.directory).href).catch((error: unknown) => error)
    expect((failure as ExtensionFailure).code).toBe("LOCAL_NETWORK_TARGET")
  })
})

describe("installation", () => {
  /** A spent approval record: the installer receives no approving identity of its own. */
  const approving = async () => undefined

  const skillFiles = async () => {
    const checkout = await temporary()
    await write(checkout, { "skills/hello/SKILL.md": await skill("hello"), "skills/hello/reference.md": "reference" })
    return checkout
  }

  test("copies an approved skill into its managed directory", async () => {
    const checkout = await skillFiles()
    const target = candidate({ id: "skill:hello", name: "hello", files: ["skills/hello/SKILL.md", "skills/hello/reference.md"] })
    const destination = await temporary()
    const installed = await install({
      checkout,
      preview: preview([target]),
      destination,
      approval: { candidates: [target.id], allowScripts: false },
      spend: approving,
    })

    expect(installed).toEqual([{ id: target.id, kind: "skill", name: "hello", location: path.join(destination, "hello") }])
    expect(await readFile(path.join(destination, "hello", "reference.md"), "utf8")).toBe("reference")
  })

  test("rolls back a partially copied installation", async () => {
    const checkout = await skillFiles()
    const target = candidate({
      id: "skill:hello",
      name: "hello",
      files: ["skills/hello/SKILL.md", "skills/hello/missing.md"],
    })
    const destination = await temporary()
    const failure = await install({
      checkout,
      preview: preview([target]),
      destination,
      approval: { candidates: [target.id], allowScripts: false },
      spend: approving,
    }).catch((error: unknown) => error)

    expect(failure).toBeInstanceOf(InstallFailure)
    expect((failure as InstallFailure).code).toBe("INSTALLATION_FAILED")
    expect(existsSync(path.join(destination, "hello"))).toBe(false)
    expect(existsSync(path.join(destination, ".staging-" + process.pid))).toBe(false)
  })

  test("rejects a component file that escapes its directory", async () => {
    const checkout = await skillFiles()
    const target = candidate({ id: "skill:hello", name: "hello", files: ["../outside.md"] })
    const failure = await install({
      checkout,
      preview: preview([target]),
      destination: await temporary(),
      approval: { candidates: [target.id], allowScripts: false },
      spend: approving,
    }).catch((error: unknown) => error)
    expect((failure as InstallFailure).code).toBe("PATH_TRAVERSAL")
  })

  test("refuses when no approval record can be spent", async () => {
    const destination = await temporary()
    const failure = await install({
      checkout: await skillFiles(),
      preview: preview([candidate({ id: "skill:hello", name: "hello" })]),
      destination,
      approval: { candidates: ["skill:hello"], allowScripts: false },
      spend: async () => {
        throw new Error("This approval was already used.")
      },
    }).catch((error: unknown) => error)
    expect((failure as InstallFailure).code).toBe("INSTALLATION_DISABLED")
    expect((failure as InstallFailure).message).toBe("This approval was already used.")
    expect(existsSync(path.join(destination, "hello"))).toBe(false)
  })

  test("refuses install-time scripts until they are approved", async () => {
    const target = candidate({
      id: "plugin:demo",
      kind: "plugin",
      name: "demo",
      scripts: [{ name: "postinstall", command: "node setup.js" }],
    })
    const failure = await install({
      checkout: await skillFiles(),
      preview: preview([target]),
      destination: await temporary(),
      approval: { candidates: [target.id], allowScripts: false },
      spend: approving,
    }).catch((error: unknown) => error)
    expect((failure as InstallFailure).code).toBe("INSTALLATION_DISABLED")
  })

  test("registers an approved MCP server through the supplied writer", async () => {
    const added: { name: string; config: unknown }[] = []
    const target = candidate({
      id: "mcp:demo",
      kind: "mcp",
      name: "demo",
      transport: "stdio",
      entrypoint: "node",
      args: ["index.js"],
    })
    const installed = await install({
      checkout: await temporary(),
      preview: preview([target]),
      destination: await temporary(),
      approval: { candidates: [target.id], allowScripts: false },
      spend: approving,
      adapters: { mcp: { add: async (name, config) => void added.push({ name, config }) } },
    })

    expect(added).toEqual([{ name: "demo", config: { type: "local", command: ["node", "index.js"] } }])
    expect(mcpConfig(target)).toEqual({ type: "local", command: ["node", "index.js"] })
    expect(installed[0]?.location).toBe("mcp:demo")
  })

  test("pins an approved plugin to the inspected commit", async () => {
    const specs: string[] = []
    const target = candidate({ id: "plugin:demo", kind: "plugin", name: "demo" })
    const inspected = preview([target])
    await install({
      checkout: await temporary(),
      preview: inspected,
      destination: await temporary(),
      approval: { candidates: [target.id], allowScripts: false },
      spend: approving,
      adapters: { plugin: { add: async (spec) => void specs.push(spec) } },
    })

    expect(specs).toEqual([`git+https://github.com/owner/repository#${inspected.commit}`])
    expect(pluginSpec(inspected)).toBe(specs[0])
  })

  test("serializes concurrent installations of the same skill", async () => {
    const checkout = await skillFiles()
    const target = candidate({ id: "skill:hello", name: "hello" })
    const destination = await temporary()
    const request = () =>
      install({
        checkout,
        preview: preview([target]),
        destination,
        approval: { candidates: [target.id], allowScripts: false },
        spend: approving,
      })

    const results = await Promise.allSettled([request(), request()])
    expect(results.map((result) => result.status).toSorted()).toEqual(["fulfilled", "rejected"])
    expect(await readFile(path.join(destination, "hello", "SKILL.md"), "utf8")).toContain("Use this skill")
  })

  test("rejects a component name that could escape the destination", async () => {
    const failure = await install({
      checkout: await skillFiles(),
      preview: preview([candidate({ id: "skill:hello", name: "..\\evil" })]),
      destination: await temporary(),
      approval: { candidates: ["skill:hello"], allowScripts: false },
      spend: approving,
    }).catch((error: unknown) => error)
    expect((failure as InstallFailure).code).toBe("PATH_TRAVERSAL")
  })
})
