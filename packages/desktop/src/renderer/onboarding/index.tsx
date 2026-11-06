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
import type { StartupPhase } from "../startup/phase"
import {
  createWelcomeSubmission,
  createWorkspaceAttempt,
  shouldStartFirstLaunchDraft,
  type WelcomeSubmissionResult,
} from "./welcome"
import { OnboardingWelcomeDialog } from "./welcome-dialog"

export function DesktopFirstLaunchOnboarding(props: {
  api: ElectronAPI
  initialUrl: string
  pending: boolean
  onReady: () => void
  onPhase: (phase: StartupPhase) => void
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

  const workspace = createWorkspaceAttempt(async (directory) => {
    try {
      await openFirstDraft(directory)
    } catch (error) {
      console.error("[desktop-onboarding] first launch draft failed", error)
      throw error
    }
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
        // A pending launch with no saved destination is opened on `/new-session` by the router, which creates the
        // draft the checks below would otherwise read as restored work.
        openedFirstDraft: props.pending && props.initialUrl === "/",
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

      props.onPhase("onboarding")
      setWelcome(true)
    } finally {
      // The splash hands over as soon as the welcome screen can render; it never waits for the user's name.
      props.onReady()
    }
  }

  async function submit(name: string): Promise<WelcomeSubmissionResult> {
    const result = await submission.submit(name, true)

    if (result.type !== "completed") return result

    return (await openWorkspace(result.directory)) ? result : { type: "workspace-failed" }
  }

  // Only re-runs workspace initialization: the profile and the completion flag were already written successfully.
  async function retry() {
    if (workspace.pending === undefined) return false
    props.onPhase("creating-workspace")

    return settleWorkspace(await workspace.retry())
  }

  async function openWorkspace(directory: string | null) {
    props.onPhase("creating-workspace")

    return settleWorkspace(await workspace.run(directory))
  }

  function settleWorkspace(opened: boolean) {
    // Onboarding is already complete and the name is saved, so a failed workspace stays recoverable instead of
    // trapping the user on a screen whose only action can never finish.
    if (!opened) {
      props.onPhase("onboarding")

      return false
    }

    setWelcome(false)
    props.onPhase("ready")

    return true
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
        <OnboardingWelcomeDialog
          open
          initialName={settings.profile.name()}
          submit={submit}
          retry={retry}
        />
      </Show>
    </>
  )
}
