export * as ExtensionDetect from "./detect.js"

import { readFile } from "node:fs/promises"
import path from "node:path"
import { Schema } from "effect"
import type { ExtensionRepository } from "@openbots/schema/extension-repository"
import { ConfigMarkdown } from "../config/markdown.js"

/**
 * Static component detection over a checkout's file list. Nothing here imports, evaluates, or runs a
 * repository file: a candidate is a claim from metadata that a person confirms before installation.
 */

type Manifest = Record<string, unknown>

const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown))
const pluginKeywords = ["openbots-plugin", "opencode-plugin", "openbots", "opencode"]

export async function detectComponents(input: {
  readonly root: string
  readonly files: readonly string[]
  readonly subdirectory?: string
}): Promise<{ readonly candidates: ExtensionRepository.Candidate[]; readonly warnings: string[] }> {
  const scoped = input.files.filter((file) => !input.subdirectory || file.startsWith(`${input.subdirectory}/`))
  const warnings: string[] = []
  const candidates: ExtensionRepository.Candidate[] = []

  for (const file of scoped.filter((item) => path.posix.basename(item) === "SKILL.md")) {
    const candidate = await skillCandidate(input.root, scoped, file)
    if (candidate) candidates.push(candidate)
    else warnings.push(`Skipped ${file}: it has no readable skill frontmatter.`)
  }

  for (const file of scoped.filter((item) => !item.includes("node_modules/"))) {
    const base = path.posix.basename(file)
    if (base === "mcp.json" || base === ".mcp.json") {
      candidates.push(...(await mcpConfigCandidates(input.root, file)))
      continue
    }
    if (base !== "package.json") continue
    const detected = await packageCandidates(input.root, scoped, file)
    if (detected.length) candidates.push(...detected)
  }

  return { candidates: dedupe(candidates), warnings }
}

/** The installation preview payload for one candidate, without touching the filesystem. */
export function describe(candidate: ExtensionRepository.Candidate) {
  return {
    name: candidate.name,
    kind: candidate.kind,
    compatibility: candidate.compatibility,
    requirements: candidate.requirements,
    scripts: candidate.scripts,
    warnings: candidate.warnings,
  }
}

async function skillCandidate(root: string, files: readonly string[], file: string) {
  const directory = path.posix.dirname(file)
  const text = await readFile(path.join(root, file), "utf8").catch(() => undefined)
  if (!text) return undefined
  const markdown = ConfigMarkdown.parseOption(text)
  const frontmatter = record(markdown?.data)
  const declared = string(frontmatter?.name)
  const name = declared ?? (directory === "." ? undefined : path.posix.basename(directory))
  if (!markdown || !name || !safeName(name)) return undefined
  const own = files.filter((item) => item === file || item.startsWith(`${directory}/`))
  return {
    id: `skill:${directory}/${name}`,
    kind: "skill",
    name,
    ...(string(frontmatter?.description) ? { description: string(frontmatter?.description) } : {}),
    directory,
    compatibility: declared ? "compatible" : "needs-review",
    ...(declared ? {} : { compatibilityDetail: "SKILL.md does not declare a name in its frontmatter." }),
    requirements: [],
    scripts: [],
    files: own,
    warnings: declared ? [] : ["The skill name falls back to its directory name."],
  } satisfies ExtensionRepository.Candidate
}

async function mcpConfigCandidates(root: string, file: string) {
  const manifest = await readManifest(root, file)
  const servers = record(manifest?.mcpServers) ?? record(manifest?.servers)
  if (!servers) return []
  return Object.entries(servers).flatMap(([name, value]) => {
    const server = record(value)
    if (!server || !safeName(name)) return []
    return [mcpCandidate({ id: `mcp:${file}#${name}`, name, directory: path.posix.dirname(file), server, files: [file] })]
  })
}

