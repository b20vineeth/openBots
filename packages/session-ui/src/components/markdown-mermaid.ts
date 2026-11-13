let loaded: ReturnType<typeof loadMermaid> | undefined

let sequence = 0

export async function renderMermaidSvg(source: string) {
  const mermaid = await (loaded ??= loadMermaid())

  if (!(await mermaid.parse(source, { suppressErrors: true }))) return

  return (await mermaid.render(`markdown-mermaid-${sequence++}`, source)).svg
}

function token(style: CSSStyleDeclaration, name: string, fallback: string) {
  return style.getPropertyValue(name).trim() || fallback
}

async function loadMermaid() {
  const { default: mermaid } = await import("mermaid")
  const scheme = document.documentElement.dataset.colorScheme === "light" ? "light" : "dark"
  const style = getComputedStyle(document.documentElement)

  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: scheme === "light" ? "base" : "dark",
    // The base theme reads the app's own tokens, so a diagram sits in the message instead of
    // arriving with Mermaid's default lavender palette.
    themeVariables:
      scheme === "light"
        ? {
            background: "transparent",
            primaryColor: token(style, "--v2-background-bg-layer-01", "#ffffff"),
            primaryBorderColor: token(style, "--v2-border-border-muted", "#d4d4d8"),
            primaryTextColor: token(style, "--v2-text-text-base", "#18181b"),
            secondaryColor: token(style, "--v2-background-bg-layer-02", "#fafafa"),
            secondaryBorderColor: token(style, "--v2-border-border-muted", "#e4e4e7"),
            tertiaryColor: token(style, "--v2-background-bg-layer-01", "#ffffff"),
            lineColor: token(style, "--v2-border-border-strong", "#a1a1aa"),
            fontFamily: token(style, "--font-family-sans", "sans-serif"),
          }
        : undefined,
    flowchart: { htmlLabels: false },
  })

  return mermaid
}
