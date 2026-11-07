export * as Requirement from "./requirement.js"

import { Schema } from "effect"
import { NonNegativeInt, optional, statics } from "./schema.js"
import { ascending } from "./identifier.js"
import { ProjectV2ID } from "./project-v2-id.js"
import { SessionID } from "./session-id.js"

/**
 * A request's structured specification.
 *
 * The classification and proposed questions come from the existing model, but nothing here trusts
 * a model's opinion of completeness: readiness is derived from what the specification actually
 * contains, so a model cannot declare a vague request executable.
 */
export const ID = Schema.String.pipe(
  Schema.brand("Requirement.ID"),
  Schema.annotate({ identifier: "Requirement.ID" }),
  statics((schema) => ({ create: () => schema.make("req_" + ascending()) })),
)
export type ID = typeof ID.Type

export const Classification = Schema.Literals([
  "clear",
  "minor_ambiguity",
  "missing_information",
  "conflicting",
  "high_risk",
  "analysis_only",
  "informational",
]).annotate({ identifier: "Requirement.Classification" })
export type Classification = typeof Classification.Type

export const Readiness = Schema.Literals([
  "READY",
  "READY_WITH_ASSUMPTIONS",
  "CLARIFICATION_REQUIRED",
  "BLOCKED",
]).annotate({ identifier: "Requirement.Readiness" })
export type Readiness = typeof Readiness.Type

export const State = Schema.Literals([
  "not_required",
  "analysis_pending",
  "clarification_required",
  "awaiting_user",
  "partially_answered",
  "ready_for_review",
  "approved",
  "superseded",
  "cancelled",
]).annotate({ identifier: "Requirement.State" })
export type State = typeof State.Type

export const Choice = Schema.Struct({
  value: Schema.String,
  label: Schema.String,
  recommended: optional(Schema.Boolean),
}).annotate({ identifier: "Requirement.Choice" })
export interface Choice extends Schema.Schema.Type<typeof Choice> {}

/** One focused question. Only an essential question blocks execution. */
export const Prompt = Schema.Struct({
  id: Schema.String,
  /** The functional requirement this decides, when it maps to one. */
  requirementID: optional(Schema.String),
  text: Schema.String,
  reason: Schema.String,
  choices: Schema.Array(Choice),
  /** A suggestion, never an approved decision. */
  suggestedDefault: optional(Schema.String),
  essential: Schema.Boolean,
  affects: Schema.Array(Schema.String),
}).annotate({ identifier: "Requirement.Prompt" })
export interface Prompt extends Schema.Schema.Type<typeof Prompt> {}

export const Answer = Schema.Struct({
  questionID: Schema.String,
  values: Schema.Array(Schema.String),
  skipped: Schema.Boolean,
  /** Who supplied it, kept for the decision record. */
  answeredAt: NonNegativeInt,
}).annotate({ identifier: "Requirement.Answer" })
export interface Answer extends Schema.Schema.Type<typeof Answer> {}

export const AssumptionSource = Schema.Literals(["user", "project", "default", "unverified"]).annotate({
  identifier: "Requirement.AssumptionSource",
})
export type AssumptionSource = typeof AssumptionSource.Type

export const Assumption = Schema.Struct({
  id: Schema.String,
  description: Schema.String,
  source: AssumptionSource,
  affected: Schema.Array(Schema.String),
  risk: Schema.Literals(["low", "medium", "high"]),
  validated: Schema.Boolean,
}).annotate({ identifier: "Requirement.Assumption" })
export interface Assumption extends Schema.Schema.Type<typeof Assumption> {}

/** A testable criterion: all three clauses are required, so "it works" cannot be recorded. */
export const Criterion = Schema.Struct({
  id: Schema.String,
  requirementID: Schema.String,
  given: Schema.Trim.pipe(Schema.check(Schema.isNonEmpty())),
  when: Schema.Trim.pipe(Schema.check(Schema.isNonEmpty())),
  then: Schema.Trim.pipe(Schema.check(Schema.isNonEmpty())),
  /** Set when a later revision changed the requirement this criterion described. */
  stale: optional(Schema.Boolean),
}).annotate({ identifier: "Requirement.Criterion" })
export interface Criterion extends Schema.Schema.Type<typeof Criterion> {}