async function packageCandidates(root: string, files: readonly string[], file: string) {
  const manifest = await readManifest(root, file)
  if (!manifest) return []
  const directory = path.posix.dirname(file)
  const own = files.filter((item) => item === file || item.startsWith(`${directory}/`))
  const meta = record(manifest.openbots) ?? record(manifest.opencode)
  const keywords = Array.isArray(manifest.keywords) ? manifest.keywords.filter((item) => typeof item === "string") : []
  const dependencies = { ...record(manifest.dependencies), ...record(manifest.peerDependencies) }
  const scripts = packageScripts(manifest)
  const candidates: ExtensionRepository.Candidate[] = []
  const name = string(manifest.name) ?? (directory === "." ? undefined : path.posix.basename(directory))

  if (meta || keywords.some((keyword) => pluginKeywords.some((known) => keyword.includes(known)))) {
    const entrypoint = string(meta?.entry) ?? string(manifest.main) ?? entrypointFromExports(manifest.exports)
    const exists = entrypoint ? own.includes(path.posix.join(directory, entrypoint)) : false
    const api = string(meta?.api)
    const compatibility: ExtensionRepository.Compatibility = !exists
      ? "unsupported"
      : api && api !== "1"
        ? "unsupported"
        : manifest.engines && record(manifest.engines)?.openbots
          ? "needs-review"
          : "compatible"
    candidates.push({
      id: `plugin:${directory}`,
      kind: "plugin",
      name: name ?? path.posix.basename(directory),
      ...(string(manifest.description) ? { description: string(manifest.description) } : {}),
      directory,
      compatibility,
      ...(compatibility === "compatible"
        ? {}
        : {
            compatibilityDetail: !exists
              ? "The plugin entry point is missing from the repository."
              : api && api !== "1"
                ? `Plugin API ${api} is not supported by this application.`
                : "The plugin declares an engine range that needs review.",
          }),
      ...(entrypoint ? { entrypoint: path.posix.join(directory, entrypoint) } : {}),
      requirements: requirementsFor(dependencies, meta),
      scripts,
      files: own,
      warnings: scripts.length ? ["The package declares install-time scripts. They run only with explicit approval."] : [],
    })
  }

  const mcp = record(manifest.mcp)
  if (mcp) {
    candidates.push(mcpCandidate({ id: `mcp:${directory}`, name: name ?? path.posix.basename(directory), directory, server: mcp, files: own }))
  }

  return candidates
}

function mcpCandidate(input: {
  readonly id: string
  readonly name: string
  readonly directory: string
  readonly server: Manifest
  readonly files: readonly string[]
}): ExtensionRepository.Candidate {
  const url = string(input.server.url)
  const command = string(input.server.command)
  const args = Array.isArray(input.server.args) ? input.server.args.filter((item) => typeof item === "string") : []
  const env = record(input.server.env)
  const transport: ExtensionRepository.Transport = url ? (/sse/i.test(url) ? "sse" : "http") : "stdio"
  return {
    id: input.id,
    kind: "mcp",
    name: input.name,
    ...(string(input.server.description) ? { description: string(input.server.description) } : {}),
    directory: input.directory,
    compatibility: url || command ? "compatible" : "needs-review",
    ...(url || command ? {} : { compatibilityDetail: "The MCP metadata states neither a command nor a URL." }),
    transport,
    ...(url ? { entrypoint: url } : command ? { entrypoint: command } : {}),
    ...(url || args.length === 0 ? {} : { args }),
    requirements: Object.keys(env ?? {}).map((key) => ({
      kind: "environment",
      name: key,
      required: true,
      detail: "Set this environment variable before the server connects.",
    })),
    scripts: [],
    files: [...input.files],
    warnings: url ? [] : ["Runs a local process when connected."],
  }
}

function requirementsFor(dependencies: Manifest, meta: Manifest | undefined): ExtensionRepository.Requirement[] {
  const runtime = string(meta?.runtime)
  return [
    ...(runtime ? [{ kind: "runtime", name: runtime, required: true }] : []),
    ...Object.keys(dependencies).map((name) => ({
      kind: "dependency",
      name,
      required: false,
      detail: "Installed with the package, not bundled in the repository.",
    })),
  ]
}

function packageScripts(manifest: Manifest): ExtensionRepository.Script[] {
  const scripts = record(manifest.scripts) ?? {}
  return ["install", "postinstall", "prepare"].flatMap((name) => {
    const command = string(scripts[name])
    return command ? [{ name, command }] : []
  })
}

function entrypointFromExports(exports: unknown) {
  if (typeof exports === "string") return exports
  const root = record(exports)?.["."]
  if (typeof root === "string") return root
  return string(record(root)?.import) ?? string(record(root)?.default)
}

async function readManifest(root: string, file: string) {
  const text = await readFile(path.join(root, file), "utf8").catch(() => undefined)
  if (!text) return undefined
  const decoded = decodeJson(text)
  return decoded._tag === "Some" ? record(decoded.value) : undefined
}

function dedupe(candidates: readonly ExtensionRepository.Candidate[]) {
  const seen = new Set<string>()
  return candidates.filter((candidate) => {
    const key = `${candidate.kind}:${candidate.directory}:${candidate.name}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function record(value: unknown): Manifest | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined
  return value as Manifest
}

function string(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined
}

function safeName(value: string) {
  return value.length > 0 && value !== "." && value !== ".." && !/[/\\\0]/.test(value)
}
