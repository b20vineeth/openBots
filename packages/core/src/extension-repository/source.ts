export * as ExtensionSource from "./source.js"

import type { ExtensionRepository } from "@openbots/schema/extension-repository"
import { fileURLToPath } from "node:url"

/**
 * A repository a user named by URL, split into what a browser opens and what Git clones.
 *
 * Parsing never touches the network and never runs Git: an ambiguous URL is reported instead of
 * guessed, because cloning the wrong ref of the wrong repository is not recoverable by inspection.
 */
export type Source = {
  readonly input: string
  readonly webUrl: string
  readonly cloneUrl: string
  readonly host: string
  /** Repository path without a `.git` suffix. */
  readonly path: string
  readonly reference?: ExtensionRepository.GitReference
  readonly subdirectory?: string
}

export type SourceResult =
  | { readonly ok: true; readonly source: Source }
  | { readonly ok: false; readonly code: ExtensionRepository.ErrorCode; readonly message: string }

export type Options = {
  readonly reference?: ExtensionRepository.GitReference
  readonly subdirectory?: string
  /** Fixtures and self-hosted development servers opt in; loopback and private targets stay closed by default. */
  readonly allowLocalNetwork?: boolean
}

const branchPattern = /^[A-Za-z0-9/_.-]+$/
const commitPattern = /^[0-9a-f]{7,40}$/i
const hostLike = /^[a-z0-9.-]+\.[a-z]{2,}$|^[a-z0-9-]+$/

export function parseSource(input: string, options: Options = {}): SourceResult {
  const raw = input.trim()
  if (!raw) return fail("INVALID_GIT_URL", "Enter a Git repository URL.")

  const scp = raw.includes("://") ? undefined : raw.match(/^(?:[^@/]+@)?([^:/]+):(.+)$/)
  const url = scp ? undefined : parseUrl(raw)
  if (!scp && !url) return fail("INVALID_GIT_URL", "Enter an HTTPS, SSH, or `host/owner/repository` Git URL.")

  // A local checkout is only reachable when the caller opts in, which keeps fixtures and internal
  // tooling testable without opening arbitrary filesystem paths to a normal installation request.
  if (url?.protocol === "file:") {
    if (!options.allowLocalNetwork) return fail("LOCAL_NETWORK_TARGET", "Local repositories are not allowed.")
    const directory = fileURLToPath(url)
    const reference = options.reference ?? fragmentReference(raw)
    const normalized = reference && normalizeReference(reference)
    if (normalized && !normalized.ok) return normalized
    if (options.subdirectory !== undefined && !safeDirectory(options.subdirectory)) {
      return fail("INVALID_SUBDIRECTORY", "Use a repository-relative directory without `.` or `..` segments.")
    }
    return {
      ok: true,
      source: {
        input: raw,
        webUrl: url.href,
        cloneUrl: url.href,
        host: "file",
        path: directory,
        ...(normalized?.ok ? { reference: normalized.reference } : {}),
        ...(options.subdirectory === undefined ? {} : { subdirectory: options.subdirectory }),
      },
    }
  }

  const host = (scp?.[1] ?? url!.hostname).toLowerCase()
  const segments = split(scp?.[2] ?? url!.pathname)
  if (!segments.length) return fail("INVALID_GIT_URL", "The URL does not name a repository.")

  if (!options.allowLocalNetwork && isLocalTarget(host)) return fail("LOCAL_NETWORK_TARGET", "Local and private network repositories are not allowed.")

  const protocol = scp ? "ssh:" : url!.protocol
  if (protocol !== "https:" && protocol !== "ssh:" && protocol !== "git:") return fail("UNSUPPORTED_PROTOCOL", `Unsupported protocol ${protocol}`)
  if (url && (url.username || url.password)) {
    return fail("INVALID_GIT_URL", "Remove credentials from the URL and configure a Git credential helper instead.")
  }
  if (!hostLike.test(host) && !isIp(host)) return fail("INVALID_GIT_URL", `Invalid host: ${host}`)

  const web = webPath(host, segments)
  if (!web.ok) return web
  const trimmed = trimGit(web.repository)
  if (!trimmed.length) return fail("INVALID_GIT_URL", "The URL does not name a repository.")

  const explicitReference = options.reference ?? web.reference ?? fragmentReference(raw)
  const reference = explicitReference && normalizeReference(explicitReference)
  if (reference && !reference.ok) return reference

  const subdirectory = options.subdirectory ?? web.subdirectory
  if (subdirectory !== undefined && !safeDirectory(subdirectory)) {
    return fail("INVALID_SUBDIRECTORY", "Use a repository-relative directory without `.` or `..` segments.")
  }

  const repositoryPath = trimmed.join("/")
  const suffix = segments[segments.length - 1].endsWith(".git") ? ".git" : ""
  return {
    ok: true,
    source: {
      input: raw,
      webUrl: `https://${host}/${repositoryPath}`,
      cloneUrl: cloneUrl(protocol, host, repositoryPath, suffix, raw, scp !== undefined),
      host,
      path: repositoryPath,
      ...(reference?.ok ? { reference: reference.reference } : {}),
      ...(subdirectory === undefined ? {} : { subdirectory: subdirectory?.replace(/\/+$/, "") }),
    },
  }
}

