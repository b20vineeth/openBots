import { expect, story } from "../../storybook/playwright/story"

/**
 * One reply is one card. A turn that ran as several model steps must not draw a border between its
 * sections, so only the last row of the reply owns a bottom edge.
 */
story("draws a single outline around a multi-step assistant reply", async ({ mount }) => {
  const page = (await mount("current-session-terminal-work--fixed-and-passed")).page()
  const cards = page.locator('[data-slot="session-turn-assistant-content"]')

  await expect(cards.first()).toBeVisible()

  const rows = page.locator('[data-timeline-row="AssistantPart"]')

  const joined = await rows.evaluateAll((elements) =>
    elements.map((element) => element.hasAttribute("data-assistant-joined")),
  )

  expect(joined.length).toBeGreaterThan(1)
  expect(joined.slice(1).every(Boolean)).toBe(true)

  const edges = await cards.evaluateAll((elements) =>
    elements.map((element) => {
      const style = getComputedStyle(element)

      return {
        top: style.borderTopColor,
        bottom: style.borderBottomColor,
        radius: style.borderRadius,
      }
    }),
  )

  const visible = (color: string) => color !== "rgba(0, 0, 0, 0)"

  expect(edges.filter((edge) => visible(edge.bottom))).toHaveLength(1)
  expect(edges.filter((edge) => visible(edge.top))).toHaveLength(1)
  expect(visible(edges.at(-1)?.bottom ?? "transparent")).toBe(true)
  // Only the closing row rounds its bottom, so the card reads as one container.
  expect(edges.at(-1)?.radius).toContain("0px 0px 14px 14px")
})

/**
 * The card owns the outline, so the tools it contains must not draw a second border of their own.
 * Their content keeps a neutral fill, which is what separates a command from its output.
 */
story("keeps tool surfaces flat inside the reply card", async ({ mount }) => {
  const page = (await mount("current-session-terminal-work--fixed-and-passed")).page()
  const card = page.locator('[data-slot="session-turn-assistant-content"]').first()

  await expect(card).toBeVisible()

  const borders = await card
    .locator(
      '[data-component="bash-output"], [data-component="file-activity"], [data-component="accordion"] [data-slot="accordion-trigger"]',
    )
    .evaluateAll((elements) =>
      elements.map((element) => {
        const style = getComputedStyle(element)

        return { top: style.borderTopColor, left: style.borderLeftColor, bottom: style.borderBottomColor }
      }),
    )

  expect(borders.length).toBeGreaterThan(0)
  expect(borders.every((border) => border.top === "rgba(0, 0, 0, 0)")).toBe(true)
  expect(borders.every((border) => border.left === "rgba(0, 0, 0, 0)")).toBe(true)
  expect(borders.every((border) => border.bottom === "rgba(0, 0, 0, 0)")).toBe(true)

  await expect(page.locator('[data-slot="session-turn-message-header"][data-role="assistant"]')).toHaveCount(1)
})

/** Given a reply whose text is Markdown, the assistant card sets one compact rhythm. */
story("keeps markdown rhythm compact inside the reply card", async ({ mount }) => {
  const page = (await mount("current-session-terminal-work--fixed-and-passed")).page()
  const markdown = page.locator('[data-slot="session-turn-assistant-content"] [data-component="markdown"]').first()

  await expect(markdown).toBeVisible()

  const rhythm = await markdown.evaluate((root) => {
    const probe = document.createElement("div")

    probe.innerHTML =
      "<div data-markdown-block><p>one</p><p>two</p></div><div data-markdown-block><h2>head</h2><ul><li>a</li><li>b</li></ul><pre><code>x</code></pre><blockquote><p>q</p></blockquote></div>"
    root.append(probe)

    const read = (selector: string) => {
      const element = probe.querySelector(selector)

      return element ? getComputedStyle(element) : undefined
    }

    const result = {
      paragraph: read("p:nth-of-type(2)")?.marginBottom,
      headingTop: read("h2")?.marginTop,
      headingBottom: read("h2")?.marginBottom,
      listTop: read("ul")?.marginTop,
      listIndent: read("ul")?.paddingInlineStart,
      itemGap: read("li:nth-of-type(2)")?.marginBottom,
      codeBlock: read("pre")?.marginTop,
      quote: read("blockquote")?.marginTop,
    }

    probe.remove()

    return result
  })

  expect(rhythm.paragraph).toBe("6px")
  expect(rhythm.headingTop).toBe("14px")
  expect(rhythm.headingBottom).toBe("6px")
  expect(rhythm.listTop).toBe("6px")
  expect(rhythm.listIndent).toBe("22px")
  expect(rhythm.itemGap).toBe("2px")
  expect(rhythm.codeBlock).toBe("8px")
  expect(rhythm.quote).toBe("8px")
})
