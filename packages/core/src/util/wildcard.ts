export * as Wildcard from "./wildcard.js"

/**
 * Wildcard matching runs once per rule and resource on every permission evaluation, so the pattern
 * is compiled once and reused. Every metacharacter a caller could send is escaped below, so a
 * pattern can only ever match the text it describes; the cache changes nothing about the result.
 */
const compiled = new Map<string, RegExp>()
/** Patterns come from configuration and saved answers; the cap keeps a pathological set bounded. */
const compiledMax = 1024

function expression(pattern: string) {
  const cached = compiled.get(pattern)
  if (cached) return cached
  const escaped = pattern
    .replaceAll("\\", "/")
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".")

  const anchored = escaped.endsWith(" .*") ? escaped.slice(0, -3) + "( .*)?" : escaped
  const regex = new RegExp("^" + anchored + "$", process.platform === "win32" ? "si" : "s")
  if (compiled.size >= compiledMax) compiled.clear()
  compiled.set(pattern, regex)
  return regex
}

export function match(input: string, pattern: string) {
  return expression(pattern).test(input.replaceAll("\\", "/"))
}
