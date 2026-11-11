import { expect, test, type Locator, type Page } from "@playwright/test"
import { NO_PROVIDER } from "../utils/app"
import { openSettings, type WorkspaceInput } from "../utils/workspace"

const directory = "C:/Projects/mcp-modal"

// The MCP page needs a connected server, so every test boots the same workspace and opens the add dialog.
async function openAdd(page: Page, input: Partial<WorkspaceInput> = {}) {
  const opened = await openSettings(page, {
    name: "MCP modal",
    directory,
    provider: NO_PROVIDER,
    mcp: [],
    ...input,
  })
  await opened.settings.getByRole("tab", { name: "MCP Servers", exact: true }).first().click()
  const add = opened.settings.getByRole("button", { name: /Add MCP Server/ })
  await expect(add).toBeVisible()
  await add.click()

  const dialog = page.getByRole("dialog", { name: "Add MCP Server", exact: true })
  await expect(dialog).toBeVisible()

  return { ...opened, add, dialog }
}

// Each label carries its hint, so field names match by their leading text.
const field = (dialog: Locator, name: RegExp) => dialog.getByRole("textbox", { name })

async function fillStdio(dialog: Locator) {
  await field(dialog, /Server Name/).fill("filesystem")
  await field(dialog, /Command/).fill("npx")
  await field(dialog, /Arguments/).fill("-y @modelcontextprotocol/server-filesystem")
}

async function selectTransport(dialog: Locator, option: "stdio" | "Remote") {
  await dialog.getByRole("button", { name: "Transport", exact: true }).click()
  await dialog.getByRole("option", { name: option, exact: true }).click()
}

// Records configuration writes and connection attempts, which are the only writes this dialog is allowed to make.
function record(page: Page) {
  const calls: { method: string; path: string; body?: unknown }[] = []
  page.on("request", (request) => {
    const url = new URL(request.url())
    if (request.method() === "GET") return
    if (!url.pathname.startsWith("/api/mcp/") && !url.pathname.startsWith("/api/experimental/mcp/")) return
    calls.push({
      method: request.method(),
      path: url.pathname,
      body: request.postData() ? request.postDataJSON() : undefined,
    })
  })

  return calls
}

const board = (page: Page) => page.locator('[data-slot="global-dialog-panel"]')
const body = (page: Page) => page.locator('[data-slot="global-dialog-body"]')

