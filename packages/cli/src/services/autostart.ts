export * as Autostart from "./autostart"

import { execFile } from "node:child_process"
import os from "node:os"
import path from "node:path"
import { Effect, FileSystem } from "effect"
import { openbots_CHANNEL } from "../version"

/**
 * Login autostart for the per-user background server.
 *
 * The server itself already outlives the desktop window; what login registration adds is a start
 * after the user signs in, before any OpenBots client runs. Each platform gets its native per-user
 * mechanism: a Task Scheduler logon task on Windows, a LaunchAgent on macOS, and an XDG autostart
 * entry on Linux. All three run the packaged executable with fixed arguments — nothing here builds
 * a shell string, so a path or argument cannot become a command.
 */

export type Platform = "win32" | "darwin" | "linux"

export type Command = ReadonlyArray<string>

export type Registration = {
  readonly platform: Platform
  readonly command: Command
  readonly channel: string
  readonly home: string
  /** Resolved login name on Windows, such as `DOMAIN\user`; omitted for the current user. */
  readonly user?: string
}

const BASE_LABEL = "ai.openbots.service"

export function channelSuffix(channel: string) {
  return channel === "latest" || channel === "dev" || channel === "beta" || channel === "next"
    ? ""
    : `.${channel.replace(/[^a-zA-Z0-9._-]/g, "-")}`
}

export function label(channel: string) {
  return BASE_LABEL + channelSuffix(channel)
}

export function taskName(channel: string) {
  const suffix = channelSuffix(channel)
  return suffix ? `OpenBots Background Service (${suffix.slice(1)})` : "OpenBots Background Service"
}

export function desktopFile(channel: string) {
  return `openbots-service${channelSuffix(channel).replace(/\./g, "-")}.desktop`
}

// A darwin plist or Linux entry names a POSIX path even when generated on another OS for a test.
const joinFor = (platform: Platform, ...parts: ReadonlyArray<string>) =>
  platform === "win32" ? path.win32.join(...parts) : path.posix.join(...parts)

export function plistPath(home: string, channel: string) {
  return joinFor("darwin", home, "Library", "LaunchAgents", `${label(channel)}.plist`)
}

export function xdgPath(home: string, channel: string) {
  return joinFor("linux", home, ".config", "autostart", desktopFile(channel))
}

export function logDirectory(home: string, platform: Platform) {
  if (platform === "darwin") return joinFor("darwin", home, "Library", "Logs", "OpenBots")
  if (platform === "win32") return joinFor("win32", home, "AppData", "Local", "OpenBots", "logs")
  return joinFor("linux", home, ".local", "state", "openbots", "logs")
}

const xml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")

/** One Windows command-line argument, quoted the way `CommandLineToArgvW` reads it back. */
export function quoteWindows(argument: string) {
  if (argument.length > 0 && !/[\s"]/.test(argument)) return argument
  const escaped = argument.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, "$1$1")
  return '"' + escaped + '"'
}

/**
 * A least-privilege logon task for the current user.
 *
 * `IgnoreNew` makes a second start a no-op instead of a second server, the zero execution limit
 * lets the server run indefinitely, and restart-on-failure covers a crash without a login.
 */
export function windowsTaskXml(input: Registration) {
  const [executable, ...args] = input.command
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>Runs OpenBots scheduled jobs and chats after you sign in, even when the desktop app is closed.</Description>
    <URI>\\${xml(taskName(input.channel))}</URI>
  </RegistrationInfo>
  <Triggers>
    <LogonTrigger>
      <Enabled>true</Enabled>${input.user ? `\n      <UserId>${xml(input.user)}</UserId>` : ""}
    </LogonTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      ${input.user ? `<UserId>${xml(input.user)}</UserId>` : ""}
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <IdleSettings>
      <StopOnIdleEnd>false</StopOnIdleEnd>
      <RestartOnIdle>false</RestartOnIdle>
    </IdleSettings>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>7</Priority>
    <RestartOnFailure>
      <Interval>PT1M</Interval>
      <Count>3</Count>
    </RestartOnFailure>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>${xml(executable ?? "")}</Command>
      <Arguments>${xml(args.map(quoteWindows).join(" "))}</Arguments>
      <WorkingDirectory>${xml(input.home)}</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
`
}

/** A per-user LaunchAgent; `KeepAlive` restarts a crashed worker and `ThrottleInterval` bounds it. */
export function launchAgentPlist(input: Registration) {
  const logs = logDirectory(input.home, "darwin")
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${xml(label(input.channel))}</string>
  <key>ProgramArguments</key>
  <array>
${input.command.map((argument) => `    <string>${xml(argument)}</string>`).join("\n")}
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <dict>
    <key>SuccessfulExit</key>
    <false/>
  </dict>
  <key>ThrottleInterval</key>
  <integer>30</integer>
  <key>ProcessType</key>
  <string>Background</string>
  <key>StandardOutPath</key>
  <string>${xml(path.posix.join(logs, "service.log"))}</string>
  <key>StandardErrorPath</key>
  <string>${xml(path.posix.join(logs, "service.error.log"))}</string>
</dict>
</plist>
`
}

/** Desktop-entry quoting: double quotes, with `"`, `` ` ``, `$` and `\` escaped inside them. */
export function quoteDesktop(argument: string) {
  return `"${argument.replace(/(["`$\\])/g, "\\$1")}"`
}

export function xdgDesktopEntry(input: Registration) {
  return `[Desktop Entry]
Type=Application
Name=OpenBots Background Service
Comment=Keeps OpenBots scheduled jobs running after you sign in
Exec=${input.command.map(quoteDesktop).join(" ")}
Terminal=false
NoDisplay=true
X-GNOME-Autostart-enabled=true
`
}

