import { Schema } from "effect"

export const DiscoveredAppPlatform = Schema.Literals(["windows", "macos", "linux"] as const)
export type DiscoveredAppPlatform = typeof DiscoveredAppPlatform.Type

export const DiscoveredAppLaunchTarget = Schema.Literals(["directory", "file"] as const)
export type DiscoveredAppLaunchTarget = typeof DiscoveredAppLaunchTarget.Type

export const DiscoveredAppStatus = Schema.Literals(["available", "unavailable"] as const)
export type DiscoveredAppStatus = typeof DiscoveredAppStatus.Type

export const DiscoveredApp = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  platform: DiscoveredAppPlatform,
  executablePath: Schema.String,
  icon: Schema.String,
  supportedTargets: Schema.Array(DiscoveredAppLaunchTarget),
  status: DiscoveredAppStatus,
})
export type DiscoveredApp = typeof DiscoveredApp.Type
