import { readFileSync } from "node:fs"
import path from "node:path"
import type { Reporter, TestCase, TestResult } from "@playwright/test/reporter"
import { captureEvidence } from "./evidence"

/**
 * Keeps the screenshot Playwright takes on failure in the same evidence tree as the explicit steps.
 * The feature comes from the config that loaded this reporter; the test case is the test's own title.
 */
export default class EvidenceReporter implements Reporter {
  constructor(private readonly options: { feature?: string } = {}) {}

  async onTestEnd(test: TestCase, result: TestResult) {
    if (result.status === "passed" || result.status === "skipped") return

    for (const attachment of result.attachments) {
      if (attachment.contentType !== "image/png" || attachment.path === undefined) continue
      await captureEvidence({
        name: "failure",
        feature: this.options.feature ?? featureOf(test.location.file),
        testCaseID: test.title,
        executionID: test.id,
        outcome: "failed",
        phase: "failure",
        note: result.error?.message,
        image: readFileSync(attachment.path),
        source: "window",
      })
    }
  }
}

function featureOf(file: string) {
  return path.basename(path.dirname(file))
}
