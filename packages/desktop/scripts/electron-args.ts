/**
 * Extra arguments belong to Electron and Chromium, not to electron-vite: it forwards only what
 * follows `--` and would otherwise read `--remote-debugging-port` as one of its own options.
 */
export function electronArgs(args: readonly string[]) {
  return args.length > 0 ? ["--", ...args] : []
}
