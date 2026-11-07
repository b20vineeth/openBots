import { binaryPath } from "@opencode-ai/pty"

export const available = true

export async function resolveBinary() {
  return process.env.OPENBOTS_PTY_BIN ?? process.env.OPENCODE_PTY_BIN ?? binaryPath ?? "openbots-pty"
}
