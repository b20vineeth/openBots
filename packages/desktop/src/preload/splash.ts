import { contextBridge, ipcRenderer } from "electron"
import { SplashCloseChannel, SplashRetryChannel } from "../shared/splash-ipc"

// The splash window renders a static data URL with no Node access. Expose only the two outcomes its
// error state offers, never a general IPC bridge.
contextBridge.exposeInMainWorld("openbotsSplash", {
  retry: () => ipcRenderer.send(SplashRetryChannel),
  close: () => ipcRenderer.send(SplashCloseChannel),
})
