export * as LogAnalysis from "./log-analysis.js"

import { Schema } from "effect"
import { Investigation } from "./investigation.js"
import { optional, NonNegativeInt } from "./schema.js"

export const Level = Schema.Literals(["trace", "debug", "info", "warn", "error", "fatal", "unknown"]).annotate({
  identifier: "LogAnalysis.Level",
})
export type Level = typeof Level.Type

/** One parsed log record. The original message is redacted before it reaches this contract. */
export const Entry = Schema.Struct({
  line: NonNegativeInt,
  timestamp: optional(Schema.Number),
  level: Level,
  message: Schema.String,
  service: optional(Schema.String),
  component: optional(Schema.String),
  environment: optional(Schema.String),
  exception: optional(Schema.String),
  stack: optional(Schema.String),
  correlationID: optional(Schema.String),
  traceID: optional(Schema.String),
  requestID: optional(Schema.String),
}).annotate({ identifier: "LogAnalysis.Entry" })
export interface Entry extends Schema.Schema.Type<typeof Entry> {}

export const Frame = Schema.Struct({
  language: Schema.Literals(["java", "javascript", "typescript", "python", "dart", "unknown"]),
  raw: Schema.String,
  file: optional(Schema.String),
  className: optional(Schema.String),
  method: optional(Schema.String),
  line: optional(NonNegativeInt),
  column: optional(NonNegativeInt),
  module: optional(Schema.String),
  /** False for JDK, framework, runtime and dependency frames. */
  application: Schema.Boolean,
}).annotate({ identifier: "LogAnalysis.Frame" })
export interface Frame extends Schema.Schema.Type<typeof Frame> {}

export const ParsedStack = Schema.Struct({
  exception: optional(Schema.String),
  message: optional(Schema.String),
  rootCause: optional(Schema.String),
  language: Schema.Literals(["java", "javascript", "typescript", "python", "dart", "unknown"]),
  frames: Schema.Array(Frame),
}).annotate({ identifier: "LogAnalysis.ParsedStack" })
export interface ParsedStack extends Schema.Schema.Type<typeof ParsedStack> {}

/** Repeated errors are grouped by a stable signature, never merged by level alone. */
export const Group = Schema.Struct({
  id: Schema.String,
  signature: Schema.String,
  level: Level,
  message: Schema.String,
  count: NonNegativeInt,
  firstAt: optional(Schema.Number),
  lastAt: optional(Schema.Number),
  lines: Schema.Array(NonNegativeInt),
  service: optional(Schema.String),
  component: optional(Schema.String),
  correlationIDs: Schema.Array(Schema.String),
  /** Lines elsewhere in the log that share a correlation, trace or request ID with this group. */
  relatedLines: Schema.Array(NonNegativeInt),
}).annotate({ identifier: "LogAnalysis.Group" })
export interface Group extends Schema.Schema.Type<typeof Group> {}

export const Rca = Schema.Struct({
  summary: Schema.String,
  observed: Schema.String,
  expected: Schema.String,
  component: optional(Schema.String),
  category: optional(Investigation.Category),
  /** Facts taken directly from the supplied logs. */
  confirmed: Schema.Array(Schema.String),
  /** Causal explanations that the supplied evidence supports but does not prove. */
  hypotheses: Schema.Array(Investigation.Hypothesis),
  sourceReferences: Schema.Array(Schema.String),
  configuration: Schema.Array(Schema.String),
  recommended: Schema.Array(Schema.String),
  verification: Schema.Array(Schema.String),
  remaining: Schema.Array(Schema.String),
}).annotate({ identifier: "LogAnalysis.Rca" })
export interface Rca extends Schema.Schema.Type<typeof Rca> {}

export const Result = Schema.Struct({
  entries: Schema.Array(Entry),
  groups: Schema.Array(Group),
  stacks: Schema.Array(ParsedStack),
  rca: optional(Rca),
  counts: Schema.Struct({
    total: NonNegativeInt,
    errors: NonNegativeInt,
    warnings: NonNegativeInt,
    groups: NonNegativeInt,
    stacks: NonNegativeInt,
  }),
  files: Schema.Array(Schema.String),
  truncated: Schema.Boolean,
  limitations: Schema.Array(Schema.String),
}).annotate({ identifier: "LogAnalysis.Result" })
export interface Result extends Schema.Schema.Type<typeof Result> {}

export const Input = Schema.Struct({
  text: optional(Schema.String),
  path: optional(Schema.String),
  since: optional(Schema.Number),
  until: optional(Schema.Number),
  maxEntries: optional(NonNegativeInt),
}).annotate({ identifier: "LogAnalysis.Input" })
export interface Input extends Schema.Schema.Type<typeof Input> {}