/** Strips userinfo and token-shaped values so a failure can be logged and shown. */
export function redact(value: string) {
  return value
    .replace(/\/\/[^/@\s]+@/g, "//***@")
    .replace(/\b(?:ghp|gho|ghu|ghs|ghr|glpat|atlassian)[_-][A-Za-z0-9_-]{8,}/gi, "***")
    .replace(/(?:password|token|secret)=\S+/gi, "$1=***")
}

type WebPath = {
  readonly ok: true
  readonly repository: readonly string[]
  readonly reference?: ExtensionRepository.GitReference
  readonly subdirectory?: string
}

function webPath(host: string, segments: readonly string[]): WebPath | Extract<SourceResult, { ok: false }> {
  const gitlab = segments.indexOf("-")
  if (gitlab > 0 && segments[gitlab + 1] === "tree") return tree(segments.slice(0, gitlab), segments, gitlab + 2)
  if (host === "github.com" || host === "bitbucket.org" || host.endsWith(".github.com")) {
    if (segments.length <= 2) return { ok: true, repository: segments }
    const marker = host === "bitbucket.org" ? "src" : "tree"
    if (segments[2] !== marker) return ambiguous(segments)
    return tree(segments.slice(0, 2), segments, 3)
  }
  if (host === "gitlab.com" || host.startsWith("gitlab.")) {
    return { ok: true, repository: segments }
  }
  if (segments.length <= 2) return { ok: true, repository: segments }
  return ambiguous(segments)
}

function tree(base: readonly string[], segments: readonly string[], start: number): WebPath | Extract<SourceResult, { ok: false }> {
  if (segments.length <= start) return { ok: false, code: "UNSUPPORTED_REFERENCE", message: "The URL names a branch without a value." }
  const value = segments[start]
  return {
    ok: true,
    repository: base,
    reference: { type: commitPattern.test(value) ? "commit" : "branch", value },
    ...(segments.length > start + 1 ? { subdirectory: segments.slice(start + 1).join("/") } : {}),
  }
}

function ambiguous(segments: readonly string[]): Extract<SourceResult, { ok: false }> {
  return {
    ok: false,
    code: "UNSUPPORTED_REFERENCE",
    message: `The repository path ${segments.join("/")} is ambiguous. Pass the branch or tag and the subdirectory explicitly.`,
  }
}

function normalizeReference(
  reference: ExtensionRepository.GitReference,
): { readonly ok: true; readonly reference: ExtensionRepository.GitReference } | Extract<SourceResult, { ok: false }> {
  const value = reference.value.trim()
  if (reference.type === "commit") {
    if (!commitPattern.test(value)) return { ok: false, code: "UNSUPPORTED_REFERENCE", message: "A commit must be 7 to 40 hexadecimal characters." }
    return { ok: true, reference: { type: "commit", value: value.toLowerCase() } }
  }
  if (!branchPattern.test(value) || value.startsWith("-") || value.includes("..")) {
    return {
      ok: false,
      code: "UNSUPPORTED_REFERENCE",
      message: "A branch or tag may contain only letters, digits, /, _, ., and -, and may not start with - or contain ..",
    }
  }
  return { ok: true, reference: { type: reference.type, value } }
}

function fragmentReference(raw: string) {
  const fragment = raw.match(/#(.+)$/)?.[1]
  if (!fragment) return undefined
  return { type: commitPattern.test(fragment) ? "commit" : "branch", value: fragment } satisfies ExtensionRepository.GitReference
}

function cloneUrl(protocol: string, host: string, path: string, suffix: string, raw: string, scp: boolean) {
  if (scp) return raw.replace(/#.*$/, "").replace(/\/+$/, "")
  return `${protocol}//${host}/${path}${suffix}`
}

function parseUrl(raw: string) {
  try {
    return new URL(raw.replace(/^git\+/, ""))
  } catch {
    return undefined
  }
}

function split(pathname: string) {
  return pathname.split("/").map((item) => item.trim()).filter(Boolean)
}

function trimGit(segments: readonly string[]) {
  return segments.slice(0, -1).concat(segments[segments.length - 1].replace(/\.git$/, ""))
}

function safeDirectory(value: string) {
  if (!value || value.startsWith("/") || value.startsWith("\\") || value.includes("\\") || value.includes("\0")) return false
  if (value.includes("?") || value.includes("#") || URL.canParse(value)) return false
  return value.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..")
}

function isLocalTarget(host: string) {
  if (host === "localhost" || host === "[::1]" || host === "::1") return true
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) return true
  const private172 = host.match(/^172\.(\d+)\./)
  return private172 ? Number(private172[1]) >= 16 && Number(private172[1]) <= 31 : false
}

function isIp(host: string) {
  return /^\[?[0-9a-f:]+\]?$/i.test(host) && host.includes(":")
}

function fail(code: ExtensionRepository.ErrorCode, message: string): Extract<SourceResult, { ok: false }> {
  return { ok: false, code, message }
}
