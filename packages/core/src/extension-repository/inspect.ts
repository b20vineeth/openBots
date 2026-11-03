export * as ExtensionInspect from "./inspect.js"

import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import type { ExtensionRepository } from "@openbots/schema/extension-repository"
import { detectComponents } from "./detect.js"
import { clone, findGit, inspectTree, GitError, type Git } from "./git.js"
import { parseSource, type Source } from "./source.js"

export class ExtensionFailure extends Error {
  constructor(
    readonly code: ExtensionRepository.ErrorCode,
    message: string,
    readonly detail?: string,
  ) {
    super(message)
    this.name = "ExtensionFailure"
  }
}

export type Options = {
  readonly reference?: ExtensionRepository.GitReference
  readonly subdirectory?: string
  readonly gitExecutable?: string
  readonly timeoutMs?: number
  readonly maxBytes?: number
  readonly maxEntries?: number
  readonly allowLocalNetwork?: boolean
  readonly signal?: AbortSignal
  readonly onProgress?: (progress: ExtensionRepository.Progress) => void
  /** Keeps the checkout for installation; the caller then owns `cleanup`. */
  readonly keepCheckout?: boolean
}

export type Result = {
  readonly preview: ExtensionRepository.Preview
  readonly source: Source
  /** Present only with `keepCheckout`; removing it removes the checkout. */
  readonly checkout?: string
  readonly cleanup: () => Promise<void>
}

/**
 * One reusable pipeline for every kind: validate the URL, prove Git exists, clone one revision into a
 * private directory, read the tree without executing it, detect components, and report a preview.
 * Cancellation and every failure path remove the checkout.
 */
export async function inspectRepository(input: string, options: Options = {}): Promise<Result> {
  progress(options, "validating-url")
  const parsed = parseSource(input, options)
  if (!parsed.ok) throw new ExtensionFailure(parsed.code, parsed.message)
  const source = parsed.source

  progress(options, "checking-git")
  const git = await gitFor(options)
  const directory = await mkdtemp(path.join(tmpdir(), "openbots-extension-"))
  const cleanup = async () => {
    await rm(directory, { recursive: true, force: true })
  }

  try {
    progress(options, "connecting", source.cloneUrl)
    progress(options, "cloning", source.reference?.value)
    const { commit } = await clone({
      git,
      url: source.cloneUrl,
      directory,
      expectedHost: source.host,
      ...(source.reference ? { reference: source.reference } : {}),
      ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
      ...(options.signal ? { signal: options.signal } : {}),
    })

    progress(options, "inspecting-files")
    const tree = await inspectTree(directory, {
      ...(options.maxBytes === undefined ? {} : { maxBytes: options.maxBytes }),
      ...(options.maxEntries === undefined ? {} : { maxEntries: options.maxEntries }),
    })

    progress(options, "detecting-components")
    const detected = await detectComponents({
      root: directory,
      files: tree.files,
      ...(source.subdirectory === undefined ? {} : { subdirectory: source.subdirectory }),
    })

    progress(options, "checking-compatibility")
    if (!detected.candidates.some((candidate) => candidate.compatibility !== "unsupported")) {
      throw new ExtensionFailure(
        "NO_COMPATIBLE_COMPONENTS",
        "The repository contains no compatible MCP servers, skills, or plugins.",
        detected.warnings.join("\n") || undefined,
      )
    }

    const preview: ExtensionRepository.Preview = {
      repository: {
        input: source.input,
        webUrl: source.webUrl,
        cloneUrl: source.cloneUrl,
        host: source.host,
        path: source.path,
      },
      ...(source.reference ? { reference: source.reference } : {}),
      commit,
      ...(source.subdirectory ? { subdirectory: source.subdirectory } : {}),
      candidates: detected.candidates,
      warnings: detected.warnings,
    }
    progress(options, "completed")
    if (options.keepCheckout) return { preview, source, checkout: directory, cleanup }
    await cleanup()
    return { preview, source, cleanup }
  } catch (error) {
    await cleanup()
    throw failure(error, options)
  }
}

async function gitFor(options: Options): Promise<Git> {
  try {
    return await findGit(options.gitExecutable ? { executable: options.gitExecutable } : {})
  } catch (error) {
    throw failure(error, options)
  }
}

function failure(error: unknown, options: Options) {
  if (error instanceof ExtensionFailure || error instanceof GitError) {
    options.onProgress?.({ phase: error.code === "CANCELLED" ? "cancelled" : "failed", detail: error.message })
    return error instanceof ExtensionFailure
      ? error
      : new ExtensionFailure(error.code, error.message, error.detail)
  }
  options.onProgress?.({ phase: "failed" })
  return error
}

function progress(options: Options, phase: ExtensionRepository.Phase, detail?: string) {
  options.onProgress?.({ phase, ...(detail ? { detail } : {}) })
  if (phase === "validating-url" && options.signal?.aborted) throw new ExtensionFailure("CANCELLED", "The operation was cancelled.")
}
