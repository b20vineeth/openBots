export * as UtcpManual from "./manual.js"

import type { Utcp } from "@openbots/schema/utcp"
import { JsonSchema } from "effect"
import { isRecord } from "../openapi/source.js"

const MAX_TOOLS = 2_000
const MAX_HEADERS = 20
const MAX_TIMEOUT_SECONDS = 120
const DEFAULT_TIMEOUT_SECONDS = 30
const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"])
const SUPPORTED_PROTOCOL = /^1\.[01](\.|$)/

export type AuthTemplate =
  | {
      readonly type: "api_key"
      /** The literal text before the `${VAR}` placeholder, e.g. `"Bearer "`. */
      readonly prefix: string
      readonly varName: string
      readonly location: "header" | "query" | "cookie"
    }
  | { readonly type: "basic" }

/** The HTTP call template as this runtime executes it. Values are placeholders, never secrets. */
export type Template = {
  readonly url: string
  readonly method: string
  readonly contentType: string
  readonly headers: Readonly<Record<string, string>>
  readonly bodyField?: string
  readonly headerFields: ReadonlyArray<string>
  readonly auth?: AuthTemplate
  readonly timeoutMs: number
}

export type ParsedTool = {
  readonly tool: Utcp.Tool
  readonly template: Template
  readonly input: JsonSchema.JsonSchema
  readonly output: JsonSchema.JsonSchema | undefined
}

export type Parsed = {
  readonly protocol: string
  readonly manualVersion?: string
  readonly tools: ReadonlyArray<ParsedTool>
  readonly skipped: ReadonlyArray<Utcp.Skipped>
}

export type Options = {
  readonly allowLoopback: boolean
}

/**
 * Parses a UTCP manual. The RFC requires `utcp_version` and `tools`; tools are described by
 * `tool_call_template` (1.1) or `tool_transport` (1.0). Anything this runtime cannot execute is
 * skipped with a specific reason rather than approximated.
 */
export function parse(document: Record<string, unknown>, options: Options): Parsed {
  if (document.openapi !== undefined)
    throw new Error("Document is an OpenAPI specification; register it as an OpenAPI connection instead.")
  const protocol = document.utcp_version
  if (typeof protocol !== "string" || protocol === "")
    throw new Error("Document has no 'utcp_version'; it is not a UTCP manual.")
  if (!SUPPORTED_PROTOCOL.test(protocol))
    throw new Error(`Unsupported UTCP version '${protocol.slice(0, 16)}'; this runtime supports UTCP 1.0 and 1.1.`)
  if (!Array.isArray(document.tools)) throw new Error("UTCP manual has no 'tools' array.")
  if (document.tools.length > MAX_TOOLS)
    throw new Error(`UTCP manual declares ${document.tools.length} tools, above the ${MAX_TOOLS} limit.`)

  const manualVersion = typeof document.manual_version === "string" ? document.manual_version : undefined
  const tools: Array<ParsedTool> = []
  const skipped: Array<Utcp.Skipped> = []
  const seen = new Set<string>()

  for (const entry of document.tools) {
    const parsed = parseTool(entry, options)
    if (parsed === undefined) {
      skipped.push({ name: "unknown", reason: "Tool entry is not an object." })
      continue
    }
    if ("reason" in parsed) {
      skipped.push({ name: parsed.name, reason: parsed.reason })
      continue
    }
    if (seen.has(parsed.tool.id)) {
      skipped.push({ name: parsed.tool.id, reason: "Duplicate tool name; the first definition wins." })
      continue
    }
    seen.add(parsed.tool.id)
    tools.push(parsed)
  }
  return { protocol, ...(manualVersion === undefined ? {} : { manualVersion }), tools, skipped }
}

