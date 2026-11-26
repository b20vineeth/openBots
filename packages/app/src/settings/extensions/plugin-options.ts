import type { JsonValue } from "@openbots/client"
import { Option, Schema } from "effect"

/**
 * The plugin options a request may carry, exactly as the API contract states them: a JSON object.
 *
 * Blank input means "no options". Anything else must parse to a JSON object; an array, a scalar or
 * `null` is refused before an approval is requested, so the person is never asked to approve an
 * operation the backend would reject. Secret-looking keys are still refused by the server (`OB-ENV`
 * is the supported way to pass a credential), which is why nothing here inspects key names.
 */
const Options = Schema.Record(Schema.String, Schema.Json)

const decodeOptions = Schema.decodeUnknownOption(Options)

export type ParsedOptions =
  | { readonly ok: true; readonly options: Record<string, JsonValue> | undefined }
  | { readonly ok: false; readonly reason: "invalid-json" | "not-an-object" }

export function parseOptions(text: string): ParsedOptions {
  if (!text.trim()) return { ok: true, options: undefined }

  let parsed: unknown

  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, reason: "invalid-json" }
  }

  if (Option.isNone(decodeOptions(parsed))) return { ok: false, reason: "not-an-object" }

  // SAFETY: the decode above proved this value is a JSON object; the wire type spells the same JSON
  // values with mutable arrays, which is the form JSON.parse produced.
  return { ok: true, options: parsed as Record<string, JsonValue> }
}
