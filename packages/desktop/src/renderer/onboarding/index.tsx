import {
  ServerConnection,
  useCurrentRoute,
  useGlobal,
  useServers,
  useSettings,
  useTabs,
} from "@openbots/app/desktop"
import { createResource, createSignal, Show } from "solid-js"
import type { ElectronAPI } from "../api-types"
import { createWelcomeSubmission, shouldStartFirstLaunchDraft, type WelcomeSubmissionResult } from "./welcome"
import { OnboardingWelcomeDialog } from "./welcome-dialog"

export function DesktopFirstLaunchOnboarding(props: {
  api: ElectronAPI
  initialUrl: string
  pending: boolean
  onReady: () => void
}) {
  const server = useServers()
  const global = useGlobal()
  const tabs = useTabs()
  const route = useCurrentRoute()
  const settings = useSettings()
  const [welcome, setWelcome] = createSignal(false)

  // The dialog and this flow share one submission, so a second Continue click cannot save twice or create a
  // second project while the first is still running.
  const submission = createWelcomeSubmission({
    saveName: settings.profile.setName,
    flush: () => settings.flush(),
    finish: (createDefaultProject) => props.api.finishFirstLaunchOnboarding(createDefaultProject),
  })

  const [completed] = createResource(async () => {
    await runFirstLaunchOnboarding()

    return null
  })

  async function runFirstLaunchOnboarding() {
    try {
      if (!props.pending) return

      await Promise.all([tabs.ready.promise, tabs.recentReady.promise].map((p) => p ?? Promise.resolve()))

      const shouldTrigger = shouldStartFirstLaunchDraft({
        initialUrl: props.initialUrl,
        routeType: route().type,
        tabs: tabs.store.length,
        builtinServersOnly: server.list.every(ServerConnection.builtin),
      })

      console.info("[desktop-onboarding] first launch onboarding evaluated", {
        pending: props.pending,
        shouldTrigger,
        initialUrl: props.initialUrl,
        tabs: tabs.store.length,
        servers: server.list.map(ServerConnection.key),
      })

      // A pending flag with restored work or a deep link is an existing user: complete without asking for a name.
      if (!shouldTrigger) {
        await props.api.finishFirstLaunchOnboarding(false)

        return
      }

      setWelcome(true)
    } finally {
      props.onReady()
    }
  }

  async function submit(name: string): Promise<WelcomeSubmissionResult> {
    const result = await submission.submit(name, true)

    if (result.type !== "completed") return result

    try {
      await openFirstDraft(result.directory)
    } catch (error) {
      // Onboarding is already complete and the name is saved, so the workspace stays usable instead of trapping the
      // user on a mandatory dialog whose retry can no longer create the project.
      console.error("[desktop-onboarding] first launch draft failed", error)
    }

    setWelcome(false)

    return result
  }

  async function openFirstDraft(directory: string | null) {
    if (!directory) return

    console.info("[desktop-onboarding] starting first launch draft", { directory })
    const sidecar = ServerConnection.Key.make("sidecar")
    const projects = server.projects.forServer(sidecar)
    projects.open(directory)
    projects.touch(directory)
    const connection = server.list.find((connection) => ServerConnection.key(connection) === sidecar)

    if (connection) {
      const data = global.ensureServerCtx(connection).data
      // Load the initial provider/model state before the draft transition exposes the composer.
      await Promise.all([data.location.provider.sync({ directory }), data.location.model.sync({ directory })])
    }

    tabs.select(await tabs.newDraft({ server: sidecar, directory }))
  }

  // Let startup failures reach the app's recovery screen, including its splash boundary.
  return (
    <>
      {completed()}
      <Show when={welcome()}>
        <OnboardingWelcomeDialog open submit={submit} />
      </Show>
    </>
  )
}
