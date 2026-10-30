import { execFile } from "node:child_process"
import util from "node:util"
import { Effect, FileSystem, Path } from "effect"
import type { DiscoveredApp, DiscoveredAppPlatform } from "../../shared/ipc-rpc/discovered-app"

const execFilePromise = util.promisify(execFile)

type AppDefinition = {
  id: string
  name: string
  icon: string
  /** Launch targets this app can take; text editors only accept files. */
  targets?: Array<"directory" | "file">
  windows?: {
    regAppPaths?: string[]
    regUninstallNames?: (string | RegExp)[]
    envPaths?: string[]
    whereCommands?: string[]
    toolboxPatterns?: string[]
  }
  macos?: {
    bundleIds?: string[]
    appNames?: string[]
    cliCommands?: string[]
  }
}

const SUPPORTED_APPS: AppDefinition[] = [
  {
    id: "vscode",
    name: "Visual Studio Code",
    icon: "vscode",
    windows: {
      regAppPaths: ["code.exe"],
      regUninstallNames: [/^Microsoft Visual Studio Code/i, /^Visual Studio Code/i],
      whereCommands: ["code"],
      envPaths: [
        "${LOCALAPPDATA}\\Programs\\Microsoft VS Code\\Code.exe",
        "${PROGRAMFILES}\\Microsoft VS Code\\Code.exe",
      ],
    },
    macos: {
      bundleIds: ["com.microsoft.VSCode"],
      appNames: ["Visual Studio Code.app"],
      cliCommands: ["code"],
    },
  },
  {
    id: "cursor",
    name: "Cursor",
    icon: "cursor",
    windows: {
      regAppPaths: ["cursor.exe"],
      regUninstallNames: [/^Cursor/i],
      whereCommands: ["cursor"],
      envPaths: [
        "${LOCALAPPDATA}\\Programs\\cursor\\Cursor.exe",
        "${LOCALAPPDATA}\\Programs\\Cursor\\Cursor.exe",
      ],
    },
    macos: {
      bundleIds: ["com.todesktop.230313mzl4w4u92", "com.cursor.Cursor"],
      appNames: ["Cursor.app"],
      cliCommands: ["cursor"],
    },
  },
  {
    id: "zed",
    name: "Zed",
    icon: "zed",
    windows: {
      regAppPaths: ["zed.exe"],
      regUninstallNames: [/^Zed/i],
      whereCommands: ["zed"],
      envPaths: [
        "${LOCALAPPDATA}\\Programs\\Zed\\zed.exe",
        "${LOCALAPPDATA}\\Zed\\zed.exe",
      ],
    },
    macos: {
      bundleIds: ["dev.zed.Zed"],
      appNames: ["Zed.app"],
      cliCommands: ["zed"],
    },
  },
  {
    id: "sublime-text",
    name: "Sublime Text",
    icon: "sublime-text",
    windows: {
      regAppPaths: ["sublime_text.exe", "subl.exe"],
      regUninstallNames: [/^Sublime Text/i],
      whereCommands: ["subl"],
      envPaths: [
        "${PROGRAMFILES}\\Sublime Text\\sublime_text.exe",
        "${PROGRAMFILES}\\Sublime Text 3\\sublime_text.exe",
        "${PROGRAMFILES(X86)}\\Sublime Text\\sublime_text.exe",
        "${PROGRAMFILES(X86)}\\Sublime Text 3\\sublime_text.exe",
      ],
    },
    macos: {
      bundleIds: ["com.sublimetext.4", "com.sublimetext.3"],
      appNames: ["Sublime Text.app"],
      cliCommands: ["subl"],
    },
  },
  {
    id: "intellij-idea",
    name: "IntelliJ IDEA",
    icon: "intellij-idea",
    windows: {
      regAppPaths: ["idea64.exe", "idea.exe"],
      regUninstallNames: [/^IntelliJ IDEA/i],
      whereCommands: ["idea64", "idea"],
      envPaths: [
        "${PROGRAMFILES}\\JetBrains\\IntelliJ IDEA*\\bin\\idea64.exe",
        "${LOCALAPPDATA}\\Programs\\IntelliJ IDEA*\\bin\\idea64.exe",
      ],
      toolboxPatterns: [
        "${LOCALAPPDATA}\\JetBrains\\Toolbox\\apps\\IDEA-U\\*\\*\\bin\\idea64.exe",
        "${LOCALAPPDATA}\\JetBrains\\Toolbox\\apps\\IDEA-C\\*\\*\\bin\\idea64.exe",
        "${LOCALAPPDATA}\\JetBrains\\Toolbox\\apps\\intellij-idea-ultimate\\*\\*\\bin\\idea64.exe",
        "${LOCALAPPDATA}\\JetBrains\\Toolbox\\apps\\intellij-idea-community\\*\\*\\bin\\idea64.exe",
      ],
    },
    macos: {
      bundleIds: ["com.jetbrains.intellij", "com.jetbrains.intellij.ce"],
      appNames: ["IntelliJ IDEA.app", "IntelliJ IDEA Ultimate.app", "IntelliJ IDEA CE.app", "IntelliJ IDEA Community Edition.app"],
      cliCommands: ["idea"],
    },
  },
  {
    id: "notepad",
    name: "Notepad",
    icon: "notepad",
    targets: ["file"],
    windows: {
      regAppPaths: ["notepad.exe"],
      whereCommands: ["notepad"],
      envPaths: ["${SYSTEMROOT}\\System32\\notepad.exe", "${SYSTEMROOT}\\notepad.exe"],
    },
  },
  {
    id: "textedit",
    name: "TextEdit",
    icon: "textedit",
    targets: ["file"],
    macos: {
      bundleIds: ["com.apple.TextEdit"],
      appNames: ["TextEdit.app"],
    },
  },
  {
    id: "terminal",
    name: "Terminal",
    icon: "terminal",
    macos: {
      bundleIds: ["com.apple.Terminal"],
      appNames: ["Terminal.app"],
    },
  },
  {
    id: "notepad-plus-plus",
    name: "Notepad++",
    icon: "notepad-plus-plus",
    targets: ["file"],
    windows: {
      regAppPaths: ["notepad++.exe"],
      regUninstallNames: [/^Notepad\+\+/i],
      whereCommands: ["notepad++"],
      envPaths: [
        "${PROGRAMFILES}\\Notepad++\\notepad++.exe",
        "${PROGRAMFILES(X86)}\\Notepad++\\notepad++.exe",
      ],
    },
  },
  {
    id: "powershell",
    name: "PowerShell",
    icon: "powershell",
    windows: {
      regAppPaths: ["pwsh.exe", "powershell.exe"],
      regUninstallNames: [/^PowerShell/i],
      whereCommands: ["pwsh", "powershell"],
      envPaths: [
        "${SYSTEMROOT}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
        "${PROGRAMFILES}\\PowerShell\\7\\pwsh.exe",
      ],
    },
    macos: {
      cliCommands: ["pwsh"],
    },
  },
  {
    id: "windows-terminal",
    name: "Windows Terminal",
    icon: "windows-terminal",
    windows: {
      regAppPaths: ["wt.exe"],
      regUninstallNames: [/^Windows Terminal/i],
      whereCommands: ["wt"],
      envPaths: [
        "${LOCALAPPDATA}\\Microsoft\\WindowsApps\\wt.exe",
      ],
    },
  },
  {
    id: "git-bash",
    name: "Git Bash",
    icon: "git-bash",
    windows: {
      regAppPaths: ["git-bash.exe"],
      regUninstallNames: [/^Git$/i, /^Git /i],
      whereCommands: ["git-bash"],
      envPaths: [
        "${PROGRAMFILES}\\Git\\git-bash.exe",
        "${PROGRAMFILES(X86)}\\Git\\git-bash.exe",
        "${LOCALAPPDATA}\\Programs\\Git\\git-bash.exe",
      ],
    },
  },
]

