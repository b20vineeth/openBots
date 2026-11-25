import { describe, expect, test } from "bun:test"
import { Option } from "effect"
import { decodeUi, validationFailure, type Ui } from "./ui"

/** A document as an extension would ship it, typed loosely enough to hold the refusals too. */
type Contribution = {
  schema: string
  sections: readonly Section[]
}

type Section = {
  id: string
  title: string
  fields: readonly Field[]
  actions?: readonly Action[]
}

type Action = {
  id: string
  label: string
  permission: string
  operation: string
}

type Field = {
  key: string
  kind: string
  label: string
  help?: string
  placeholder?: string
  required?: boolean
  default?: string | number | boolean
  options?: readonly { value: string; label: string }[]
  min?: number
  max?: number
  maxLength?: number
  pattern?: string
  visibleWhen?: { field: string; equals: string | number | boolean }
  enabledWhen?: { field: string; equals: string | number | boolean }
}

const decode = (value: Contribution) => Option.getOrUndefined(decodeUi(JSON.stringify(value)))

const document = (sections: readonly Section[]): Contribution => ({ schema: "openbots.extension-ui/1", sections })

const section = (fields: readonly Field[], overrides: Partial<Section> = {}): Section => ({
  id: "general",
  title: "General",
  fields,
  ...overrides,
})

const field = (overrides: Partial<Field> = {}): Field => ({
  key: "endpoint",
  kind: "text",
  label: "Endpoint",
  ...overrides,
})

/** The first problem for a document that decodes, so a failure names the exact rule it broke. */
const problem = (value: Contribution, declared: readonly string[] = []) => {
  const ui = decode(value)

  expect(ui).toBeDefined()

  // SAFETY: asserted directly above; the cast only narrows the decoded document for the call.
  return validationFailure(ui as Ui, declared)
}

describe("declarative extension UI", () => {
  test("accepts a contribution the host can render", () => {
    const ui = decode(
      document([
        section([
          field({ key: "baseUrl", kind: "url", required: true }),
          field({ key: "token", kind: "secret", label: "Token" }),
          field({ key: "mode", kind: "select", options: [{ value: "fast", label: "Fast" }], default: "fast" }),
          field({ key: "note", kind: "info", label: "Configuration is stored per project" }),
        ]),
      ]),
    )

    expect(ui?.sections[0]?.fields).toHaveLength(4)
    expect(validationFailure(ui!, [])).toBeUndefined()
  })

  test("rejects a document whose shape is wrong", () => {
    expect(decode({ schema: "openbots.extension-ui/2", sections: [] })).toBeUndefined()
    expect(decode(document([]))).toBeUndefined()
    expect(decode(document([section([field({ kind: "colour" })])]))).toBeUndefined()
    expect(decode(document([section([field({ key: "Bad Key" })])]))).toBeUndefined()
  })

  test("refuses more sections than the window renders", () => {
    const sections = Array.from({ length: 9 }, (_, index) =>
      section([], { id: `section${index}`, title: `Section ${index}` }),
    )

    expect(decode(document(sections))).toBeUndefined()
  })

  test("keeps section ids and field keys unique across the contribution", () => {
    expect(problem(document([section([]), section([], { title: "Again" })]))).toContain("repeats section")
    expect(
      problem(
        document([
          section([field()]),
          section([field({ kind: "checkbox", label: "Other" })], { id: "advanced", title: "Advanced" }),
        ]),
      ),
    ).toContain('repeats field "endpoint"')
  })

  test("requires options on a choice field and refuses them elsewhere", () => {
    expect(problem(document([section([field({ kind: "select" })])]))).toContain("without options")
    expect(problem(document([section([field({ kind: "radio" })])]))).toContain("without options")
    expect(problem(document([section([field({ options: [{ value: "a", label: "A" }] })])]))).toContain(
      "not a choice field",
    )
  })

  test("checks a default against the values the field offers", () => {
    expect(
      problem(
        document([section([field({ kind: "select", options: [{ value: "a", label: "A" }], default: "b" })])]),
      ),
    ).toContain("which it does not offer")
    expect(problem(document([section([field({ default: 4 })])]))).toContain("defaults to a number")
  })

  test("applies bounds and text rules only to the kinds that use them", () => {
    expect(problem(document([section([field({ min: 10, max: 2 })])]))).toContain("not a number")
    expect(problem(document([section([field({ kind: "number", min: 10, max: 2, default: 5 })])]))).toContain(
      "min above max",
    )
    expect(problem(document([section([field({ kind: "checkbox", maxLength: 10 })])]))).toContain(
      "declares a text rule",
    )
  })

  test("keeps a read-only row read-only", () => {
    expect(problem(document([section([field({ kind: "info", required: true })])]))).toContain("cannot be required")
    expect(problem(document([section([field({ kind: "info", default: "text" })])]))).toContain(
      "cannot hold a value",
    )
  })

  test("only reads a condition against an earlier field in the same section", () => {
    expect(
      problem(document([section([field({ visibleWhen: { field: "endpoint", equals: "first" } })])])),
    ).toContain("depends on itself")

    expect(
      problem(
        document([
          section([
            field({ key: "first", visibleWhen: { field: "second", equals: "x" } }),
            field({ key: "second", label: "Second" }),
          ]),
        ]),
      ),
    ).toContain('depends on "second"')
  })

  test("binds an action to a permission the host classifies and the manifest declares", () => {
    const action: Action = {
      id: "test",
      label: "Test connection",
      permission: "http.request",
      operation: "probe",
    }

    expect(problem(document([section([], { actions: [action] })]), ["http.request"])).toBeUndefined()
    expect(problem(document([section([], { actions: [action] })]))).toContain("manifest does not declare")
    expect(
      problem(document([section([], { actions: [{ ...action, permission: "unclassified.capability" }] })])),
    ).toContain("does not classify")
  })

  test("keeps action ids unique within a section", () => {
    const action: Action = { id: "test", label: "Test", permission: "http.request", operation: "probe" }

    expect(problem(document([section([], { actions: [action, action] })]), ["http.request"])).toContain(
      'repeats action "test"',
    )
  })
})
