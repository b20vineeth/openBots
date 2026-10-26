import { describe, it, expect } from "bun:test"
import { readFileSync, existsSync } from "node:fs"
import { resolve } from "node:path"

describe("@openbots/ui semantic tokens & design system verification", () => {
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

  it("contains complete dark semantic tokens", () => {
    const darkCss = readFileSync(resolve(root, "src/themes/mercury-dark.css"), "utf8")
    // Surfaces & Canvas
    expect(darkCss).toContain("--ob-canvas:")
    expect(darkCss).toContain("--ob-canvas-sidebar:")
    expect(darkCss).toContain("--ob-surface:")
    expect(darkCss).toContain("--ob-surface-card:")
    expect(darkCss).toContain("--ob-surface-elevated:")
    expect(darkCss).toContain("--ob-surface-control:")
    // Typography / Text
    expect(darkCss).toContain("--ob-text-primary:")
    expect(darkCss).toContain("--ob-text-secondary:")
    expect(darkCss).toContain("--ob-text-muted:")
    // Borders
    expect(darkCss).toContain("--ob-border:")
    expect(darkCss).toContain("--ob-border-subtle:")
    expect(darkCss).toContain("--ob-border-focus:")
    // Actions & Accents
    expect(darkCss).toContain("--ob-primary:")
    expect(darkCss).toContain("--ob-primary-hover:")
    expect(darkCss).toContain("--ob-primary-pressed:")
    expect(darkCss).toContain("--ob-accent-primary:")
    // Feedback
    expect(darkCss).toContain("--ob-state-error:")
    expect(darkCss).toContain("--ob-state-success:")
    expect(darkCss).toContain("--ob-state-warning:")
    expect(darkCss).toContain("--ob-state-info:")
  })

  it("contains complete light semantic tokens", () => {
    const lightCss = readFileSync(resolve(root, "src/themes/mercury-light.css"), "utf8")
    // Surfaces & Canvas
    expect(lightCss).toContain("--ob-canvas:")
    expect(lightCss).toContain("--ob-canvas-sidebar:")
    expect(lightCss).toContain("--ob-surface:")
    expect(lightCss).toContain("--ob-surface-card:")
    expect(lightCss).toContain("--ob-surface-elevated:")
    expect(lightCss).toContain("--ob-surface-control:")
    // Typography / Text
    expect(lightCss).toContain("--ob-text-primary:")
    expect(lightCss).toContain("--ob-text-secondary:")
    expect(lightCss).toContain("--ob-text-muted:")
    // Borders
    expect(lightCss).toContain("--ob-border:")
    expect(lightCss).toContain("--ob-border-subtle:")
    expect(lightCss).toContain("--ob-border-focus:")
    // Actions & Accents
    expect(lightCss).toContain("--ob-primary:")
    expect(lightCss).toContain("--ob-primary-hover:")
    expect(lightCss).toContain("--ob-primary-pressed:")
    expect(lightCss).toContain("--ob-accent-primary:")
    // Feedback
    expect(lightCss).toContain("--ob-state-error:")
    expect(lightCss).toContain("--ob-state-success:")
    expect(lightCss).toContain("--ob-state-warning:")
    expect(lightCss).toContain("--ob-state-info:")
  })

  it("verifies typography fallbacks and scale definitions", () => {
    const typoCss = readFileSync(resolve(root, "src/tokens/typography.css"), "utf8")
    expect(typoCss).toContain("--ob-font-sans:")
    expect(typoCss).toContain("Inter")
    expect(typoCss).toContain("-apple-system")
    expect(typoCss).toContain("BlinkMacSystemFont")
    expect(typoCss).toContain("Segoe UI")
    expect(typoCss).toContain("--ob-font-mono:")
    expect(typoCss).toContain("JetBrains Mono")
    expect(typoCss).toContain("--ob-font-size-body:")
  })

  it("verifies spacing scale, radius and motion reduced-motion safety", () => {
    const motionCss = readFileSync(resolve(root, "src/tokens/motion.css"), "utf8")
    expect(motionCss).toContain("@media (prefers-reduced-motion: reduce)")
    expect(motionCss).toContain("--ob-duration-fast: 0ms;")

    const radiusCss = readFileSync(resolve(root, "src/tokens/radius.css"), "utf8")
    expect(radiusCss).toContain("--ob-radius-sm: 4px;")
    expect(radiusCss).toContain("--ob-radius-md: 8px;")

    const spacingCss = readFileSync(resolve(root, "src/tokens/spacing.css"), "utf8")
    expect(spacingCss).toContain("--ob-space-1: 0.25rem;")
    expect(spacingCss).toContain("--ob-space-2: 0.5rem;")
    expect(spacingCss).toContain("--ob-space-4: 1rem;")
  })

  it("preserves backward compatibility aliases in colors.css", () => {
    const colorsCss = readFileSync(resolve(root, "src/tokens/colors.css"), "utf8")
    expect(colorsCss).toContain("--color-settings-canvas-base: var(--ob-canvas);")
    expect(colorsCss).toContain("--color-settings-canvas-sidebar: var(--ob-canvas-sidebar);")
    expect(colorsCss).toContain("--color-settings-surface-card: var(--ob-surface-card);")
    expect(colorsCss).toContain("--color-settings-text-primary: var(--ob-text-primary);")
    expect(colorsCss).toContain("--color-settings-text-secondary: var(--ob-text-secondary);")
    expect(colorsCss).toContain("--color-settings-border-subtle: var(--ob-border-subtle);")
  })
})
