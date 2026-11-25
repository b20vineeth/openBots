import { chromium } from "@playwright/test"
import type { FullConfig } from "@playwright/test"

/**
 * Storybook answers HTTP on `/` long before its preview can render a story: the preview bundle is
 * built and Vite optimizes dependencies on the first iframe request. Playwright only waits for the
 * server URL, so on a cold start the tests race that work and either time out or lose their
 * navigation when Vite reloads the document. Rendering one story here turns startup into a
 * precondition: one navigation, and a wait sized for a cold build rather than for a rendered page.
 */
export default async function warmPreview(config: FullConfig) {
  const baseURL = config.projects[0]?.use.baseURL ?? "http://127.0.0.1:6006"
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    const index = await page.request.get(`${baseURL}/index.json`).then((response) => response.json())
    const entries: Record<string, { type?: string }> = index?.entries ?? {}
    // Docs entries render the docs template rather than a component, so warm on a real story.
    const id = Object.entries(entries).find(([, entry]) => entry.type === "story")?.[0]
    if (id === undefined) throw new Error(`Storybook served no stories at ${baseURL}/index.json`)
    // The navigation itself waits for the cold preview bundle, so it needs the same cold-build deadline as
    // the render below; Playwright's 30 s default expires while Vite is still optimizing dependencies.
    await page.goto(`${baseURL}/iframe.html?id=${id}&viewMode=story`, { timeout: 300_000 })
    // Reloading repeatedly while the bundle is building keeps restarting the work, so this waits on
    // one load with a deadline that covers a cold build.
    await page.locator("#storybook-root > *").first().waitFor({ state: "attached", timeout: 300_000 })
  } finally {
    await browser.close()
  }
}
