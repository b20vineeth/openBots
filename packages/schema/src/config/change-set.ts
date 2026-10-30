export * as ConfigChangeSet from "./change-set.js"

import { Schema } from "effect"
import { NonNegativeInt, optional } from "../schema.js"

/**
 * Limits on what one session may change, and on how often it may repeat a
 * failing command. Every limit is optional: an unset limit is not enforced, so
 * a workspace keeps its current behavior unless it opts in.
 */
export class Info extends Schema.Class<Info>("Config.ChangeSet")({
  max_files: NonNegativeInt.pipe(optional).annotate({
    description:
      "Maximum number of distinct files one session may change. A rename counts as one path; a file changed repeatedly counts once",
  }),
  max_added_lines: NonNegativeInt.pipe(optional).annotate({
    description: "Maximum number of lines a session may add across its changed files, measured against the file as it was before the session first changed it",
  }),
  max_deleted_lines: NonNegativeInt.pipe(optional).annotate({
    description: "Maximum number of lines a session may delete across its changed files, measured against the file as it was before the session first changed it",
  }),
  max_identical_failures: NonNegativeInt.pipe(optional).annotate({
    description:
      "Refuse to run a shell command again once the same command has already failed this many times in the session, so a failure is diagnosed instead of retried unchanged",
  }),
  allow_override: Schema.Boolean.pipe(optional).annotate({
    description:
      "Ask for approval instead of refusing when a file change would exceed a limit. Default false, so an unattended run cannot exceed a limit by auto-approving; an approval covers only the proposed change",
  }),
}) {}
