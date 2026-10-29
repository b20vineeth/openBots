export * as ProjectFoldersPrompt from "./project-folders-prompt.js"

import { SystemPart } from "@openbots/ai"
import type { ProjectV2 } from "../../project-v2.js"

/**
 * A compact reminder that the project spans several source folders. Empty for a single-folder project,
 * so its prompt stays exactly what it was before multi-folder support. The list is informational;
 * authorization still comes from the stored project row each time a tool resolves a path.
 */
export const projectFolderParts = (project: Pick<ProjectV2.Info, "roots" | "defaultRoot">) => {
  if (project.roots.length <= 1) return []
  const primary = project.defaultRoot ?? project.roots[0]
  return [
    SystemPart.make(
      [
        "<project_folders>",
        `This project has ${project.roots.length} source folders. Paths are absolute and all of them belong to this project; the primary folder is the default working directory. Search tools accept scope "project" to cover every folder.`,
        ...project.roots.map((root) => `- ${root}${root === primary ? " (primary)" : ""}`),
        "</project_folders>",
      ].join("\n"),
    ),
  ]
}
