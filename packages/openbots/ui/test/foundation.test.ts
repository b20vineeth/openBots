import { describe, it, expect } from "bun:test"
import { readFileSync, existsSync } from "node:fs"
import { resolve } from "node:path"

describe("@openbots/ui package foundation", () => {
  const root = resolve(import.meta.dir, "..")

  it("exports package.json and subpaths properly", () => {
    const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"))
    expect(pkg.name).toBe("@openbots/ui")
    expect(pkg.exports["./styles"]).toBe("./src/index.css")
    expect(pkg.exports["./themes"]).toBe("./src/themes/index.css")
    expect(pkg.exports["./tokens"]).toBe("./src/tokens/index.css")
    expect(pkg.exports["./utilities"]).toBe("./src/utilities/index.css")
    expect(pkg.exports["./recipes"]).toBe("./src/recipes/index.css")
    expect(pkg.exports["."]).toBe("./src/index.ts")
  })

  it("verifies all exported CSS files exist", () => {
    expect(existsSync(resolve(root, "src/index.css"))).toBe(true)
    expect(existsSync(resolve(root, "src/index.ts"))).toBe(true)
    expect(existsSync(resolve(root, "src/themes/index.css"))).toBe(true)
    expect(existsSync(resolve(root, "src/themes/mercury-dark.css"))).toBe(true)
    expect(existsSync(resolve(root, "src/themes/mercury-light.css"))).toBe(true)
    expect(existsSync(resolve(root, "src/tokens/index.css"))).toBe(true)
    expect(existsSync(resolve(root, "src/tokens/colors.css"))).toBe(true)
    expect(existsSync(resolve(root, "src/tokens/typography.css"))).toBe(true)
    expect(existsSync(resolve(root, "src/tokens/spacing.css"))).toBe(true)
    expect(existsSync(resolve(root, "src/tokens/radius.css"))).toBe(true)
    expect(existsSync(resolve(root, "src/tokens/elevation.css"))).toBe(true)
    expect(existsSync(resolve(root, "src/tokens/motion.css"))).toBe(true)
    expect(existsSync(resolve(root, "src/utilities/index.css"))).toBe(true)
    expect(existsSync(resolve(root, "src/utilities/layout.css"))).toBe(true)
    expect(existsSync(resolve(root, "src/utilities/surfaces.css"))).toBe(true)
    expect(existsSync(resolve(root, "src/utilities/interactions.css"))).toBe(true)
    expect(existsSync(resolve(root, "src/utilities/accessibility.css"))).toBe(true)
    expect(existsSync(resolve(root, "src/recipes/index.css"))).toBe(true)
    expect(existsSync(resolve(root, "src/recipes/buttons.css"))).toBe(true)
    expect(existsSync(resolve(root, "src/recipes/forms.css"))).toBe(true)
    expect(existsSync(resolve(root, "src/recipes/cards.css"))).toBe(true)
    expect(existsSync(resolve(root, "src/recipes/navigation.css"))).toBe(true)
    expect(existsSync(resolve(root, "src/recipes/badges.css"))).toBe(true)
    expect(existsSync(resolve(root, "src/recipes/overlays.css"))).toBe(true)
  })

  it("contains Mercury Dark tokens matching canonical specs", () => {
    const darkCss = readFileSync(resolve(root, "src/themes/mercury-dark.css"), "utf8")
    expect(darkCss).toContain("--ob-canvas: #10131c;")
    expect(darkCss).toContain("--ob-surface: #181b24;")
    expect(darkCss).toContain("--ob-primary: #adc6ff;")
    expect(darkCss).toContain("--ob-accent-ai: #c084fc;")
  })

  it("contains Mercury Light tokens matching canonical specs", () => {
    const lightCss = readFileSync(resolve(root, "src/themes/mercury-light.css"), "utf8")
    expect(lightCss).toContain("--ob-canvas: #faf8ff;")
    expect(lightCss).toContain("--ob-surface: #ffffff;")
    expect(lightCss).toContain("--ob-primary: #1263f1;")
    expect(lightCss).toContain("--ob-accent-ai: #7c3aed;")
  })
})
