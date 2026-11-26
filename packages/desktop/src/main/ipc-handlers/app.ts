import { BrowserWindow, dialog } from "electron"
import { parseDesktopNativeBundle } from "@openbots/app/i18n/desktop-native"
import { Effect } from "effect"
import { AppRpcs } from "../../shared/ipc-rpc"
import { openExternalURL } from "../files"
import { checkAppExists, resolveAppPath } from "../files/apps"
import { discoverInstalledApps } from "../files/discovery"
import { setForceFocus } from "../native/debug"
import { showCliInstaller } from "../native/install-cli"
import { DesktopLogging, scoped } from "../native/logging"
import { createMenu, sendMenuCommand } from "../native/menu"
import { setNativeTranslations } from "../native/translations"
import { IpcPortHandoff } from "../ipc-transport"
import { ExtensionApprovalAuthority } from "../extension/approval-authority"
import { ApplicationLifecycle } from "../lifecycle"
import { finishFirstLaunchOnboarding, isFirstLaunchOnboardingPending } from "../lifecycle/onboarding"
import { BackgroundService } from "../service/background-service"
import { DesktopCli } from "../service/desktop-cli"
import { SidecarCredentials } from "../service/sidecar-credentials"
import { getLastFocusedWindow, setBackgroundColor } from "../windows"
import { sender } from "./context"

export const appHandlers = AppRpcs.toLayer(
  Effect.gen(function* () {
    const handoff = yield* IpcPortHandoff
    const lifecycle = yield* ApplicationLifecycle.Service
    const background = yield* BackgroundService.Service
    const desktopCli = yield* DesktopCli.Service
    const logging = yield* DesktopLogging.Service
    const runFork = Effect.runForkWith(yield* Effect.context())

    return AppRpcs.of({
      AppAwaitInitialization: () => background.connection.pipe(Effect.map(SidecarCredentials.ready)),
      AppReconnectService: () => background.reconnect.pipe(Effect.map(SidecarCredentials.ready)),
      AppConsumeInitialDeepLinks: () => Effect.sync(lifecycle.consumeInitialDeepLinks),
      AppIsFirstLaunchOnboardingPending: isFirstLaunchOnboardingPending,
      AppFinishFirstLaunchOnboarding: ({ createDefaultProject }) =>
        finishFirstLaunchOnboarding(createDefaultProject).pipe(Effect.orDie),
      AppCheckAppExists: ({ appName }) => checkAppExists(appName).pipe(Effect.orDie),
      AppResolveAppPath: ({ appName }) => resolveAppPath(appName).pipe(Effect.orDie),
      AppDiscoverInstalledApps: (payload) => discoverInstalledApps(payload).pipe(Effect.orDie),
      AppSetBackgroundColor: ({ color }) => Effect.sync(() => setBackgroundColor(color)),
      AppExportDebugLogs: () => logging.exportDebug,
      AppSetForceFocus: ({ enabled }, context) => promise(() => setForceFocus(sender(handoff, context), enabled)),
      AppRecordFatalRendererError: ({ error }) =>
        scoped("renderer", Effect.logError("fatal renderer error", { ...error })),
      AppSetNativeTranslations: ({ value }, context) =>
        Effect.sync(() => {
          const contents = sender(handoff, context)
          const win = BrowserWindow.fromWebContents(contents)

          if (!win || win.isDestroyed() || win.webContents !== contents) {
            throw new Error("Invalid native translation sender")
          }

          const bundle = parseDesktopNativeBundle(value)

          if (!bundle) throw new Error("Invalid native translation bundle")

          if (!setNativeTranslations(bundle)) return
          createMenu({
            trigger: (id) => {
              const win = getLastFocusedWindow()

              if (win) sendMenuCommand(win, id)
            },
            installCli: () => runFork(showCliInstaller(desktopCli)),
            createWindow: lifecycle.createWindow,
            openExternal: (url) => runFork(openExternalURL(url)),
            relaunch: lifecycle.relaunch,
          })
        }),
      AppRelaunch: () => Effect.sync(lifecycle.relaunch),
      // The native confirmation is the protected interaction: a person reads what will be installed
      // and signs it here, in the process the agent cannot reach. The renderer cannot skip it, and the
      // signature covers exactly the record and fingerprint the person was shown.
      AppApproveExtension: ({ approvalID, decision, fingerprint, target }, context) =>
        Effect.gen(function* () {
          const contents = sender(handoff, context)
          const win = BrowserWindow.fromWebContents(contents)

          if (!win || win.isDestroyed() || win.webContents !== contents)
            return yield* Effect.fail({ code: "unavailable" as const, message: "The approving window is no longer available." })

          const authority = yield* Effect.try({
            try: () => ExtensionApprovalAuthority.ensure(),
            catch: () => ({ code: "unavailable" as const, message: "This app has no approval authority available." }),
          })

          const choice = yield* Effect.promise(() =>
            dialog.showMessageBox(win, {
              type: "warning",
              buttons: ["Approve", "Cancel"],
              defaultId: 1,
              cancelId: 1,
              noLink: true,
              title: "Approve extension change",
              message: `${decision === "approve" ? "Approve" : "Deny"}: ${target}`,
              detail:
                "This change runs code inside the OpenBots server and receives the same access as the app. " +
                `Only continue for a source you trust.\n\nFingerprint ${fingerprint.slice(0, 24)}…`,
            }),
          )

          if (choice.response !== 0)
            return yield* Effect.fail({ code: "cancelled" as const, message: "The operation was not approved." })
          const signedAt = Date.now()

          return { signature: authority.sign({ approvalID, decision, fingerprint, signedAt }), signedAt }
        }),
    })
  }),
)

function promise<A>(evaluate: () => A | Promise<A>) {
  return Effect.tryPromise(async () => evaluate()).pipe(Effect.orDie)
}