/**
 * Menu order shown to the user, per platform. Detection order is an implementation
 * detail, so results are sorted here; apps outside the list keep their discovery order.
 */
const MENU_ORDER: Record<DiscoveredAppPlatform, string[]> = {
  windows: [
    "explorer",
    "vscode",
    "intellij-idea",
    "notepad",
    "notepad-plus-plus",
    "windows-terminal",
    "powershell",
    "git-bash",
  ],
  macos: ["finder", "vscode", "intellij-idea", "textedit", "terminal", "powershell"],
  linux: ["vscode", "cursor", "zed", "sublime-text"],
}

function menuRank(platform: DiscoveredAppPlatform, id: string) {
  const order = MENU_ORDER[platform]
  const index = order.indexOf(id)
  return index === -1 ? order.length : index
}

let cachedApps: DiscoveredApp[] | null = null

export const discoverInstalledApps = Effect.fn("DesktopFiles.discoverInstalledApps")(function* (options?: { refresh?: boolean }) {
  if (!options?.refresh && cachedApps) {
    return cachedApps
  }

  const platform: DiscoveredAppPlatform =
    process.platform === "win32" ? "windows" : process.platform === "darwin" ? "macos" : "linux"

  const discovered: DiscoveredApp[] = []

  // Always insert File Manager / Explorer as the first entry
  if (platform === "windows") {
    discovered.push({
      id: "explorer",
      name: "File Explorer",
      platform: "windows",
      executablePath: process.env.SYSTEMROOT ? `${process.env.SYSTEMROOT}\\explorer.exe` : "explorer.exe",
      icon: "file-explorer",
      supportedTargets: ["directory", "file"],
      status: "available",
    })
  } else if (platform === "macos") {
    discovered.push({
      id: "finder",
      name: "Finder",
      platform: "macos",
      executablePath: "/System/Library/CoreServices/Finder.app",
      icon: "finder",
      supportedTargets: ["directory", "file"],
      status: "available",
    })
  }

  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path

  if (platform === "windows") {
    const windowsApps = yield* discoverWindowsApps(fs, path)
    discovered.push(...windowsApps)
  } else if (platform === "macos") {
    const macosApps = yield* discoverMacosApps(fs, path)
    discovered.push(...macosApps)
  }

  // Stable sort keeps unknown apps in discovery order after the known ones.
  const ordered = discovered
    .map((app, index) => ({ app, index }))
    .sort((a, b) => menuRank(platform, a.app.id) - menuRank(platform, b.app.id) || a.index - b.index)
    .map((entry) => entry.app)

  cachedApps = ordered
  return ordered
})