export const Origin = Schema.Literals(["explicit", "project", "proposed"]).annotate({
  identifier: "Requirement.Origin",
})
export type Origin = typeof Origin.Type

export const Functional = Schema.Struct({
  id: Schema.String,
  statement: Schema.String,
  origin: Origin,
}).annotate({ identifier: "Requirement.Functional" })
export interface Functional extends Schema.Schema.Type<typeof Functional> {}

export const Nonfunctional = Schema.Struct({
  id: Schema.String,
  statement: Schema.String,
  origin: Origin,
  /** Only a project-derived or explicit "proposed" improvement; never an invented target. */
  target: optional(Schema.String),
}).annotate({ identifier: "Requirement.Nonfunctional" })
export interface Nonfunctional extends Schema.Schema.Type<typeof Nonfunctional> {}

/** A constraint the plan must respect. Conflicting pairs are detected structurally, below. */
export const ConstraintKind = Schema.Literals([
  "read_only",
  "modifies_files",
  "requires_auth",
  "public_access",
  "local_only",
  "cloud_required",
  "offline_only",
  "network_required",
]).annotate({ identifier: "Requirement.ConstraintKind" })
export type ConstraintKind = typeof ConstraintKind.Type

export const Constraint = Schema.Struct({
  kind: ConstraintKind,
  statement: Schema.String,
}).annotate({ identifier: "Requirement.Constraint" })
export interface Constraint extends Schema.Schema.Type<typeof Constraint> {}

export const Decision = Schema.Struct({
  questionID: Schema.String,
  answer: Schema.String,
  decidedAt: NonNegativeInt,
}).annotate({ identifier: "Requirement.Decision" })
export interface Decision extends Schema.Schema.Type<typeof Decision> {}

export const Version = Schema.Struct({
  version: NonNegativeInt,
  classification: Classification,
  state: State,
  objective: Schema.String,
  functional: Schema.Array(Functional),
  nonfunctional: Schema.Array(Nonfunctional),
  constraints: Schema.Array(Constraint),
  assumptions: Schema.Array(Assumption),
  criteria: Schema.Array(Criterion),
  /** Unanswered questions still open at this version. */
  openQuestions: Schema.Array(Prompt),
  answers: Schema.Array(Answer),
  decisions: Schema.Array(Decision),
  outOfScope: Schema.Array(Schema.String),
  time: NonNegativeInt,
}).annotate({ identifier: "Requirement.Version" })
export interface Version extends Schema.Schema.Type<typeof Version> {}

export const Spec = Schema.Struct({
  id: ID,
  /** Present when the request belongs to a project; global specs never see project ones. */
  projectID: optional(ProjectV2ID),
  sessionID: SessionID,
  originalRequest: Schema.String,
  /** Newest last. The original request is never rewritten; a revision appends. */
  versions: Schema.Array(Version),
}).annotate({ identifier: "Requirement.Spec" })
export interface Spec extends Schema.Schema.Type<typeof Spec> {}

export const Document = Schema.Struct({
  version: Schema.Literal(1),
  specs: Schema.Array(Spec),
}).annotate({ identifier: "Requirement.Document" })
export interface Document extends Schema.Schema.Type<typeof Document> {}

export const CreateInput = Schema.Struct({
  originalRequest: Schema.String,
  sessionID: SessionID,
  projectID: optional(ProjectV2ID),
  classification: optional(Classification),
  objective: Schema.String,
  functional: optional(Schema.Array(Functional)),
  nonfunctional: optional(Schema.Array(Nonfunctional)),
  constraints: optional(Schema.Array(Constraint)),
  assumptions: optional(Schema.Array(Assumption)),
  criteria: optional(Schema.Array(Criterion)),
  openQuestions: optional(Schema.Array(Prompt)),
  outOfScope: optional(Schema.Array(Schema.String)),
}).annotate({ identifier: "Requirement.CreateInput" })
export interface CreateInput extends Schema.Schema.Type<typeof CreateInput> {}
