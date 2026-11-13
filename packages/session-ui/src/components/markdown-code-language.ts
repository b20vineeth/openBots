export * as MarkdownCodeLanguage from "./markdown-code-language"

const languageLabels: Record<string, string> = {
  bash: "Bash",
  css: "CSS",
  dockerfile: "Dockerfile",
  html: "HTML",
  java: "Java",
  js: "JavaScript",
  javascript: "JavaScript",
  json: "JSON",
  jsx: "JSX",
  md: "Markdown",
  markdown: "Markdown",
  powershell: "PowerShell",
  ps1: "PowerShell",
  py: "Python",
  python: "Python",
  sh: "Shell",
  shell: "Shell",
  sql: "SQL",
  ts: "TypeScript",
  tsx: "TSX",
  typescript: "TypeScript",
  xml: "XML",
  yaml: "YAML",
  yml: "YAML",
}

/**
 * The label a reader sees above a block. A block with no fence, or a fence the highlighter does not
 * know, stays "Text": naming it after a language would claim it can run as one.
 */
export function codeLanguageLabel(language: string | undefined) {
  const key = language?.trim().toLowerCase()

  if (!key || key === "text" || key === "plaintext" || key === "txt") return "Text"
  return languageLabels[key] ?? key.charAt(0).toUpperCase() + key.slice(1)
}
