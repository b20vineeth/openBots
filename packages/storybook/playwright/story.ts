import { expect, test } from "@playwright/test"
import type { Locator } from "@playwright/test"

export { expect }

/**
 * The dev server URL of a source module, in the form Vite rewrites imports to. A different spelling, such as
 * `/@fs//Users/...`, loads a second instance of the module, whose contexts the rest of the page never provides.
 */
export const sourceURL = (url: URL) => `/@fs${url.pathname}`

export const story = test.extend<{
  mount: (
    id: string,
    options?: { args?: Record<string, string | boolean>; globals?: Record<string, string> },
  ) => Promise<Locator>
}>({
  mount: async ({ page }, use) => {
    await use(async (id, options) => {
      const query = new URLSearchParams({ id, viewMode: "story" })
      if (options?.args) {
        query.set(
          "args",
          Object.entries(options.args)
            .map(([key, value]) => `${key}:${value}`)
            .join(";"),
        )
      }
      // No test reads addon-a11y results, so skip its axe run after every render. Switching preview.tsx to
      // `a11y.test: "error"` would therefore not be enforced by these tests. Caller globals still win.
      query.set(
        "globals",
        Object.entries({ "a11y.manual": "!true", ...options?.globals })
          .map(([key, value]) => `${key}:${value}`)
          .join(";"),
      )
      const navigate = () => page.goto(`/iframe.html?${query}`)
      // A Vite dependency reload replaces the document while the navigation is in flight, and the
      // browser reports that as an aborted navigation rather than a page failure. The reload has
      // finished by the time the error arrives, so the navigation is attempted once more; a real
      // navigation failure still surfaces from the second attempt.
      await navigate().catch((error: unknown) => {
        if (!/ERR_ABORTED|frame was detached/i.test(String(error))) throw error
        return navigate()
      })
      const root = page.locator("#storybook-root")
      await expect(root).toBeVisible({ timeout: 30_000 })
      return root
    })
  },
})