function parseTool(
  entry: unknown,
  options: Options,
): ParsedTool | { readonly name: string; readonly reason: string } | undefined {
  if (!isRecord(entry)) return undefined
  const name = typeof entry.name === "string" ? entry.name.trim() : ""
  if (name === "") return { name: "unknown", reason: "Tool has no name." }
  if (name.length > 120) return { name: name.slice(0, 120), reason: "Tool name is too long." }

  const templateValue = isRecord(entry.tool_call_template)
    ? entry.tool_call_template
    : isRecord(entry.tool_transport)
      ? entry.tool_transport
      : undefined
  if (templateValue === undefined)
    return { name, reason: "Tool has no 'tool_call_template' or 'tool_transport'." }

  const skipping = (reason: string) => ({ name, reason })

  if (Array.isArray(templateValue.allowed_communication_protocols)) {
    const allowed = templateValue.allowed_communication_protocols.filter((value) => typeof value === "string")
    if (!allowed.includes("http")) return skipping("The manual restricts this tool to a non-HTTP transport.")
  }

  const templateType = templateValue.call_template_type ?? templateValue.transport_type
  if (typeof templateType !== "string" || templateType === "")
    return skipping("Call template has no 'call_template_type'.")
  if (templateType !== "http")
    return skipping(`Unsupported transport '${templateType.slice(0, 32)}'; only the HTTP transport is implemented.`)

  const url = typeof templateValue.url === "string" ? templateValue.url.trim() : ""
  const inspected = inspectUrl(url, options)
  if ("reason" in inspected) return skipping(inspected.reason)

  const method = (typeof templateValue.http_method === "string" ? templateValue.http_method : "GET").toUpperCase()
  if (!METHODS.has(method)) return skipping(`Unsupported HTTP method '${method.slice(0, 16)}'.`)

  const headers = parseHeaders(templateValue.headers)
  if ("reason" in headers) return skipping(headers.reason)

  const headerFields = parseHeaderFields(templateValue.header_fields)
  if ("reason" in headerFields) return skipping(headerFields.reason)

  const bodyField =
    typeof templateValue.body_field === "string" && templateValue.body_field.trim() !== ""
      ? templateValue.body_field.trim()
      : undefined
  const contentType =
    typeof templateValue.content_type === "string" && templateValue.content_type.trim() !== ""
      ? templateValue.content_type.trim()
      : "application/json"

  const auth = parseAuth(templateValue.auth)
  if (auth !== undefined && "reason" in auth) return skipping(auth.reason)

  const inputs = entry.inputs
  if (inputs !== undefined && !isRecord(inputs)) return skipping("Tool 'inputs' is not a JSON Schema object.")
  if (inputs !== undefined && inputs.type !== undefined && inputs.type !== "object")
    return skipping("Tool 'inputs' must describe a JSON object.")
  const outputs = entry.outputs
  if (outputs !== undefined && !isRecord(outputs)) return skipping("Tool 'outputs' is not a JSON Schema object.")

  const timeout = typeof templateValue.timeout === "number" ? Math.min(templateValue.timeout, MAX_TIMEOUT_SECONDS) : DEFAULT_TIMEOUT_SECONDS

  const description = describe(name, method, inspected.url, entry)
  const tool: Utcp.Tool = {
    id: name,
    name: registryToken(name),
    namespace: "utcp",
    description,
    transport: "http",
    method,
    endpoint: `${inspected.url.origin}${inspected.url.pathname}`,
    risk: risk(method, name, inspected.url.pathname),
  }
  return {
    tool,
    template: {
      // Keep the raw template: URL normalization percent-encodes `{param}` before substitution.
      url: url,
      method,
      contentType,
      headers: headers.value,
      ...(bodyField === undefined ? {} : { bodyField }),
      headerFields: headerFields.value,
      ...(auth === undefined ? {} : { auth: auth.value }),
      timeoutMs: timeout * 1000,
    },
    input: (inputs ?? { type: "object", properties: {} }) as JsonSchema.JsonSchema,
    output: outputs as JsonSchema.JsonSchema | undefined,
  }
}

function inspectUrl(raw: string, options: Options): { readonly url: URL } | { readonly reason: string } {
  if (raw === "") return { reason: "Call template has no URL." }
  if (raw.includes("${") || /\$[A-Za-z_]/.test(raw))
    return { reason: "Call template URLs with variable placeholders are not supported; store the secret in a credential." }
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return { reason: "Call template URL is not absolute." }
  }
  if (url.username !== "" || url.password !== "")
    return { reason: "Call template URLs must not embed credentials." }
  if (url.protocol === "https:") return { url }
  const loopback =
    options.allowLoopback &&
    url.protocol === "http:" &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]")
  if (!loopback) return { reason: "Call template URLs must use https; plain http is allowed only for explicit loopback." }
  return { url }
}

