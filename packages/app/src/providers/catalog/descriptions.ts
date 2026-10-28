// Short, one-line provider copy for the settings page and the connect dialog. Providers without
// curated copy omit the line rather than inventing a claim about them.
const DESCRIPTIONS = {
  anthropic: "dialog.provider.anthropic.note",
  openai: "dialog.provider.openai.note",
  google: "dialog.provider.google.note",
  openrouter: "dialog.provider.openrouter.note",
  lmstudio: "dialog.provider.lmstudio.note",
  vercel: "dialog.provider.vercel.note",
  abacus: "dialog.provider.abacus.note",
  "302ai": "dialog.provider.302ai.note",
  opencode: "dialog.provider.opencode.note",
  _custom: "dialog.provider.custom.note",
} as const

export function providerDescriptionKey(id: string) {
  if (id.startsWith("github-copilot")) return "dialog.provider.copilot.note"
  return DESCRIPTIONS[id as keyof typeof DESCRIPTIONS]
}
