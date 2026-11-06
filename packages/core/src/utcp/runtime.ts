export * as UtcpRuntime from "./runtime.js"

import { ToolFailure } from "@openbots/ai"
import { Effect } from "effect"
import { OpenApiSource, type Policy } from "../openapi/source.js"
import type { AuthTemplate, Template } from "./manual.js"

const MAX_REDIRECTS = 3

export type Secret =
  | { readonly type: "key"; readonly key: string }
  | { readonly type: "token"; readonly token: string }

export type Auth = {
  readonly headers: Readonly<Record<string, string>>
  readonly query: Readonly<Record<string, string>>
  readonly cookie?: string
}

/** Fills a template's auth carrier from the credential store, or explains why it cannot. */
export const resolveAuth = (
  auth: AuthTemplate | undefined,
  secret: Secret | undefined,
  provider: string,
): Effect.Effect<Auth, ToolFailure> =>
  Effect.gen(function* () {
    if (auth === undefined) return { headers: {}, query: {} }
    if (secret === undefined)
      return yield* fail(`No credential is configured for provider "${provider}".`)
    if (auth.type === "basic") {
      if (secret.type !== "key") return yield* fail(`Provider "${provider}" needs a username and password credential.`)
      const separator = secret.key.indexOf(":")
      if (separator <= 0) return yield* fail(`Provider "${provider}" needs a "username:password" credential.`)
      const encoded = Buffer.from(secret.key, "utf8").toString("base64")
      return { headers: { authorization: `Basic ${encoded}` }, query: {} }
    }
    const value = secret.type === "key" ? `${auth.prefix}${secret.key}` : yield* bearer(auth.prefix, secret.token, provider)
    const headers: Record<string, string> = {}
    const query: Record<string, string> = {}
    if (auth.location === "query") query[auth.varName] = value
    else if (auth.location === "cookie") return { headers, query, cookie: `${auth.varName}=${value}` }
    else headers[auth.varName] = value
    return { headers, query }
  })

const bearer = (prefix: string, token: string, provider: string): Effect.Effect<string, ToolFailure> => {
  // Only a manual-declared Bearer carrier may receive an OAuth access token; inventing one would leak it.
  if (prefix.trim().toLowerCase() !== "bearer")
    return fail(`Provider "${provider}" needs a Bearer api_key template for an OAuth token.`)
  return Effect.succeed(`${prefix}${token}`)
}

export const invoke = (input: {
  readonly template: Template
  readonly auth: Auth
  readonly args: Record<string, unknown>
  readonly policy: Policy
  readonly label: string
}) =>
  Effect.gen(function* () {
    const target = buildTarget(input.template.url, input.args)
    if (target instanceof ToolFailure) return yield* Effect.fail(target)
    const { url, consumed } = target

    const headers: Record<string, string> = { ...input.template.headers, ...input.auth.headers }
    for (const field of input.template.headerFields) {
      const value = input.args[field]
      if (value !== undefined) headers[field] = String(value)
    }
    if (input.auth.cookie !== undefined)
      headers.cookie = headers.cookie === undefined ? input.auth.cookie : `${headers.cookie}; ${input.auth.cookie}`
    for (const [key, value] of Object.entries(input.auth.query)) url.searchParams.set(key, value)

    const body = bodyOf(input.template, input.args)
    if (body !== undefined) headers["content-type"] = input.template.contentType
    const remaining = remainingArgs(input.args, consumed, input.template)
    for (const [key, value] of remaining) {
      for (const item of Array.isArray(value) ? value : [value]) url.searchParams.append(key, queryValue(item))
    }

    const response = yield* follow(url, {
      method: input.template.method,
      headers,
      ...(body === undefined ? {} : { body }),
      timeoutMs: input.template.timeoutMs,
      policy: input.policy,
      label: input.label,
    })
    if (!response.ok)
      return yield* fail(`UTCP tool "${input.label}" failed with HTTP ${response.status}.`)
    const text = yield* Effect.tryPromise({
      try: () => OpenApiSource.readLimited(response, input.policy, "Response"),
      // The shared reader explains size and emptiness without echoing any body content.
      catch: (cause) =>
        new ToolFailure({
          message:
            cause instanceof Error && cause.message !== ""
              ? `UTCP tool "${input.label}": ${cause.message}`
              : `UTCP tool "${input.label}" returned an unreadable response.`,
        }),
    })
    const media = (response.headers.get("content-type") ?? "").toLowerCase()
    if (media.includes("json") && text !== "") {
      try {
        return JSON.parse(text) as unknown
      } catch {
        return yield* fail(`UTCP tool "${input.label}" returned invalid JSON.`)
      }
    }
    return text
  })

