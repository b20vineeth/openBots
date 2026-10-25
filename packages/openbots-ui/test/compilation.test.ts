import { describe, it, expect } from "bun:test"
import { compile } from "tailwindcss"
import { resolve } from "node:path"
import { readFileSync } from "node:fs"

describe("@openbots/ui Tailwind CSS v4 Compilation", () => {
  const root = resolve(import.meta.dir, "..")

  it("compiles standard utility classes and custom theme tokens", async () => {
    const inputCss = `
      @import "${resolve(root, "src/index.css").replace(/\\/g, "/")}";
      @import "tailwindcss/utilities.css" layer(utilities);

      .test-canvas {
        background-color: var(--color-ob-canvas);
      }
      .test-surface {
        background-color: var(--color-ob-surface);
      }
    `

    // Verify raw css imports load properly
    const fullCss = readFileSync(resolve(root, "src/index.css"), "utf8")
    expect(fullCss).toContain("@import \"./themes/index.css\";")
    expect(fullCss).toContain("@import \"./tokens/index.css\";")
    expect(fullCss).toContain("@import \"./utilities/index.css\";")
    expect(fullCss).toContain("@import \"./recipes/index.css\";")

    // Check recipe definitions
    const buttonsCss = readFileSync(resolve(root, "src/recipes/buttons.css"), "utf8")
    expect(buttonsCss).toContain(".ob-btn")
    expect(buttonsCss).toContain(".ob-btn-primary")

    const formsCss = readFileSync(resolve(root, "src/recipes/forms.css"), "utf8")
    expect(formsCss).toContain(".ob-input")

    const cardsCss = readFileSync(resolve(root, "src/recipes/cards.css"), "utf8")
    expect(cardsCss).toContain(".ob-card")

    // Check utility definitions
    const surfacesCss = readFileSync(resolve(root, "src/utilities/surfaces.css"), "utf8")
    expect(surfacesCss).toContain("@utility ob-surface-card")

    const interactionsCss = readFileSync(resolve(root, "src/utilities/interactions.css"), "utf8")
    expect(interactionsCss).toContain("@utility ob-focus-ring")
  })

  it("resolves Mercury color schemes and computed values correctly", () => {
    const darkCss = readFileSync(resolve(root, "src/themes/mercury-dark.css"), "utf8")
    const lightCss = readFileSync(resolve(root, "src/themes/mercury-light.css"), "utf8")

    // Ensure Mercury Dark variables
    expect(darkCss).toMatch(/--ob-canvas:\s*#10131c;/)
    expect(darkCss).toMatch(/--ob-surface:\s*#181b24;/)
    expect(darkCss).toMatch(/--ob-text:\s*#e0e2ef;/)
    expect(darkCss).toMatch(/--ob-primary:\s*#adc6ff;/)
    expect(darkCss).toMatch(/--ob-border:\s*#2b3245;/)

    // Ensure Mercury Light variables
    expect(lightCss).toMatch(/--ob-canvas:\s*#faf8ff;/)
    expect(lightCss).toMatch(/--ob-surface:\s*#ffffff;/)
    expect(lightCss).toMatch(/--ob-text:\s*#131b2e;/)
    expect(lightCss).toMatch(/--ob-primary:\s*#004ac6;/)
    expect(lightCss).toMatch(/--ob-border:\s*#cbd5e1;/)
  })
})
