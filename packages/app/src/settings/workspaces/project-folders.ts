import type { ProjectV2Info } from "@openbots/client/promise"
import { getFilename, sameDirectory } from "@openbots/util/path"
import { createStore } from "solid-js/store"

export type FolderRow = {
  readonly directory: string
  readonly name: string
  readonly primary: boolean
}

export type FolderError =
  | { readonly code: "duplicate" }
  | { readonly code: "invalid" }
  | { readonly code: "primary" }
  | { readonly code: "name" }
  | { readonly code: "load"; readonly detail?: string }
  | { readonly code: "save"; readonly detail?: string }

export type FolderStatus = "loading" | "ready" | "missing" | "failed"

/**
 * What the server last reported about one folder. `unavailable` covers everything that is not proof
 * of absence — a denied permission, an offline share, an unplugged drive — so the UI never claims a
 * folder was deleted when it could not be read.
 */
export type FolderAvailability = "available" | "missing" | "unavailable"

export type FolderCheck = {
  readonly directory: string
  readonly state: FolderAvailability
}

type State = {
  status: FolderStatus
  projectID?: string
  name: string
  roots: string[]
  defaultRoot: string | null
  savedName: string
  savedRoots: string[]
  savedDefaultRoot: string | null
  checks: FolderCheck[]
  error?: FolderError
  saving: boolean
}

export type FolderSaveInput = {
  readonly projectID: string
  readonly name: string
  readonly roots: string[]
  readonly defaultRoot: string | null
}

export type ProjectFoldersDeps = {
  readonly load: () => Promise<readonly ProjectV2Info[]>
  readonly save: (input: FolderSaveInput) => Promise<ProjectV2Info>
  /** Reports whether a folder can be reached. Omitted where no filesystem probe is available. */
  readonly probe?: (directory: string) => Promise<FolderAvailability>
  /** Mirrors the saved name onto the directory-based project record the rest of the app still reads. */
  readonly mirror?: (name: string) => Promise<void> | void
  /** Surfaces a non-fatal compatibility failure without failing the authoritative save. */
  readonly warn?: (message: string) => void
}

export type ProjectFoldersOptions = {
  /** Project ID if known directly (e.g. from ProjectV2Info). */
  readonly projectID?: string
  /** Directory the settings surface was opened for; used to find the project record if projectID is not provided. */
  readonly directory?: string
  readonly fallbackName: string
  readonly deps: ProjectFoldersDeps
}

/** `child` is the same folder as `other`, allowing for separators, trailing slashes and Windows case. */
export const sameFolder = (left: string, right: string) => sameDirectory(left, right)

export function isAbsolutePath(value: string) {
  return value.startsWith("/") || value.startsWith("\\\\") || /^[a-zA-Z]:[\\/]/u.test(value)
}

/**
 * Only a folder the server has already accepted can be revealed. A pending pick is a local path choice, not a project
 * association, so revealing it would act on a directory this project does not contain yet.
 */
export const revealable = (directory: string, savedRoots: readonly string[]) =>
  savedRoots.some((root) => sameFolder(root, directory))

export function folderRows(roots: readonly string[], defaultRoot: string | null): FolderRow[] {
  return roots.map((directory) => ({
    directory,
    name: getFilename(directory) || directory,
    primary: defaultRoot !== null && sameFolder(defaultRoot, directory),
  }))
}

export function sameRoots(left: readonly string[], right: readonly string[]) {
  return left.length === right.length && left.every((root, index) => sameFolder(root, right[index] ?? ""))
}

/**
 * A primary folder is only meaningful while the folder list still contains it. A record written by an
 * older build can name a folder it no longer associates, and that stale reference must never be shown
 * or saved back as a primary.
 */
function savedPrimary(roots: readonly string[], defaultRoot: string | null | undefined) {
  if (!defaultRoot) return null
  return roots.some((root) => sameFolder(root, defaultRoot)) ? defaultRoot : null
}

function messageOf(cause: unknown) {
  return cause instanceof Error ? cause.message : String(cause)
}