export function clearDiscoveryCache() {
  cachedApps = null
}

const discoverWindowsApps = Effect.fnUntraced(function* (fs: FileSystem.FileSystem, path: Path.Path) {
  const result: DiscoveredApp[] = []

  // Read registry App Paths once in bulk
  const appPathsRegistry = yield* queryWindowsAppPaths()

  // Read registry Uninstall keys once in bulk
  const uninstallRegistry = yield* queryWindowsUninstallEntries()

  for (const def of SUPPORTED_APPS) {
    if (!def.windows) continue

    const foundPath = yield* resolveWindowsAppExecutable(def, appPathsRegistry, uninstallRegistry, fs, path)
    if (foundPath) {
      result.push({
        id: def.id,
        name: def.name,
        platform: "windows",
        executablePath: foundPath,
        icon: def.icon,
        supportedTargets: def.targets ?? ["directory", "file"],
        status: "available",
      })
    }
  }

  return result
})

const discoverMacosApps = Effect.fnUntraced(function* (fs: FileSystem.FileSystem, path: Path.Path) {
  const result: DiscoveredApp[] = []

  for (const def of SUPPORTED_APPS) {
    if (!def.macos) continue

    const foundPath = yield* resolveMacosAppExecutable(def, fs, path)
    if (foundPath) {
      result.push({
        id: def.id,
        name: def.name,
        platform: "macos",
        executablePath: foundPath,
        icon: def.icon,
        supportedTargets: def.targets ?? ["directory", "file"],
        status: "available",
      })
    }
  }

  return result
})

function queryWindowsAppPaths() {
  return Effect.tryPromise(async () => {
    const map = new Map<string, string>()
    const keys = [
      "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths",
      "HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths",
      "HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\App Paths",
    ]

    for (const key of keys) {
      try {
        const { stdout } = await execFilePromise("reg", ["query", key], { windowsHide: true })
        const subkeys = stdout
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter((line) => line.startsWith(key))

        for (const subkey of subkeys) {
          const exeName = subkey.slice(key.length + 1).toLowerCase()
          if (!map.has(exeName)) {
            try {
              const { stdout: valOut } = await execFilePromise("reg", ["query", subkey, "/ve"], { windowsHide: true })
              const match = valOut.match(/REG_SZ\s+(.+)$/m)
              if (match?.[1]) {
                const cleaned = match[1].trim().replace(/^"(.*)"$/, "$1")
                map.set(exeName, cleaned)
              }
            } catch {
              // Ignore single key query failure
            }
          }
        }
      } catch {
        // Ignore key missing
      }
    }
    return map
  }).pipe(Effect.orElseSucceed(() => new Map<string, string>()))
}

