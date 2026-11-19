// Refuses to let a credential shape reach committed security evidence. `doc/fix/security/**` is written by a
// report generator, but a contributor can also commit a report by hand, and historical reports predate the
// redaction the generator now applies.
//
// It reuses `secret-patterns.ts` rather than declaring its own patterns, so the scan and the runner's
// redaction cannot disagree about what a credential looks like. A finding records the rule id and position
// only: the matched text is a credential, and printing it would copy the leak into the log that reports it.
import path from "node:path"
import { SECRET_RULES, isMasked } from "./secret-patterns"

export type Finding = { readonly file: string; readonly line: number; readonly rule: string }

/** Evidence formats that are text. Screenshots and other binary evidence cannot match these shapes. */
const TEXT = /\.(?:json|md|xml|txt|log|ya?ml)$/i

export function scanText(file: string, text: string): Finding[] {
  return text.split("\n").flatMap((line, index) =>
    SECRET_RULES.flatMap((rule) =>
      [...line.matchAll(rule.pattern)].some((match) => !isMasked(match[0]))
        ? [{ file, line: index + 1, rule: rule.id }]
        : [],
    ),
  )
}

/**
 * Scans the evidence files Git tracks, so a report a contributor is still writing never fails the check.
 * Paths are reported relative to `root` with forward slashes, the same form the rest of the reports use.
 */
export async function scanRepository(root: string): Promise<Finding[]> {
  const listed = Bun.spawnSync({ cmd: ["git", "ls-files", "doc/fix/security"], cwd: root, stdout: "pipe", stderr: "pipe" })
  if (listed.exitCode !== 0) throw new Error(`evidence-scan: git ls-files failed: ${listed.stderr.toString().trim()}`)
  const files = listed.stdout
    .toString()
    .split("\n")
    .filter((file) => TEXT.test(file))
  const scanned = await Promise.all(
    files.map(async (file) =>
      scanText(file.replaceAll("\\", "/"), await Bun.file(path.join(root, file)).text()),
    ),
  )
  return scanned.flat()
}
