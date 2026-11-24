export * as Protocol from "./protocol.js"

import { Schema } from "effect"

/** Version of the extension-host protocol. A host and runner that disagree refuse to connect. */
export const version = 1

/** The largest frame either side accepts; a larger one is refused rather than buffered. */
export const frameLimit = 4 * 1024 * 1024

const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(128))
const authorization = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(128))
const name = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(128))

/** A request the trusted host writes for the runner: activate, invoke, or shut down. */
export const Request = Schema.Union([
  Schema.Struct({
    protocol: Schema.Literal(version),
    id,
    method: Schema.Literal("activate"),
    authorization,
  }),
  Schema.Struct({
    protocol: Schema.Literal(version),
    id,
    method: Schema.Literal("invoke"),
    authorization,
    name,
    input: Schema.Unknown,
  }),
  Schema.Struct({
    protocol: Schema.Literal(version),
    id,
    method: Schema.Literal("shutdown"),
  }),
])

/** A request the runner writes for the host: one privileged operation in the invocation's context. */
export const Call = Schema.Struct({
  protocol: Schema.Literal(version),
  id,
  authorization,
  method: name,
  params: Schema.Unknown,
})

const failure = Schema.Struct({
  code: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64)),
  message: Schema.String.check(Schema.isMaxLength(2_048)),
})

/** Either side's answer to one request. */
export const Response = Schema.Union([
  Schema.Struct({
    protocol: Schema.Literal(version),
    id,
    ok: Schema.Literal(true),
    result: Schema.Unknown,
  }),
  Schema.Struct({
    protocol: Schema.Literal(version),
    id,
    ok: Schema.Literal(false),
    error: failure,
  }),
])

export type Request = typeof Request.Type
export type Call = typeof Call.Type
export type Response = typeof Response.Type

export const request = Schema.decodeUnknownOption(Schema.fromJsonString(Request))
export const call = Schema.decodeUnknownOption(Schema.fromJsonString(Call))
export const response = Schema.decodeUnknownOption(Schema.fromJsonString(Response))