type UninstallEntry = {
  displayName?: string
  displayIcon?: string
  installLocation?: string
}

function queryWindowsUninstallEntries() {
  return Effect.tryPromise(async () => {
    const list: UninstallEntry[] = []
    const roots = [
      "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
      "HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
      "HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
    ]

    for (const root of roots) {
      try {
        const { stdout } = await execFilePromise("reg", ["query", root, "/s"], { windowsHide: true, maxBuffer: 10 * 1024 * 1024 })
        const sections = stdout.split(/\r?\n\r?\n/)
        for (const sec of sections) {
          const nameMatch = sec.match(/^\s*DisplayName\s+REG_SZ\s+(.+)$/m)
          const iconMatch = sec.match(/^\s*DisplayIcon\s+REG_SZ\s+(.+)$/m)
          const locMatch = sec.match(/^\s*InstallLocation\s+REG_SZ\s+(.+)$/m)

          if (nameMatch || iconMatch || locMatch) {
            list.push({
              displayName: nameMatch?.[1]?.trim(),
              displayIcon: iconMatch?.[1]?.trim().replace(/^"(.*)"$/, "$1"),
              installLocation: locMatch?.[1]?.trim().replace(/^"(.*)"$/, "$1"),
            })
          }
        }
      } catch {
        // Ignore root read failure
      }
    }
    return list
  }).pipe(Effect.orElseSucceed(() => [] as UninstallEntry[]))
}

const resolveWindowsAppExecutable = Effect.fnUntraced(function* (
  def: AppDefinition,
  appPathsMap: Map<string, string>,
  uninstallEntries: UninstallEntry[],
  fs: FileSystem.FileSystem,
  path: Path.Path,
) {
  const win = def.windows
  if (!win) return null

  // 1. Check App Paths
  if (win.regAppPaths) {
    for (const appPathKey of win.regAppPaths) {
      const target = appPathsMap.get(appPathKey.toLowerCase())
      if (target && (yield* checkFileExists(fs, target))) {
        return target
      }
    }
  }

  // 2. Check Uninstall Entries (DisplayIcon or InstallLocation)
  if (win.regUninstallNames) {
    for (const pattern of win.regUninstallNames) {
      for (const entry of uninstallEntries) {
        if (!entry.displayName) continue
        const matches = typeof pattern === "string" ? entry.displayName.includes(pattern) : pattern.test(entry.displayName)
        if (matches) {
          // Check displayIcon
          if (entry.displayIcon) {
            const rawIcon = entry.displayIcon.split(",")[0].trim().replace(/^"(.*)"$/, "$1")
            if (rawIcon.toLowerCase().endsWith(".exe") && (yield* checkFileExists(fs, rawIcon))) {
              return rawIcon
            }
          }
          // Check installLocation
          if (entry.installLocation) {
            const loc = entry.installLocation
            if (def.id === "git-bash") {
              const candidate = path.join(loc, "git-bash.exe")
              if (yield* checkFileExists(fs, candidate)) return candidate
            } else if (def.id === "intellij-idea") {
              const candidate = path.join(loc, "bin", "idea64.exe")
              if (yield* checkFileExists(fs, candidate)) return candidate
            } else if (def.id === "vscode") {
              const candidate = path.join(loc, "Code.exe")
              if (yield* checkFileExists(fs, candidate)) return candidate
            } else if (def.id === "notepad-plus-plus") {
              const candidate = path.join(loc, "notepad++.exe")
              if (yield* checkFileExists(fs, candidate)) return candidate
            }
          }
        }
      }
    }
  }

  // 3. Known env paths
  if (win.envPaths) {
    for (const template of win.envPaths) {
      const expanded = expandEnvVars(template)
      if (expanded.includes("*")) {
        const found = yield* resolveGlobFirst(fs, path, expanded)
        if (found) return found
      } else if (yield* checkFileExists(fs, expanded)) {
        return expanded
      }
    }
  }

  // 4. JetBrains Toolbox patterns
  if (win.toolboxPatterns) {
    for (const template of win.toolboxPatterns) {
      const expanded = expandEnvVars(template)
      const found = yield* resolveGlobFirst(fs, path, expanded)
      if (found) return found
    }
  }

  // 5. PATH-based discovery via `where`
  if (win.whereCommands) {
    for (const cmd of win.whereCommands) {
      const found = yield* Effect.tryPromise(async () => {
        try {
          const { stdout } = await execFilePromise("where", [cmd], { windowsHide: true })
          const lines = stdout.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0)
          const exe = lines.find((l) => l.toLowerCase().endsWith(".exe"))
          if (exe) return exe
          return lines[0] ?? null
        } catch {
          return null
        }
      }).pipe(Effect.orElseSucceed(() => null))

      if (found && (yield* checkFileExists(fs, found))) {
        return found
      }
    }
  }

  return null
})