export function session(home: string, platform: Platform, channel: string) {
  if (platform === "win32") return path.join(home, "AppData", "Local", "OpenBots", "autostart", `${channelSuffix(channel) ? channel : "latest"}.xml`)
  if (platform === "darwin") return plistPath(home, channel)
  return xdgPath(home, channel)
}

const run = (file: string, args: ReadonlyArray<string>) =>
  new Promise<{ readonly code: number; readonly stdout: string; readonly stderr: string }>((resolve) => {
    execFile(file, [...args], { windowsHide: true }, (error, stdout, stderr) => {
      const code = error && typeof (error as { code?: unknown }).code === "number" ? (error as { code: number }).code : error ? 1 : 0
      resolve({ code, stdout: String(stdout), stderr: String(stderr) })
    })
  })

/** Registers the login entry, replacing a previous one so an app update's new path takes effect. */
export const install = Effect.fn("Autostart.install")(function* (input: Registration) {
  const fs = yield* FileSystem.FileSystem
  const file = session(input.home, input.platform, input.channel)
  yield* fs.makeDirectory(input.platform === "win32" ? path.win32.dirname(file) : path.posix.dirname(file), { recursive: true })
  yield* fs.makeDirectory(logDirectory(input.home, input.platform), { recursive: true })

  if (input.platform === "win32") {
    // Task Scheduler reads a UTF-16 document; writing plain UTF-8 makes non-ASCII paths fail.
    yield* fs.writeFile(file, Buffer.from("\ufeff" + windowsTaskXml(input), "utf16le"))
    const created = yield* Effect.promise(() => run("schtasks", ["/Create", "/XML", file, "/TN", taskName(input.channel), "/F"]))
    if (created.code !== 0) return yield* Effect.fail(new Error(created.stderr.trim() || "schtasks could not register the task"))
    return file
  }

  if (input.platform === "darwin") {
    yield* fs.writeFileString(file, launchAgentPlist(input), { mode: 0o644 })
    const domain = `gui/${typeof process.getuid === "function" ? process.getuid() : 501}`
    // bootstrap reports an existing registration as an error; kickstart then picks up the new path.
    const bootstrapped = yield* Effect.promise(() => run("launchctl", ["bootstrap", domain, file]))
    if (bootstrapped.code !== 0) {
      const replaced = yield* Effect.promise(() => run("launchctl", ["bootout", `${domain}/${label(input.channel)}`]))
      const retried = yield* Effect.promise(() => run("launchctl", ["bootstrap", domain, file]))
      if (retried.code !== 0) {
        const loaded = yield* Effect.promise(() => run("launchctl", ["load", "-w", file]))
        if (loaded.code !== 0)
          return yield* Effect.fail(
            new Error(replaced.code === 0 ? retried.stderr.trim() || "launchctl bootstrap failed" : "launchctl is unavailable"),
          )
      }
    }
    const started = yield* Effect.promise(() => run("launchctl", ["kickstart", "-k", `${domain}/${label(input.channel)}`]))
    if (started.code !== 0) yield* Effect.logWarning("launchctl kickstart failed; the agent starts at next login", started.stderr)
    return file
  }

  yield* fs.writeFileString(file, xdgDesktopEntry(input), { mode: 0o644 })
  return file
})

/** Removes the login entry; uninstall leaves the server's data and registration file in place. */
export const uninstall = Effect.fn("Autostart.uninstall")(function* (input: Omit<Registration, "command">) {
  const fs = yield* FileSystem.FileSystem
  const file = session(input.home, input.platform, input.channel)

  if (input.platform === "win32") {
    yield* Effect.promise(() => run("schtasks", ["/Delete", "/TN", taskName(input.channel), "/F"]))
    yield* fs.remove(file).pipe(Effect.ignore)
    return
  }

  if (input.platform === "darwin") {
    const domain = `gui/${typeof process.getuid === "function" ? process.getuid() : 501}`
    yield* Effect.promise(() => run("launchctl", ["bootout", `${domain}/${label(input.channel)}`]))
  }

  yield* fs.remove(file).pipe(Effect.ignore)
})

export const status = Effect.fn("Autostart.status")(function* (input: Omit<Registration, "command">) {
  const fs = yield* FileSystem.FileSystem
  const file = session(input.home, input.platform, input.channel)
  if (input.platform === "win32") {
    const queried = yield* Effect.promise(() => run("schtasks", ["/Query", "/TN", taskName(input.channel)]))
    return { registered: queried.code === 0, file, detail: queried.code === 0 ? taskName(input.channel) : "not registered" }
  }
  const exists = yield* fs.exists(file)
  return { registered: exists, file, detail: exists ? file : "not registered" }
})

/** Keeps an enabled registration pointing at this executable after an update or reinstall. */
export const refresh = Effect.fn("Autostart.refresh")(function* (input: Registration & { readonly enabled: boolean }) {
  if (!input.enabled) return
  yield* install(input).pipe(
    Effect.catch((error) => Effect.logWarning("could not refresh login autostart", { error: String(error) })),
  )
})

export function currentPlatform(platform = process.platform): Platform {
  if (platform === "win32" || platform === "darwin") return platform
  return "linux"
}

export function loginUser() {
  if (process.platform !== "win32") return undefined
  const domain = process.env.USERDOMAIN
  const user = process.env.USERNAME ?? os.userInfo().username
  return domain && user ? `${domain}\\${user}` : user
}

export function currentChannel() {
  return openbots_CHANNEL
}
