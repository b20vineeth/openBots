import { Result, Schema } from "effect"
import { createEffect, createMemo, createSignal, type Accessor } from "solid-js"
import { preferredNameMaxLength, preferredNameSchema } from "@/settings/model"

export type ProfileSaveStatus = "idle" | "saving" | "saved"

/**
 * Edits of the preferred name. The saved name stays in settings and this form only holds the draft, so Cancel can
 * always restore the last saved value and no second profile store exists.
 */
export function createProfileDraft(input: {
  name: Accessor<string>
  /** Writes a validated name and returns the stored value or its first validation error. */
  setName(value: string): Result.Result<string, string>
  /** Writes pending settings before the form reports success. */
  persist?(): void | Promise<void>
}) {
  const decode = Schema.decodeUnknownResult(preferredNameSchema)
  const [draft, setDraft] = createSignal(input.name())
  const [editing, setEditing] = createSignal(false)
  const [status, setStatus] = createSignal<ProfileSaveStatus>("idle")
  const [failure, setFailure] = createSignal<string>()

  // A name saved elsewhere (another window or a settings reload) replaces the draft while the user is not editing.
  createEffect(() => {
    const name = input.name()

    if (!editing()) setDraft(name)
  })

  const valid = createMemo(() => {
    const result = decode(draft())

    return Result.isSuccess(result) ? result.success : undefined
  })

  const error = createMemo(() => {
    if (!editing()) return
    const result = decode(draft())

    return Result.isFailure(result) ? result.failure.message : undefined
  })

  // Compared before validation so an untouched empty name is not a pending change.
  const dirty = createMemo(() => draft().trim() !== input.name())

  const canSave = createMemo(() => status() !== "saving" && valid() !== undefined && dirty())

  const edit = (value: string) => {
    setDraft(value)
    setEditing(true)
    setFailure(undefined)
    setStatus("idle")
  }

  const cancel = () => {
    setDraft(input.name())
    setEditing(false)
    setFailure(undefined)
    setStatus("idle")
  }

  const save = async () => {
    if (!canSave()) return
    const name = valid()

    if (name === undefined) return
    setStatus("saving")
    setFailure(undefined)
    const stored = input.setName(name)

    if (Result.isFailure(stored)) {
      setFailure(stored.failure)
      setStatus("idle")

      return
    }

    setDraft(stored.success)
    setEditing(false)
    await input.persist?.()
    setStatus("saved")
  }

  return {
    value: draft,
    count: createMemo(() => [...draft()].length),
    maxLength: preferredNameMaxLength,
    error,
    failure,
    status,
    dirty,
    canSave,
    edit,
    cancel,
    save,
  }
}