test.describe("add mcp server dialog at 1366x768", () => {
  test.use({ viewport: { width: 1366, height: 768 } })

  test("keeps a 640px panel with 24px padding, 40px controls, and one body scroll region", async ({ page }) => {
    // The panel scales in on mount, so reduced motion keeps the measured box exact.
    await page.emulateMedia({ reducedMotion: "reduce" })
    const { dialog } = await openAdd(page)
    const panel = board(page)
    const scroller = body(page)
    const header = page.locator('[data-slot="global-dialog-header"]')
    const footer = page.locator('[data-slot="global-dialog-footer"]')

    expect(await panel.evaluate((element) => getComputedStyle(element).width)).toBe("640px")
    expect(await panel.evaluate((element) => getComputedStyle(element).borderRadius)).toBe("14px")
    expect(await scroller.evaluate((element) => getComputedStyle(element).padding)).toBe("24px")
    expect(await scroller.evaluate((element) => getComputedStyle(element).rowGap)).toBe("16px")
    expect(await scroller.evaluate((element) => getComputedStyle(element).overflowY)).toBe("auto")
    expect(await scroller.evaluate((element) => element.querySelectorAll(".overflow-y-auto").length)).toBe(0)
    expect(await footer.evaluate((element) => getComputedStyle(element).borderTopWidth)).toBe("1px")
    await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeInViewport()

    // The header and footer stay outside the scroller on the target size and on a smaller window.
    for (const viewport of [
      { width: 1366, height: 768 },
      { width: 1024, height: 600 },
    ]) {
      await page.setViewportSize(viewport)
      const box = (await panel.boundingBox())!
      expect(box.width).toBeLessThanOrEqual(641)
      expect(box.height).toBeLessThanOrEqual(viewport.height * 0.9 + 1)
      await expect(header).toBeInViewport()
      await expect(footer).toBeInViewport()
      const overflow = await scroller.evaluate((element) => element.scrollHeight - element.clientHeight)
      expect(overflow).toBeGreaterThan(0)
    }

    const heights = await dialog
      .locator("input")
      .evaluateAll((inputs) => inputs.map((input) => input.getBoundingClientRect().height))
    expect(heights.length).toBeGreaterThan(0)
    expect(heights.every((height) => height === 40)).toBe(true)
  })

  test("keeps validation quiet until the first submit and then explains each field", async ({ page }) => {
    const { dialog } = await openAdd(page, {
      configEntries: [
        {
          type: "document",
          path: "/home/user/.config/openbots/openbots.jsonc",
          info: { mcp: { servers: { filesystem: { type: "local", command: ["npx"] } } } },
        },
      ],
    })
    const name = field(dialog, /Server Name/)

    await expect(dialog.getByRole("alert")).toHaveCount(0)
    await dialog.getByRole("button", { name: "Save", exact: true }).click()
    await expect(dialog.getByRole("alert").filter({ hasText: "Enter a server name." })).toBeVisible()
    await expect(dialog.getByRole("alert").filter({ hasText: "Enter the command that starts this server." })).toBeVisible()

    await name.fill("filesystem")
    await expect(dialog.getByRole("alert").filter({ hasText: "A server with this name is already configured here." })).toBeVisible()

    await name.fill("release-tools")
    await selectTransport(dialog, "Remote")
    await field(dialog, /Server URL/).fill("ftp://example.com/mcp")
    await dialog.getByRole("button", { name: "Save", exact: true }).click()
    await expect(dialog.getByRole("alert").filter({ hasText: "Use an http or https URL." })).toBeVisible()
    await expect(dialog).toBeVisible()
  })

  test("shows the fields for each supported transport and preserves typed values across a switch", async ({ page }) => {
    const { dialog } = await openAdd(page)

    await field(dialog, /Command/).fill("npx")
    await dialog.getByRole("button", { name: "Transport", exact: true }).click()
    // Only the transports the backend understands are offered.
    await expect(dialog.getByRole("option")).toHaveCount(2)
    await dialog.getByRole("option", { name: "Remote", exact: true }).click()

    await expect(field(dialog, /Command/)).toBeHidden()
    await expect(field(dialog, /Arguments/)).toBeHidden()
    await expect(field(dialog, /Working directory/)).toBeHidden()
    await expect(field(dialog, /Server URL/)).toBeVisible()

    await selectTransport(dialog, "stdio")
    await expect(field(dialog, /Command/)).toHaveValue("npx")
    await expect(field(dialog, /Server URL/)).toBeHidden()
  })

  test("saves configuration without starting the server", async ({ page }) => {
    const calls = record(page)
    const { dialog } = await openAdd(page)

    await fillStdio(dialog)
    await dialog.getByRole("button", { name: "Save", exact: true }).click()
    await expect(dialog).toBeHidden()

    expect(calls).toEqual([
      {
        method: "PUT",
        path: "/api/mcp/filesystem",
        body: {
          config: {
            type: "local",
            command: ["npx", "-y", "@modelcontextprotocol/server-filesystem"],
            disabled: true,
          },
          scope: "global",
        },
      },
    ])
  })

  test("saves and connects, reporting only the connection the backend confirmed", async ({ page }) => {
    const calls = record(page)
    const { dialog } = await openAdd(page)

    await fillStdio(dialog)
    await dialog.getByRole("button", { name: "Save & Connect", exact: true }).click()

    // Toasts auto-dismiss, so the confirmation is polled from the click rather than after the exit animation.
    await expect(page.getByText(/Connected to filesystem/)).toBeVisible()
    await expect(dialog).toBeHidden()

    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      "PUT /api/mcp/filesystem",
      "POST /api/experimental/mcp/filesystem/connect",
    ])
  })

  test("stays open and reports a refused connection", async ({ page }) => {
    const { dialog } = await openAdd(page, {
      onMcpAction: () => ({ status: "failed", error: "Streamable HTTP error: 404 Not Found" }),
    })

    await fillStdio(dialog)
    await dialog.getByRole("button", { name: "Save & Connect", exact: true }).click()
    await expect(
      dialog.getByRole("alert").filter({ hasText: "filesystem: Streamable HTTP error: 404 Not Found" }),
    ).toBeVisible()
    await expect(dialog).toBeVisible()
    await expect(page.getByText(/Connected to filesystem/)).toHaveCount(0)
  })

  test("focuses the name field, closes on Escape, and returns focus to the page action", async ({ page }) => {
    const { dialog, add } = await openAdd(page)

    await expect(field(dialog, /Server Name/)).toBeFocused()
    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden()
    await expect(add).toBeFocused()
  })

  test("renders both themes and captures them", async ({ page }) => {
    const { dialog } = await openAdd(page)
    await fillStdio(dialog)

    const primary = dialog.getByRole("button", { name: "Save & Connect", exact: true })
    const accent = () =>
      page.evaluate(() => {
        const probe = document.createElement("div")
        probe.style.backgroundColor = "var(--v2-background-bg-accent)"
        document.body.append(probe)
        const color = getComputedStyle(probe).backgroundColor
        probe.remove()
        return color
      })

    for (const scheme of ["light", "dark"] as const) {
      await page.evaluate((value) => {
        document.documentElement.setAttribute("data-color-scheme", value)
        document.documentElement.setAttribute("data-theme", value)
      }, scheme)
      await expect(page.locator("html")).toHaveAttribute("data-color-scheme", scheme)
      // Theme tokens cross-fade, so wait for the primary action to settle before capturing.
      await expect
        .poll(() => primary.evaluate((element) => getComputedStyle(element).backgroundColor))
        .toBe(await accent())
      await page.screenshot({ path: `../../doc/mcp_server_dialog_${scheme}.png` })
    }
  })
})
