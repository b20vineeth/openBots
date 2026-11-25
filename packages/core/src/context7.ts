export * as Context7 from "./context7.js"

import path from "node:path"

/**
 * Context7 is an approved built-in documentation capability, reached through the existing MCP client.
 *
 * This module holds the two pieces of it that are OpenBots's own responsibility and that do not depend
 * on a provider contract: the identities of the tools the server exposes, and the version of a library
 * as the *project* actually declares it. Retrieval itself runs through `Mcp.Service`, so there is no
 * second integration runtime here.
 *
 * Nothing in this file invents an endpoint, an argument shape or a response format. Those belong to the
 * server, and guessing them would produce a contract that silently disagrees with the real one; the
 * request is therefore assembled by the MCP tool definition the connected server advertises.
 */

/**
 * The tool names a Context7 MCP server advertises.
 *
 * These are read, not assumed: the ACP layer already maps them to display kinds, and keeping one
 * definition stops every call site from spelling them again.
 */
export const tools = {
  /** Resolve a human library name to the identifier the documentation call expects. */
  resolve: "context7_resolve_library_id",
  /** Retrieve documentation for a resolved library. */
  docs: "context7_get_library_docs",
} as const

/** A version as the project declares it, with the manifest that declared it for attribution. */
export type Declared = {
  readonly version: string
  readonly source: string
}

/**
 * Manifest files that can declare a dependency version, in priority order.
 *
 * The first file that names the library wins. A repository carrying both `package.json` and a lockfile
 * should not report two different answers for the same library.
 */
const manifests = [
  "package.json",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "requirements.txt",
  "pyproject.toml",
  "go.mod",
  "Cargo.toml",
  "pubspec.yaml",
] as const

/**
 * The version this project declares for `library`, or undefined when no manifest names it.
 *
 * A range is reduced to the version it starts at: `^2.1.0`, `~2.1.0` and `>=2.1.0` all report `2.1.0`,
 * because that is the version the project is actually written against. The declaration is returned with
 * its manifest so a retrieval can say where the version came from instead of presenting a guess as fact.
 */
export async function declaredVersion(directory: string, library: string): Promise<Declared | undefined> {
  for (const name of manifests) {
    const manifest = await read(directory, name)
    if (manifest === undefined) continue

    const version = versions(manifest, name, library)
    if (version !== undefined) return { version, source: name }
  }

  return undefined
}

async function read(directory: string, name: string) {
  const file = Bun.file(path.join(directory, name))

  return (await file.exists()) ? file.text() : undefined
}

/** Dispatches to the readers, so a library named in two files is answered by the first manifest only. */
function versions(manifest: string, name: string, library: string): string | undefined {
  if (name === "package.json") return fromPackageJson(manifest, library)
  if (name === "pom.xml") return fromMaven(manifest, library)
  if (name === "build.gradle" || name === "build.gradle.kts") return fromGradle(manifest, library)
  if (name === "requirements.txt") return fromRequirements(manifest, library)
  if (name === "pyproject.toml") return fromToml(manifest, library)
  if (name === "go.mod") return fromGoMod(manifest, library)
  if (name === "Cargo.toml") return fromToml(manifest, library)

  return fromPubspec(manifest, library)
}

/** The version a range starts at, so `^2.1.0` and `>=2.1.0` both answer `2.1.0`. */
export function concrete(version: string): string | undefined {
  const match = version.trim().match(/\d+(?:\.\d+)*/)

  return match?.[0]
}

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

function fromPackageJson(manifest: string, library: string): string | undefined {
  // A dependency may be declared in any of the four maps; reading the parsed object avoids matching an
  // unrelated mention in a script or a comment.
  const parsed: unknown = JSON.parse(manifest)
  if (typeof parsed !== "object" || parsed === null) return undefined

  for (const section of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
    const groups = parsed as Record<string, unknown>
    const group = groups[section]
    if (typeof group !== "object" || group === null) continue

    const declared = (group as Record<string, unknown>)[library]
    if (typeof declared !== "string") continue

    return concrete(declared)
  }

  return undefined
}

function fromMaven(manifest: string, library: string): string | undefined {
  // Versions come from a <dependency> block, not from any <artifactId> mention (plugins share the tag).
  const block = new RegExp(
    `<dependency>[\\s\\S]*?<artifactId>\\s*${escape(library)}\\s*</artifactId>[\\s\\S]*?</dependency>`,
  ).exec(manifest)

  return block ? concrete(/<version>\s*([^<]+?)\s*<\/version>/.exec(block[0])?.[1] ?? "") : undefined
}

function fromGradle(manifest: string, library: string): string | undefined {
  // `implementation 'group:lib:1.2.3'`, `api("group:lib:1.2.3")` and the map form with an explicit
  // version. A coordinate without a version (managed by a BOM) declares nothing here.
  const quoted = new RegExp(`["']([^"':]+):${escape(library)}:([^"']+)["']`).exec(manifest)
  if (quoted) return concrete(quoted[2] ?? "")

  const mapped = new RegExp(
    `group\\s*[:=]\\s*["'][^"']+["']\\s*,\\s*name\\s*[:=]\\s*["']${escape(library)}["']\\s*,\\s*version\\s*[:=]\\s*["']([^"']+)["']`,
  ).exec(manifest)

  return mapped ? concrete(mapped[1] ?? "") : undefined
}

function fromRequirements(manifest: string, library: string): string | undefined {
  const pinned = new RegExp(`^\\s*${escape(library)}\\s*==\\s*([^\\s#]+)`, "im").exec(manifest)

  return pinned ? concrete(pinned[1] ?? "") : undefined
}

function fromToml(manifest: string, library: string): string | undefined {
  // `lib = "^1.2.3"` in any table. The table name is irrelevant: the key is the library.
  const assigned = new RegExp(`^\\s*["']?${escape(library)}["']?\\s*=\\s*["']([^"']+)["']`, "im").exec(manifest)

  return assigned ? concrete(assigned[1] ?? "") : undefined
}

function fromGoMod(manifest: string, library: string): string | undefined {
  // Go pins a module at a `v`-prefixed version; the semver itself is what a documentation lookup wants.
  const required = new RegExp(`^\\s*(?:require\\s+)?${escape(library)}\\s+(v[^\\s]+)`, "im").exec(manifest)

  return required ? concrete(required[1] ?? "") : undefined
}

function fromPubspec(manifest: string, library: string): string | undefined {
  const declared = new RegExp(`^\\s{2}${escape(library)}\\s*:\\s*["']?([^\\s"']+)`, "im").exec(manifest)

  return declared ? concrete(declared[1] ?? "") : undefined
}