export function createProjectFolders(options: ProjectFoldersOptions) {
  const [state, setState] = createStore<State>({
    status: "loading",
    name: options.fallbackName,
    roots: [],
    defaultRoot: null,
    savedName: options.fallbackName,
    savedRoots: [],
    savedDefaultRoot: null,
    checks: [],
    saving: false,
  })

  // Plain accessors rather than memos: the store fields they read are already reactive, and the
  // derived values are cheap enough to recompute per read.
  const rows = () => folderRows(state.roots, state.defaultRoot)
  /** Undefined until a probe has answered, so a row shows no indicator rather than a guessed one. */
  const checkOf = (directory: string) =>
    state.checks.find((check) => sameFolder(check.directory, directory))?.state
  const dirty = () =>
    state.name.trim() !== state.savedName.trim() ||
    !sameRoots(state.roots, state.savedRoots) ||
    (state.defaultRoot === null) !== (state.savedDefaultRoot === null) ||
    (state.defaultRoot !== null &&
      state.savedDefaultRoot !== null &&
      !sameFolder(state.defaultRoot, state.savedDefaultRoot))
  const editable = () => state.status === "ready"

  const apply = (project: Pick<ProjectV2Info, "id" | "name" | "roots" | "defaultRoot">) =>
    setState({
      status: "ready",
      projectID: project.id,
      name: project.name,
      roots: [...project.roots],
      defaultRoot: savedPrimary(project.roots, project.defaultRoot),
      savedName: project.name,
      savedRoots: [...project.roots],
      savedDefaultRoot: savedPrimary(project.roots, project.defaultRoot),
      checks: [],
      error: undefined,
    })

  const probeAll = async (directories: readonly string[]) => {
    const probe = options.deps.probe
    if (probe === undefined) return []
    return await Promise.all(
      directories.map(async (directory): Promise<FolderCheck> => ({ directory, state: await probe(directory) })),
    )
  }

  /**
   * Availability is lazy: it is asked for when a surface opens, never at load or startup. Results are
   * dropped when the draft changed while they were in flight, because they would then describe rows
   * that no longer exist.
   */
  const refreshChecks = async () => {
    if (state.status !== "ready") return
    const snapshot = [...state.roots]
    const checks = await probeAll(snapshot)
    if (checks.length === 0 || !sameRoots(state.roots, snapshot)) return
    setState("checks", checks)
  }

  const load = async () => {
    setState({ status: "loading", error: undefined })
    try {
      const projects = await options.deps.load()
      const match = options.projectID
        ? projects.find((project) => project.id === options.projectID)
        : projects.find(
            (project) =>
              (options.directory && sameFolder(project.defaultRoot ?? "", options.directory)) ||
              (options.directory && project.roots.some((root) => sameFolder(root, options.directory!))),
          )
      if (!match) {
        // No project record owns this directory, so show it as the single read-only folder instead
        // of an empty list that would suggest the workspace has no source folder at all.
        const dir = options.directory ?? ""
        setState({
          status: "missing",
          name: options.fallbackName,
          roots: dir ? [dir] : [],
          defaultRoot: dir || null,
          savedName: options.fallbackName,
          savedRoots: dir ? [dir] : [],
          savedDefaultRoot: dir || null,
        })
        return
      }
      apply(match)
    } catch (cause) {
      setState({ status: "failed", error: { code: "load", detail: messageOf(cause) } })
    }
  }

  const setName = (name: string) => setState("name", name)

  // A picker result is a local path choice, never proof of access: the server canonicalises and
  // validates the association, and filesystem permissions still come from the file-access layer.
  const add = (directories: string | string[] | null) => {
    if (!editable() || state.saving || directories === null) return
    const selected = (Array.isArray(directories) ? directories : [directories]).map((value) => value.trim())
    const accepted: string[] = []
    for (const directory of selected) {
      if (!directory || !isAbsolutePath(directory)) {
        setState("error", { code: "invalid" })
        return
      }
      if ([...state.roots, ...accepted].some((root) => sameFolder(root, directory))) {
        setState("error", { code: "duplicate" })
        return
      }
      accepted.push(directory)
    }
    if (accepted.length === 0) return
    setState({
      roots: [...state.roots, ...accepted],
      // The first folder a project gains is the folder its conversations start in, so it becomes the
      // primary root instead of leaving a single-folder project without one.
      defaultRoot: state.roots.length === 0 && state.defaultRoot === null ? (accepted[0] ?? null) : state.defaultRoot,
      error: undefined,
    })
  }

  const remove = (directory: string) => {
    if (!editable() || state.saving) return
    const index = state.roots.findIndex((root) => sameFolder(root, directory))
    const target = state.roots[index]
    if (index === -1 || target === undefined) return
    if (state.defaultRoot !== null && sameFolder(state.defaultRoot, target)) {
      setState("error", { code: "primary" })
      return
    }
    setState({ roots: state.roots.filter((_, position) => position !== index), error: undefined })
  }

  /**
   * Points an existing row at a chosen replacement. The replacement keeps the row's position and
   * primary status, and nothing about the old path is rewritten or deleted.
   */
  const reconnect = async (directory: string, chosen: string | null) => {
    if (!editable() || state.saving || chosen === null) return false
    const target = chosen.trim()
    if (!isAbsolutePath(target)) {
      setState("error", { code: "invalid" })
      return false
    }
    const index = state.roots.findIndex((root) => sameFolder(root, directory))
    if (index === -1) return false
    if (state.roots.some((root, position) => position !== index && sameFolder(root, target))) {
      setState("error", { code: "duplicate" })
      return false
    }
    const roots = [...state.roots]
    roots[index] = target
    const defaultRoot =
      state.defaultRoot !== null && sameFolder(state.defaultRoot, directory) ? target : state.defaultRoot
    setState({
      roots,
      defaultRoot,
      checks: state.checks.filter(
        (check) => !sameFolder(check.directory, directory) && !sameFolder(check.directory, target),
      ),
      error: undefined,
    })
    setState("checks", [...state.checks, ...(await probeAll([target]))])
    return true
  }

  const makePrimary = (directory: string) => {
    if (!editable() || state.saving) return
    const target = state.roots.find((root) => sameFolder(root, directory))
    if (target === undefined || (state.defaultRoot !== null && sameFolder(state.defaultRoot, target))) return
    setState({ defaultRoot: target, error: undefined })
  }

  const reset = () => {
    if (state.saving) return
    setState({
      name: state.savedName,
      roots: [...state.savedRoots],
      defaultRoot: state.savedDefaultRoot,
      error: undefined,
    })
  }

  const save = async () => {
    if (state.saving) return false
    // Without a loaded project record there is nothing to write, and a name-only "success" would
    // claim a save the server never confirmed.
    if (state.status !== "ready" || state.projectID === undefined) {
      setState("error", { code: "load" })
      return false
    }
    const name = state.name.trim()
    if (!name) {
      setState("error", { code: "name" })
      return false
    }
    setState({ saving: true, error: undefined })
    try {
      apply(
        await options.deps.save({
          projectID: state.projectID,
          name,
          roots: [...state.roots],
          defaultRoot: state.defaultRoot,
        }),
      )
      // The server may canonicalise a path on save, so availability is re-asked for what was stored.
      await refreshChecks()
      try {
        await options.deps.mirror?.(name)
      } catch (cause) {
        options.deps.warn?.(messageOf(cause))
      }
      return true
    } catch (cause) {
      setState("error", { code: "save", detail: messageOf(cause) })
      return false
    } finally {
      setState("saving", false)
    }
  }

  return {
    state,
    rows,
    checkOf,
    dirty,
    editable,
    load,
    setName,
    add,
    remove,
    reconnect,
    makePrimary,
    refreshChecks,
    reset,
    save,
  }
}

export type ProjectFolders = ReturnType<typeof createProjectFolders>