function parseHeaders(value: unknown): { readonly value: Record<string, string> } | { readonly reason: string } {
  if (value === undefined) return { value: {} }
  if (!isRecord(value)) return { reason: "Call template 'headers' is not an object." }
  const entries = Object.entries(value)
  if (entries.length > MAX_HEADERS) return { reason: `Call template declares more than ${MAX_HEADERS} headers.` }
  const headers: Record<string, string> = {}
  for (const [key, header] of entries) {
    if (header === null || typeof header !== "string")
      return { reason: `Header '${key.slice(0, 32)}' is not a string.` }
    if (header.includes("${") || /\$[A-Za-z_]/.test(header))
      return { reason: "Header values with variable placeholders are not supported; store the secret in a credential." }
    if (!/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(key)) return { reason: `Header name '${key.slice(0, 32)}' is not valid.` }
    headers[key] = header
  }
  return { value: headers }
}

function parseHeaderFields(value: unknown): { readonly value: ReadonlyArray<string> } | { readonly reason: string } {
  if (value === undefined) return { value: [] }
  if (!Array.isArray(value)) return { reason: "Call template 'header_fields' is not an array." }
  if (value.length > MAX_HEADERS) return { reason: "Call template declares too many header fields." }
  const fields: Array<string> = []
  for (const field of value) {
    if (typeof field !== "string" || !/^[A-Za-z0-9_-]+$/.test(field))
      return { reason: "Call template 'header_fields' contains an invalid field name." }
    fields.push(field)
  }
  return { value: fields }
}

function parseAuth(
  value: unknown,
): { readonly value: AuthTemplate } | { readonly reason: string } | undefined {
  if (value === undefined) return undefined
  if (!isRecord(value)) return { reason: "Call template 'auth' is not an object." }
  if (value.auth_type === "oauth2")
    return {
      reason:
        "OAuth2 authentication requires a token exchange this runtime does not implement; use a pre-issued token in an api_key template.",
    }
  if (value.auth_type === "basic") return { value: { type: "basic" } }
  if (value.auth_type !== "api_key")
    return { reason: `Unsupported auth type '${String(value.auth_type).slice(0, 32)}'.` }
  const varName = typeof value.var_name === "string" ? value.var_name.trim() : ""
  if (varName === "") return { reason: "api_key auth requires 'var_name'." }
  const location = value.location
  if (location !== "header" && location !== "query" && location !== "cookie")
    return { reason: "api_key auth requires location 'header', 'query' or 'cookie'." }
  const placeholder = typeof value.api_key === "string" ? value.api_key : ""
  // The manual only supplies the carrier and an optional prefix such as "Bearer "; the secret is the credential's.
  const prefix = /^(.*?)\$\{[^}]+\}$/s.exec(placeholder)?.[1] ?? ""
  return { value: { type: "api_key", prefix, varName, location } }
}

function describe(name: string, method: string, url: URL, entry: Record<string, unknown>) {
  const text = typeof entry.description === "string" ? entry.description : ""
  const headline = `${method} ${url.origin}${url.pathname}`
  // Manual text is untrusted model input: control characters go, whitespace collapses, length is bounded.
  const clean = `${name}: ${text === "" ? headline : `${headline} — ${text}`}`
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  return clean.length > 300 ? `${clean.slice(0, 297)}...` : clean
}

function registryToken(value: string) {
  return value.replace(/[^a-zA-Z0-9_-]/g, "_").replace(/^_+|_+$/g, "") || "tool"
}

function risk(method: string, name: string, pathname: string): Utcp.Risk {
  if (method === "DELETE") return "destructive"
  // The method alone is not the whole story: a POST named `deleteAccount` still destroys state.
  if (/(^|[^a-z])(delete|remove|destroy|purge|drop|revoke)([^a-z]|$)/i.test(`${name} ${pathname}`))
    return "destructive"
  if (method === "POST" || method === "PUT" || method === "PATCH") return "write"
  return "read"
}
