export * as SessionSystemPrompt from "./system-prompt.js"

import PROMPT from "./runner/prompt/system.txt"

export function make(tools: string[]) {
  return render(PROMPT, tools)
}

export function render(prompt: string, tools: string[]) {
  const instructions: string[] = []
  if (tools.includes("shell")) {
    instructions.push(
      "- Prefer dedicated tools over shell commands; fall back to the shell when a tool cannot do what you need.",
      "- Do not chain shell commands with separators like `echo \"====\";` or `printf '---'`; the output becomes noisy in a way that makes the user's side of the conversation worse.",
    )
  }
  if (tools.includes("write")) {
    instructions.push(
      "- Use the write tool to create files or completely replace their content. Prefer using the edit tool for targeted changes.",
    )
  }
  if (tools.includes("edit")) {
    instructions.push(
      "- Use the edit tool for targeted changes to existing text files. It replaces the exact text in `oldString` with `newString`, and the values must differ. By default, `oldString` must occur exactly once. If it occurs multiple times, include more surrounding context to make it unique or set `replaceAll` to true to replace every occurrence.",
    )
  }
  return renderPlanning(
    prompt.replace("${openbots_TOOL_GUIDANCE}", instructions.join("\n")),
    tools.includes("todowrite"),
  )
}

// The agent decides whether a request needs a plan; this section states the bar it should use.
function renderPlanning(prompt: string, planning: boolean) {
  // Without the tool the section and its line disappear, leaving the surrounding blank lines intact.
  if (!planning) return prompt.replace("${openbots_PLANNING_SECTION}\n", "")

  return prompt.replace(
    "${openbots_PLANNING_SECTION}",
    [
      "# Planning",
      "- Before the first change, judge whether the request needs a plan: several distinct requirements, work across several files, steps that depend on each other, or explicit testing and verification. If it does, write the plan with the `todowrite` tool and follow it.",
      "- Keep the plan current while you work: mark an item in progress when you start it and completed only when its work is done.",
      "- Skip the plan for greetings, single questions, explanations, and one-step changes.",
      "",
    ].join("\n"),
  )
}
