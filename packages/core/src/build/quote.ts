export * as BuildQuote from "./quote.js"

/**
 * Turns a planned argv into the single command string the shell runtime accepts.
 *
 * `Shell.Service` runs a command string through a shell (`/c`, `-Command` or `-c`), so an argv list has
 * to be quoted for the shell that will receive it. Every element is a distinct word: nothing is
 * concatenated, no separator is added, and a value the target shell cannot carry safely is refused
 * rather than escaped on a hope. That keeps a project path containing spaces or `&` from becoming a
 * second command.
 */

export type Joined = { readonly ok: true; readonly command: string } | { readonly ok: false; readonly reason: string }

/** No shell can carry these inside a single command line at all. */
const unrepresentable = /[\0\r\n]/

export function join(shell: string, argv: ReadonlyArray<string>): Joined {
  if (argv.length === 0) return { ok: false, reason: "the command has no program to run" }
  const invalid = argv.find((value) => unrepresentable.test(value))
  if (invalid !== undefined) return { ok: false, reason: "a command word contains a newline or NUL byte" }

  if (kind(shell) === "cmd") return cmd(argv)
  if (kind(shell) === "powershell") return powershell(argv)
  return { ok: true, command: argv.map(posix).join(" ") }
}

/**
 * The shell family a configured shell path belongs to.
 *
 * Decided from the name alone rather than the host platform, so the quoting a plan produces does not
 * change with where the plan was computed: a Windows runner and a POSIX host agree about `cmd.exe`.
 */
function kind(shell: string) {
  const name = (shell.replaceAll("\\", "/").split("/").pop() ?? shell).toLowerCase().replace(/\.(exe|cmd|bat)$/, "")
  if (name === "cmd") return "cmd"
  if (name === "powershell" || name === "pwsh") return "powershell"
  return "posix"
}

/** `cmd.exe` expands `%VAR%` even inside quotes and offers no way to escape it, so such a word is refused. */
const needsCmdQuote = /[\s"&|<>^()]/

function cmd(argv: ReadonlyArray<string>): Joined {
  const expansion = argv.find((value) => value.includes("%"))
  if (expansion !== undefined) return { ok: false, reason: "a command word contains `%`, which cmd.exe expands" }

  const command = argv.map((value) => (needsCmdQuote.test(value) ? `"${value.replaceAll('"', '\\"')}"` : value)).join(" ")
  // cmd strips the first and last quote of a `/c` command line, so a quoted program needs one more pair
  // to survive: `cmd /c ""C:\a b\mvnw.cmd" -B verify"`.
  return { ok: true, command: command.startsWith('"') ? `"${command}"` : command }
}

/**
 * A single-quoted PowerShell string is literal; an embedded quote is doubled.
 *
 * The call operator is required: without it PowerShell reads `'a' 'b'` as adjacent expressions rather
 * than a program and its arguments, so the planned command would fail to run at all.
 */
const powershell = (argv: ReadonlyArray<string>) => ({
  ok: true as const,
  command: `& ${argv.map((value) => `'${value.replaceAll("'", "''")}'`).join(" ")}`,
})

/** A single-quoted POSIX string is literal; an embedded quote closes, escapes and reopens. */
const posix = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`
