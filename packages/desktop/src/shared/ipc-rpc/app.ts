import { ExtensionApproval } from "@openbots/schema/extension-approval"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { DiscoveredApp } from "./discovered-app"

const ServerReadyData = Schema.Struct({
  url: Schema.String,
})

export const AppAwaitInitialization = Rpc.make("AppAwaitInitialization", { success: ServerReadyData })

export const AppReconnectService = Rpc.make("AppReconnectService", { success: ServerReadyData })

export const AppConsumeInitialDeepLinks = Rpc.make("AppConsumeInitialDeepLinks", {
  success: Schema.Array(Schema.String),
})

export const AppIsFirstLaunchOnboardingPending = Rpc.make("AppIsFirstLaunchOnboardingPending", {
  success: Schema.Boolean,
})

export const AppFinishFirstLaunchOnboarding = Rpc.make("AppFinishFirstLaunchOnboarding", {
  payload: { createDefaultProject: Schema.Boolean },
  success: Schema.NullOr(Schema.String),
})

export const AppCheckAppExists = Rpc.make("AppCheckAppExists", {
  payload: { appName: Schema.String },
  success: Schema.Boolean,
})

export const AppResolveAppPath = Rpc.make("AppResolveAppPath", {
  payload: { appName: Schema.String },
  success: Schema.NullOr(Schema.String),
})

export const AppDiscoverInstalledApps = Rpc.make("AppDiscoverInstalledApps", {
  payload: { refresh: Schema.optional(Schema.Boolean) },
  success: Schema.Array(DiscoveredApp),
})

export const AppSetBackgroundColor = Rpc.make("AppSetBackgroundColor", {
  payload: { color: Schema.String },
})

export const AppExportDebugLogs = Rpc.make("AppExportDebugLogs", { success: Schema.String })

export const AppSetForceFocus = Rpc.make("AppSetForceFocus", {
  payload: { enabled: Schema.Boolean },
})

export const AppRecordFatalRendererError = Rpc.make("AppRecordFatalRendererError", {
  payload: {
    error: Schema.Struct({
      error: Schema.String,
      url: Schema.String,
      version: Schema.optionalKey(Schema.String),
      platform: Schema.String,
      os: Schema.optionalKey(Schema.String),
    }),
  },
})

export const AppSetNativeTranslations = Rpc.make("AppSetNativeTranslations", {
  payload: { value: Schema.Unknown },
})

export const AppRelaunch = Rpc.make("AppRelaunch")

/**
 * A person's answer to an extension approval. The main process shows the native confirmation and
 * signs the answer with the key only it holds; the renderer never sees the key or decides what was
 * approved, because the fingerprint is checked against the record the server issued.
 */
export const AppApproveExtension = Rpc.make("AppApproveExtension", {
  payload: {
    approvalID: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(256)),
    decision: Schema.Literals(["approve", "deny"]),
    fingerprint: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(256)),
    /** The record itself, so the dialog shows what the signature covers rather than a label. */
    request: ExtensionApproval.Request,
  },
  success: Schema.Struct({ signature: Schema.String, signedAt: Schema.Finite }),
  error: Schema.Struct({ code: Schema.Literals(["cancelled", "unavailable"]), message: Schema.String }),
})

export const AppRpcs = RpcGroup.make(
  AppAwaitInitialization,
  AppReconnectService,
  AppConsumeInitialDeepLinks,
  AppIsFirstLaunchOnboardingPending,
  AppFinishFirstLaunchOnboarding,
  AppCheckAppExists,
  AppResolveAppPath,
  AppDiscoverInstalledApps,
  AppSetBackgroundColor,
  AppExportDebugLogs,
  AppSetForceFocus,
  AppRecordFatalRendererError,
  AppSetNativeTranslations,
  AppRelaunch,
  AppApproveExtension,
)