function buildTarget(
  template: string,
  args: Record<string, unknown>,
): { readonly url: URL; readonly consumed: ReadonlySet<string> } | ToolFailure {
  const consumed = new Set<string>()
  const replacements: Array<string> = []
  const pattern = /\{([^}/]+)\}/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(template)) !== null) {
    const name = match[1]
    if (name === undefined) continue
    const value = args[name]
    if (value === undefined || value === null)
      return new ToolFailure({ message: `Missing required parameter "${name}".` })
    consumed.add(name)
    replacements.push(encodeURIComponent(String(value)))
  }
  let index = 0
  const url = new URL(template.replace(pattern, () => replacements[index++] ?? ""))
  return { url, consumed }
}

function bodyOf(template: Template, args: Record<string, unknown>) {
  if (template.bodyField === undefined) return undefined
  const value = args[template.bodyField]
  if (value === undefined) return undefined
  return JSON.stringify(value)
}

function remainingArgs(
  args: Record<string, unknown>,
  consumed: ReadonlySet<string>,
  template: Template,
): Array<readonly [string, unknown]> {
  return Object.entries(args).filter(
    ([key, value]) =>
      !consumed.has(key) &&
      key !== template.bodyField &&
      !template.headerFields.includes(key) &&
      value !== undefined,
  )
}

const queryValue = (value: unknown) => (typeof value === "object" && value !== null ? JSON.stringify(value) : String(value))

const follow = (
  url: URL,
  init: {
    readonly method: string
    readonly headers: Readonly<Record<string, string>>
    readonly body?: string
    readonly timeoutMs: number
    readonly policy: Policy
    readonly label: string
  },
  hop = 0,
): Effect.Effect<Response, ToolFailure> =>
  Effect.gen(function* () {
    const checked = yield* OpenApiSource.checkUrl(url.toString(), init.policy).pipe(
      Effect.mapError(() => new ToolFailure({ message: "The UTCP tool URL targets a blocked network destination." })),
    )
    const response = yield* Effect.tryPromise({
      try: (signal) =>
        fetch(checked, {
          method: init.method,
          headers: init.headers,
          // `manual` keeps every hop visible so it can be revalidated instead of trusted.
          redirect: "manual",
          signal: AbortSignal.any([signal, AbortSignal.timeout(init.timeoutMs)]),
          ...(init.body === undefined ? {} : { body: init.body }),
        }),
      catch: (cause) => {
        const timeout = cause instanceof Error && cause.name === "TimeoutError"
        return new ToolFailure({
          message: timeout
            ? `UTCP tool "${init.label}" timed out.`
            : `UTCP tool "${init.label}" could not be reached.`,
        })
      },
    })
    const location = response.headers.get("location")
    if (!REDIRECTS.has(response.status) || location === null) return response
    if (hop >= MAX_REDIRECTS) return yield* fail(`UTCP tool "${init.label}" redirected too many times.`)
    const next = new URL(location, checked)
    // Credentials stay on the origin they were issued for.
    const headers =
      next.origin === checked.origin
        ? init.headers
        : Object.fromEntries(
            Object.entries(init.headers).filter(
              ([key]) => !["authorization", "cookie", "proxy-authorization"].includes(key.toLowerCase()),
            ),
          )
    return yield* follow(next, { ...init, headers }, hop + 1)
  })

const REDIRECTS = new Set([301, 302, 303, 307, 308])

const fail = (message: string) => Effect.fail(new ToolFailure({ message }))
