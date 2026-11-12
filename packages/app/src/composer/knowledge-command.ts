import type { CommandOption } from "@/shell/commands/command"

/** The slash name the composer lists for the knowledge picker. */
export const KNOWLEDGE_SLASH = "knowledge"

export type KnowledgeMode = "browse" | "search" | "add" | "list"

/**
 * `/knowledge` opens the picker that attaches knowledge to the current prompt. Its subcommands only
 * choose what the picker starts on, so they share one registration and one argument-bearing slash.
 */
export function knowledgeCommands(input: {
  title: string
  description: string
  category: string
  open: (input?: string) => void | Promise<void>
}): CommandOption[] {
  return [
    {
      id: "knowledge.open",
      title: input.title,
      description: input.description,
      category: input.category,
      slash: KNOWLEDGE_SLASH,
      slashArguments: true,
      onSelect: (_source, argumentsText) => input.open(argumentsText),
    },
  ]
}

/** `/knowledge search <text>`, `/knowledge add`, `/knowledge list`, or a bare search term. */
export function parseKnowledgeArguments(input?: string): { mode: KnowledgeMode; query: string } {
  const value = (input ?? "").trim()

  if (!value) return { mode: "browse", query: "" }

  const [command, ...rest] = value.split(/\s+/)
  const query = rest.join(" ")

  if (command === "search") return { mode: "search", query }
  if (command === "add") return { mode: "add", query: "" }
  if (command === "list") return { mode: "list", query: "" }

  return { mode: "search", query: value }
}
