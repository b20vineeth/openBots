export * as ConfigProtection from "./protection.js"

import { Schema } from "effect"
import { optional } from "../schema.js"

/**
 * Protected paths are refused by default. A workspace that wants a human to be
 * able to release a specific write opts in with `require_approval_for_protected_writes`,
 * because an unattended run auto-approves every permission request.
 */
export class Info extends Schema.Class<Info>("Config.Protection")({
  protected_paths: Schema.Array(Schema.String).pipe(optional).annotate({
    description:
      "Project-relative paths a coding agent may not change. A plain path matches one file, a trailing slash matches a directory subtree, and `*`, `?` and `**` match as globs",
  }),
  require_approval_for_protected_writes: Schema.Boolean.pipe(optional).annotate({
    description:
      "Ask before changing a protected path instead of refusing it. Default false, so unattended runs cannot release protected paths by auto-approving",
  }),
  uncommitted_changes: Schema.Literals(["ask", "refuse", "ignore"])
    .pipe(optional)
    .annotate({
      description:
        "What to do when a change would overwrite work that was already staged, unstaged or untracked when the run began: ask, refuse, or ignore (default: ask)",
    }),
}) {}
