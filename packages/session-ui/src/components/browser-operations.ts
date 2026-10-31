/**
 * Every operation the browser plugin registers, and whether the user watches it happen on the page.
 *
 * Navigation and page interaction change what the document shows, so one card presents the live
 * page for them. Observation, capture and recording operations only return data; they read as tool
 * rows so a run of snapshots and console reads does not stack competing browser viewports.
 */
export type BrowserOperation = {
  /** The plugin operation name, before the tool namespace replaces its dots. */
  readonly name: string
  readonly viewport: boolean
}

export const browserOperations: readonly BrowserOperation[] = [
  { name: "tabs.open", viewport: true },
  { name: "tabs.focus", viewport: true },
  { name: "tabs.list", viewport: false },
  { name: "tabs.close", viewport: false },
  { name: "preview", viewport: false },
  { name: "navigate", viewport: true },
  { name: "back", viewport: true },
  { name: "forward", viewport: true },
  { name: "reload", viewport: true },
  { name: "stop", viewport: false },
  { name: "frames", viewport: false },
  { name: "snapshot", viewport: false },
  { name: "find", viewport: false },
  { name: "evaluate", viewport: false },
  { name: "click", viewport: true },
  { name: "hover", viewport: true },
  { name: "drag", viewport: true },
  { name: "fill", viewport: true },
  { name: "select", viewport: true },
  { name: "check", viewport: true },
  { name: "press", viewport: true },
  { name: "scroll", viewport: true },
  { name: "wait", viewport: false },
  { name: "screenshot", viewport: false },
  { name: "dialog", viewport: false },
  { name: "files.upload", viewport: false },
  { name: "files.drop", viewport: false },
  { name: "files.list", viewport: false },
  { name: "files.get", viewport: false },
  { name: "console", viewport: false },
  { name: "network.list", viewport: false },
  { name: "network.get", viewport: false },
  { name: "trace.start", viewport: false },
  { name: "trace.stop", viewport: false },
  { name: "trace.analyze", viewport: false },
  { name: "cpu.start", viewport: false },
  { name: "cpu.stop", viewport: false },
  { name: "cpu.analyze", viewport: false },
  { name: "heap.snapshot", viewport: false },
  { name: "heap.summary", viewport: false },
  { name: "heap.query", viewport: false },
  { name: "heap.object", viewport: false },
  { name: "heap.compare", viewport: false },
  { name: "lighthouse", viewport: false },
]

/**
 * A browser tab ID, as the browser tools report it in their input or result metadata, or undefined.
 * A tab is what one native page belongs to, so a chat card leases presentation for a tab, not a chat;
 * a value that is not a tab ID must never name one.
 */
export function browserTabID(value: unknown) {
  return typeof value === "string" && /^tab_[a-f0-9-]{36}$/u.test(value) ? value : undefined
}

/**
 * The tab a browser card leases, from the operation's own metadata and then its input. The metadata
 * comes first because it is what the operation actually used: `tabs.open` names no tab at all, and a
 * page tool's tab may differ from the one the caller guessed.
 */
export function browserCardTabID(metadata: { tabID?: unknown }, input: { tabID?: unknown }) {
  return browserTabID(metadata.tabID) ?? browserTabID(input.tabID)
}

/** The registered tool name for an operation: `tabs.open` becomes `browser_tabs_open`. */
export function browserToolName(name: string) {
  return `browser_${name.replaceAll(".", "_")}`
}

/** The operation a tool name reports, or undefined for a tool that is not one operation. */
export function browserOperationLabel(tool: string) {
  return browserOperations.find((operation) => browserToolName(operation.name) === tool)?.name
}
