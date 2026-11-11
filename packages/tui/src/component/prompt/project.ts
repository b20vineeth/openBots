import path from "path"
import type { useClient } from "../../context/client"

type ClientApi = ReturnType<typeof useClient>["api"]

/**
 * The project a new session belongs to. The folder the user launched in is registered through the
 * project service when no project root contains it yet, which is the terminal equivalent of opening
 * that folder in the desktop app. A project is never invented for a folder the user did not choose.
 */
export async function resolveProjectV2ID(api: ClientApi, directory: string) {
  const projects = await api.project.projectV2.list()
  const existing = projects.find((project) => project.roots.some((root) => contains(root, directory)))
  if (existing) return existing.id

  const created = await api.project.projectV2.create({
    name: path.basename(directory),
    roots: [directory],
    defaultRoot: directory,
  })
  return created.id
}

function contains(root: string, directory: string) {
  const relative = path.relative(root, directory)
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))
}
