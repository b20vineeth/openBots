import { Predicate, Schema } from "effect"
import { classify } from "./policy"

/**
 * The declarative UI contribution an installed extension may ship.
 *
 * This is the default EXT-15 path: an extension describes its configuration screen as data, the host
 * validates it here, and the window renders it from the host's own components. No extension JavaScript
 * ever runs in the OpenBots renderer, so a UI contribution cannot reach host state, IPC or credentials.
 *
 * Validation is deliberately split in two. The schema below enforces shape and bounds, and
 * `validationFailure` enforces the rules that need context the schema does not have: which field a
 * condition may name, whether a default is one of the offered options, and whether an action's
 * permission is one the host can actually decide and this extension actually declared.
 */

const text = (maximum: number) => Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(maximum))

/** A field or section key: the stable name a stored value or a condition refers to. */
const key = text(64).check(Schema.isPattern(/^[a-z][a-zA-Z0-9]*$/))

/** `area.operation`, the same shape a manifest permission uses, so one name means one thing. */
const permission = text(64).check(Schema.isPattern(/^[a-z][a-z0-9]*(\.[a-z0-9]+)+$/))

/** The control a field renders as inside the configuration screen. */
export const FieldKind = Schema.Literals([
  /** A single-line string. */
  "text",
  /** A number, optionally bounded. */
  "number",
  /** A boolean rendered as a checkbox. */
  "checkbox",
  /** One of a fixed set, rendered as a dropdown. */
  "select",
  /** One of a fixed set, rendered as radio buttons. */
  "radio",
  /** A secret reference resolved by the host; the value itself is never shown. */
  "secret",
  /** An absolute URL. */
  "url",
  /** A project-relative file, chosen through the host's picker. */
  "file",
  /** A project-relative directory, chosen through the host's picker. */
  "directory",
  /** Read-only explanatory text contributed by the extension. */
  "info",
])

export type FieldKind = typeof FieldKind.Type

/** One value a `select` or `radio` field offers. */
export const Option = Schema.Struct({
  value: text(128),
  label: text(256),
})

export type Option = typeof Option.Type

/** What a field holds, and therefore which defaults and conditions are meaningful for it. */
const Value = Schema.Union([Schema.String, Schema.Number, Schema.Boolean])

/**
 * When a field is shown or editable, expressed only against another field in the same section.
 *
 * A declarative condition keeps the window from evaluating anything an extension wrote; the host
 * compares two values it already holds.
 */
export const Condition = Schema.Struct({
  /** The key of an earlier field in the same section. */
  field: key,
  /** The value that field must hold for the dependent field to be visible or enabled. */
  equals: Value,
})

export type Condition = typeof Condition.Type

/** One editable (or explanatory) row of a section. */
export const Field = Schema.Struct({
  key,
  kind: FieldKind,
  label: text(256),
  /** A short hint shown under the control. */
  help: Schema.optionalKey(text(1_024)),
  /** Placeholder text for text, url, secret and number fields. */
  placeholder: Schema.optionalKey(text(256)),
  /** Rendered as required, and validated before an action is submitted. */
  required: Schema.optionalKey(Schema.Boolean),
  default: Schema.optionalKey(Value),
  /** Offered values for `select` and `radio`. */
  options: Schema.optionalKey(Schema.Array(Option).check(Schema.isMinLength(1), Schema.isMaxLength(64))),
  /** Lower bound for a `number` field. */
  min: Schema.optionalKey(Schema.Number),
  /** Upper bound for a `number` field. */
  max: Schema.optionalKey(Schema.Number),
  /** Maximum length for a `text` or `url` field. */
  maxLength: Schema.optionalKey(Schema.Number.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(4_096))),
  /** A regular expression a `text` field must match. */
  pattern: Schema.optionalKey(text(256)),
  visibleWhen: Schema.optionalKey(Condition),
  enabledWhen: Schema.optionalKey(Condition),
})

export type Field = typeof Field.Type

/**
 * Something the person can do with the configuration.
 *
 * An action names a declared permission and an operation. The host decides whether that permission
 * admits the operation, checks it against this invocation's project, and only then runs it — an
 * action is a request, never a grant.
 */
export const Action = Schema.Struct({
  id: key,
  label: text(256),
  /** A permission the extension declares in its manifest and the host classifies. */
  permission,
  /** The extension-side operation this action asks for. */
  operation: text(128),
  /** A sentence shown before the action runs, when it does something irreversible. */
  confirm: Schema.optionalKey(text(512)),
})

export type Action = typeof Action.Type

/** A titled group of fields and actions. */
export const Section = Schema.Struct({
  id: key,
  title: text(256),
  description: Schema.optionalKey(text(2_048)),
  fields: Schema.Array(Field).check(Schema.isMaxLength(32)),
  actions: Schema.optionalKey(Schema.Array(Action).check(Schema.isMaxLength(16))),
})

export type Section = typeof Section.Type

/** The whole contribution, read from the `ui` document a manifest names. */
export const Ui = Schema.Struct({
  schema: Schema.Literal("openbots.extension-ui/1"),
  sections: Schema.Array(Section).check(Schema.isMinLength(1), Schema.isMaxLength(8)),
})