const resolveMacosAppExecutable = Effect.fnUntraced(function* (
  def: AppDefinition,
  fs: FileSystem.FileSystem,
  path: Path.Path,
) {
  const mac = def.macos
  if (!mac) return null

  // 1. Launch Services bundle id check via mdfind
  if (mac.bundleIds) {
    for (const bundleId of mac.bundleIds) {
      const appPath = yield* Effect.tryPromise(async () => {
        try {
          const { stdout } = await execFilePromise("mdfind", [`kMDItemCFBundleIdentifier == '${bundleId}'`])
          const line = stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)[0]
          return line || null
        } catch {
          return null
        }
      }).pipe(Effect.orElseSucceed(() => null))

      if (appPath && (yield* checkFileExists(fs, appPath))) {
        return appPath
      }
    }
  }

  // 2. /Applications and ~/Applications
  if (mac.appNames) {
    const home = process.env.HOME
    // Utilities holds Terminal and other system tools.
    const dirs = ["/Applications", "/System/Applications", "/System/Applications/Utilities"]
    if (home) dirs.push(`${home}/Applications`)

    for (const name of mac.appNames) {
      for (const dir of dirs) {
        const full = path.join(dir, name)
        if (yield* checkFileExists(fs, full)) {
          return full
        }
      }
    }
  }

  // 3. CLI executable locations via which / known paths
  if (mac.cliCommands) {
    for (const cmd of mac.cliCommands) {
      const found = yield* Effect.tryPromise(async () => {
        try {
          const { stdout } = await execFilePromise("which", [cmd])
          const line = stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)[0]
          return line || null
        } catch {
          return null
        }
      }).pipe(Effect.orElseSucceed(() => null))

      if (found && (yield* checkFileExists(fs, found))) {
        return found
      }
    }
  }

  return null
})

function expandEnvVars(template: string): string {
  return template.replace(/\$\{([^}]+)\}/g, (_, varName) => {
    return process.env[varName] ?? ""
  })
}

function checkFileExists(fs: FileSystem.FileSystem, filePath: string) {
  return fs.exists(filePath).pipe(Effect.orElseSucceed(() => false))
}

const resolveGlobFirst = Effect.fnUntraced(function* (fs: FileSystem.FileSystem, path: Path.Path, pattern: string) {
  // Support simple multi-level wildcard paths like C:\Dir\Prefix*\bin\*.exe
  const parts = pattern.split(/[\\/]/)
  let currentDirs: string[] = [""]

  // If starts with drive letter e.g. C:
  if (parts[0] && parts[0].includes(":")) {
    currentDirs = [parts[0] + "\\"]
    parts.shift()
  } else if (parts[0] === "") {
    currentDirs = ["/"]
    parts.shift()
  }

  for (const part of parts) {
    if (!part) continue
    if (!part.includes("*")) {
      currentDirs = currentDirs.map((d) => path.join(d, part))
    } else {
      const nextDirs: string[] = []
      const regex = new RegExp("^" + part.replace(/\./g, "\\.").replace(/\*/g, ".*") + "$", "i")
      for (const parent of currentDirs) {
        const entries = yield* fs.readDirectory(parent).pipe(Effect.orElseSucceed(() => []))
        for (const entry of entries) {
          if (regex.test(entry)) {
            nextDirs.push(path.join(parent, entry))
          }
        }
      }
      currentDirs = nextDirs
    }
    if (currentDirs.length === 0) break
  }

  for (const candidate of currentDirs) {
    if (yield* checkFileExists(fs, candidate)) {
      return candidate
    }
  }

  return null
})
