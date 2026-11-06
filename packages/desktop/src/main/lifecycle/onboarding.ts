import { app } from "electron"
import { Effect, FileSystem, Option, Path } from "effect"
import { scoped } from "../native/logging"
import { hasExistingAppState } from "../storage/install-state"
import { FIRST_LAUNCH_ONBOARDING_COMPLETE_KEY } from "../storage/keys"
import { getStore } from "../storage/store"
import { nativeT } from "../native/translations"
import { createFirstLaunchClaim } from "./first-launch-claim"

export const initializeFirstLaunchOnboarding = Effect.fn("Onboarding.initialize")(function* (userDataPath: string) {
  const store = getStore()
  const current = store.get(FIRST_LAUNCH_ONBOARDING_COMPLETE_KEY)

  if (typeof current === "boolean") return current

  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const names = (yield* fs.exists(userDataPath)) ? yield* fs.readDirectory(userDataPath) : []

  const entries = yield* Effect.forEach(
    names,
    Effect.fnUntraced(function* (name) {
      const info = yield* fs.stat(path.join(userDataPath, name)).pipe(Effect.option)

      return { name, directory: Option.isSome(info) && info.value.type === "Directory" }
    }),
    { concurrency: "unbounded" },
  )

  const complete = hasExistingAppState(entries)
  store.set(FIRST_LAUNCH_ONBOARDING_COMPLETE_KEY, complete)

  return complete
})

export const isFirstLaunchOnboardingPending = Effect.fn("Onboarding.isPending")(function* () {
  const pending = getStore().get(FIRST_LAUNCH_ONBOARDING_COMPLETE_KEY) !== true
  yield* scoped("onboarding", Effect.logInfo("first launch onboarding pending checked", { pending }))

  return pending
})

// A second window may still hold a pending bootstrap from before the first window finished. The claim makes only one
// of them create the default project and write the completion flag.
const claim = createFirstLaunchClaim()

export const finishFirstLaunchOnboarding = Effect.fn("Onboarding.finish")(function* (createDefaultProject: boolean) {
  if (!claim.claim()) {
    yield* scoped("onboarding", Effect.logInfo("first launch onboarding already in progress"))

    return null
  }

  try {
    if (!(yield* isFirstLaunchOnboardingPending())) {
      yield* scoped("onboarding", Effect.logInfo("first launch onboarding already completed"))

      return null
    }

    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path

    const defaultProject = createDefaultProject
      ? path.join(app.getPath("documents"), nativeT("desktop.onboarding.defaultProject"))
      : null

    if (defaultProject) yield* fs.makeDirectory(defaultProject, { recursive: true })

    // The flag is written only after the profile was saved and the project directory exists, so an interrupted
    // launch resumes onboarding instead of claiming a completion that did not happen.
    getStore().set(FIRST_LAUNCH_ONBOARDING_COMPLETE_KEY, true)
    yield* scoped(
      "onboarding",
      Effect.logInfo("first launch onboarding completed", { createDefaultProject, defaultProject }),
    )

    return defaultProject
  } finally {
    claim.release()
  }
})
