import type { OS } from "../sdk/core"

/**
 * The Open in catalog. Order is the product's menu order: the file manager is
 * rendered separately as the first item, then the supported editors and
 * terminals in priority order, then the extra editors this build offers.
 *
 * Every entry is filtered by native discovery before it is shown, so listing an
 * app here never implies it is installed.
 */
export const MAC_OPEN_APPS = [
  { id: "vscode", label: "open.app.vscode", icon: "vscode", openWith: "Visual Studio Code" },
  { id: "intellij-idea", label: "open.app.intellijIdea", icon: "intellij-idea", openWith: "IntelliJ IDEA" },
  { id: "textedit", label: "open.app.textedit", icon: "textedit", openWith: "TextEdit" },
  { id: "terminal", label: "open.app.terminal", icon: "terminal", openWith: "Terminal" },
  { id: "powershell", label: "open.app.powershell", icon: "powershell", openWith: "pwsh" },
  { id: "cursor", label: "open.app.cursor", icon: "cursor", openWith: "Cursor" },
  { id: "zed", label: "open.app.zed", icon: "zed", openWith: "Zed" },
  { id: "textmate", label: "open.app.textmate", icon: "textmate", openWith: "TextMate" },
  { id: "antigravity", label: "open.app.antigravity", icon: "antigravity", openWith: "Antigravity" },
  { id: "iterm2", label: "open.app.iterm2", icon: "iterm2", openWith: "iTerm" },
  { id: "ghostty", label: "open.app.ghostty", icon: "ghostty", openWith: "Ghostty" },
  { id: "warp", label: "open.app.warp", icon: "warp", openWith: "Warp" },
  { id: "xcode", label: "open.app.xcode", icon: "xcode", openWith: "Xcode" },
  { id: "android-studio", label: "open.app.androidStudio", icon: "android-studio", openWith: "Android Studio" },
  { id: "sublime-text", label: "open.app.sublimeText", icon: "sublime-text", openWith: "Sublime Text" },
] as const

export const WINDOWS_OPEN_APPS = [
  { id: "vscode", label: "open.app.vscode", icon: "vscode", openWith: "code" },
  { id: "intellij-idea", label: "open.app.intellijIdea", icon: "intellij-idea", openWith: "idea64" },
  { id: "notepad", label: "open.app.notepad", icon: "notepad", openWith: "notepad" },
  { id: "notepad-plus-plus", label: "open.app.notepadPlusPlus", icon: "notepad-plus-plus", openWith: "notepad++" },
  { id: "windows-terminal", label: "open.app.windowsTerminal", icon: "windows-terminal", openWith: "wt" },
  { id: "powershell", label: "open.app.powershell", icon: "powershell", openWith: "powershell" },
  { id: "git-bash", label: "open.app.gitBash", icon: "git-bash", openWith: "git-bash" },
  { id: "cursor", label: "open.app.cursor", icon: "cursor", openWith: "cursor" },
  { id: "zed", label: "open.app.zed", icon: "zed", openWith: "zed" },
  { id: "sublime-text", label: "open.app.sublimeText", icon: "sublime-text", openWith: "Sublime Text" },
] as const

export const LINUX_OPEN_APPS = [
  { id: "vscode", label: "open.app.vscode", icon: "vscode", openWith: "code" },
  { id: "cursor", label: "open.app.cursor", icon: "cursor", openWith: "cursor" },
  { id: "zed", label: "open.app.zed", icon: "zed", openWith: "zed" },
  { id: "sublime-text", label: "open.app.sublimeText", icon: "sublime-text", openWith: "Sublime Text" },
] as const

export function openAppsForOS(os: OS) {
  if (os === "macos") return MAC_OPEN_APPS

  if (os === "windows") return WINDOWS_OPEN_APPS

  return LINUX_OPEN_APPS
}

// File manager names match the host's project menus.
export function fileManagerApp(os: OS) {
  if (os === "macos") return { label: "open.finder", icon: "finder" } as const

  if (os === "windows") return { label: "open.fileExplorer", icon: "file-explorer" } as const

  return { label: "open.fileManager", icon: "finder" } as const
}

/**
 * Editors that native discovery reports as file-only cannot take a folder, so
 * they are offered from the file context menu instead of the project menu.
 * Missing discovery detail falls back to accepting both targets.
 */
export function acceptsTarget(supportedTargets: readonly string[] | undefined, target: "file" | "directory") {
  if (target === "file") return true

  return (supportedTargets ?? ["directory", "file"]).includes("directory")
}
