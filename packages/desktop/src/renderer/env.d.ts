import type { ElectronNative } from "../preload/types"

declare global {
  interface ImportMetaEnv {
    readonly openbots_TEST_ONBOARDING: boolean
  }

  interface Window {
    electron: ElectronNative
    __openbots__?: {
      deepLinks?: string[]
    }
  }
}
