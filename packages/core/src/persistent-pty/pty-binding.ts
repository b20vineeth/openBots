// Published separately by anomalyco/opencode-pty; the embedder republishes the executable
// under the openbots-pty name.
import { binaryPath } from "@opencode-ai/pty"

const binding: string | { readonly path: string; readonly version: string; readonly sha256: string } | undefined =
  binaryPath

export default binding