export type Ui = typeof Ui.Type

/** A document this large is refused before it is parsed, so a hostile archive cannot allocate it. */
export const uiLimit = 65_536

/** Fields a single contribution may declare across every section. */
const fieldLimit = 128

export const decodeUi = Schema.decodeUnknownOption(Schema.fromJsonString(Ui))

/**
 * The first reason this contribution cannot be rendered, or `undefined` when it can.
 *
 * `declared` is the manifest's permission list. A permission the host does not classify is refused at
 * install time rather than at click time, because a capability nobody classified must never become
 * reachable; a permission the manifest does not declare is refused for the same reason, since the
 * person reviewed that list before installing.
 */
export function validationFailure(ui: Ui, declared: ReadonlyArray<string>): string | undefined {
  const total = ui.sections.reduce((count, section) => count + section.fields.length, 0)

  if (total > fieldLimit) return `declares ${total} fields, above the limit of ${fieldLimit}`

  const sectionIds = new Set<string>()
  const fieldKeys = new Set<string>()

  for (const section of ui.sections) {
    if (sectionIds.has(section.id)) return `repeats section "${section.id}"`

    sectionIds.add(section.id)

    const inSection = new Set<string>()

    for (const field of section.fields) {
      const failure = fieldFailure(field, inSection, fieldKeys)

      if (failure) return `${section.id}: ${failure}`

      inSection.add(field.key)
      fieldKeys.add(field.key)
    }

    const actionIds = new Set<string>()

    for (const action of section.actions ?? []) {
      const failure = actionFailure(action, actionIds, declared)

      if (failure) return `${section.id}: ${failure}`

      actionIds.add(action.id)
    }
  }

  return undefined
}

/**
 * Checks one field against the keys already used in its section.
 *
 * The section-local set is also the visibility scope: a condition may only read a field declared
 * before it, which keeps rendering single-pass and makes the dependency order explicit.
 */
function fieldFailure(field: Field, inSection: ReadonlySet<string>, used: ReadonlySet<string>) {
  if (used.has(field.key)) return `repeats field "${field.key}"; a key is unique across the contribution`

  const offers = field.kind === "select" || field.kind === "radio"

  if (offers && field.options === undefined) return `field "${field.key}" is a ${field.kind} without options`

  if (!offers && field.options !== undefined) return `field "${field.key}" is not a choice field but declares options`

  if (field.min !== undefined || field.max !== undefined) {
    if (field.kind !== "number") return `field "${field.key}" declares a bound but is not a number`

    if (field.min !== undefined && field.max !== undefined && field.min > field.max)
      return `field "${field.key}" declares min above max`
  }

  const bounded = field.kind === "text" || field.kind === "url"

  if (!bounded && (field.maxLength !== undefined || field.pattern !== undefined))
    return `field "${field.key}" declares a text rule but is a ${field.kind}`

  if (field.kind === "info") {
    if (field.required === true) return `field "${field.key}" is read-only and cannot be required`

    if (field.default !== undefined) return `field "${field.key}" is read-only and cannot hold a value`
  }

  if (field.default !== undefined && field.kind !== "info") {
    if (!matchesKind(field.default, field.kind))
      return `field "${field.key}" defaults to ${describe(field.default)} but holds ${holds(field.kind)}`

    if (offers && !field.options?.some((option) => option.value === field.default))
      return `field "${field.key}" defaults to "${String(field.default)}", which it does not offer`
  }

  for (const condition of [field.visibleWhen, field.enabledWhen]) {
    if (!condition) continue

    if (condition.field === field.key) return `field "${field.key}" depends on itself`

    if (!inSection.has(condition.field))
      return `field "${field.key}" depends on "${condition.field}", which is not an earlier field in its section`
  }

  return undefined
}

/** The value a kind stores, named so a refusal reads as a sentence. */
function holds(kind: FieldKind) {
  if (kind === "number") return "a number"

  if (kind === "checkbox") return "a boolean"

  return "a string"
}

/** Whether a default is the shape this kind stores. */
function matchesKind(value: string | number | boolean, kind: FieldKind) {
  if (kind === "number") return Predicate.isNumber(value)

  if (kind === "checkbox") return Predicate.isBoolean(value)

  return Predicate.isString(value)
}

/** What a default actually is, so the refusal names both sides of the mismatch. */
function describe(value: string | number | boolean) {
  if (Predicate.isNumber(value)) return "a number"

  if (Predicate.isBoolean(value)) return "a boolean"

  return "a string"
}

function actionFailure(action: Action, seen: ReadonlySet<string>, declared: ReadonlyArray<string>) {
  if (seen.has(action.id)) return `repeats action "${action.id}"`

  // An unclassified permission cannot be decided, and a permission the manifest never declared was
  // never reviewed by the person installing the extension.
  if (classify(action.permission) === undefined)
    return `action "${action.id}" asks for "${action.permission}", which this build does not classify`

  if (!declared.includes(action.permission))
    return `action "${action.id}" asks for "${action.permission}", which the manifest does not declare`

  return undefined
}
