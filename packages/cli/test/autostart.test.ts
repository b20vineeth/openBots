import { NodeFileSystem } from "@effect/platform-node"
import { Effect, FileSystem } from "effect"
import { expect, test } from "bun:test"
import path from "path"
import { Autostart } from "../src/services/autostart"
import { tmpdir } from "./fixture/tmpdir"

const registration = (home: string, platform: Autostart.Platform = "win32"): Autostart.Registration => ({
  platform,
  command: ["C:\\Program Files\\OpenBots\\openbots.exe", "serve", "--service"],
  channel: "latest",
  home,
  user: "DESKTOP\\ada",
})

test("derives per-channel names for each platform's native mechanism", () => {
  expect(Autostart.label("latest")).toBe("ai.openbots.service")
  expect(Autostart.label("beta")).toBe("ai.openbots.service")
  expect(Autostart.label("canary")).toBe("ai.openbots.service.canary")
  expect(Autostart.taskName("latest")).toBe("OpenBots Background Service")
  expect(Autostart.taskName("canary")).toBe("OpenBots Background Service (canary)")
  expect(Autostart.desktopFile("latest")).toBe("openbots-service.desktop")
  expect(Autostart.plistPath("/Users/ada", "latest")).toBe("/Users/ada/Library/LaunchAgents/ai.openbots.service.plist")
})

test("windows task is per-user, least privilege, single instance, and restartable", () => {
  const xml = Autostart.windowsTaskXml(registration("C:\\Users\\ada"))

  expect(xml).toContain("<LogonType>InteractiveToken</LogonType>")
  expect(xml).toContain("<RunLevel>LeastPrivilege</RunLevel>")
  expect(xml).toContain("<MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>")
  expect(xml).toContain("<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>")
  expect(xml).toContain("<RestartOnFailure>")
  expect(xml).toContain("<UserId>DESKTOP\\ada</UserId>")
  expect(xml).toContain("<Command>C:\\Program Files\\OpenBots\\openbots.exe</Command>")
  expect(xml).toContain("<Arguments>serve --service</Arguments>")
})

test("windows task escapes paths instead of splicing them into markup", () => {
  const xml = Autostart.windowsTaskXml({
    ...registration("C:\\Users\\ada"),
    command: ["C:\\Tools & Bots\\openbots.exe", "serve", "--service"],
  })
  expect(xml).toContain("<Command>C:\\Tools &amp; Bots\\openbots.exe</Command>")
  expect(xml).not.toContain("C:\\Tools & Bots")
})

test("quotes windows arguments the way CommandLineToArgvW parses them", () => {
  expect(Autostart.quoteWindows("serve")).toBe("serve")
  expect(Autostart.quoteWindows("C:\\Program Files\\OpenBots")).toBe('"C:\\Program Files\\OpenBots"')
  expect(Autostart.quoteWindows("a\\")).toBe("a\\")
  expect(Autostart.quoteWindows('say "hi"')).toBe('"say \\"hi\\""')
})

test("launch agent runs at load, stays resident, and logs under the home directory", () => {
  const plist = Autostart.launchAgentPlist(registration("/Users/ada", "darwin"))

  expect(plist).toContain("<key>ProgramArguments</key>")
  expect(plist).toContain("<string>C:\\Program Files\\OpenBots\\openbots.exe</string>")
  expect(plist).toContain("<key>RunAtLoad</key>\n  <true/>")
  expect(plist).toContain("<key>KeepAlive</key>")
  expect(plist).toContain("<string>/Users/ada/Library/Logs/OpenBots/service.log</string>")
})

test("launch agent escapes plist values", () => {
  const plist = Autostart.launchAgentPlist({
    ...registration("/Users/ada", "darwin"),
    command: ["/Applications/A & B/OpenBots", "serve", "--service"],
  })
  expect(plist).toContain("<string>/Applications/A &amp; B/OpenBots</string>")
})

test("desktop entry quotes every argument", () => {
  const entry = Autostart.xdgDesktopEntry({
    ...registration("/home/ada", "linux"),
    command: ["/opt/Open Bots/openbots", "serve", "--service"],
  })
  expect(entry).toContain('Exec="/opt/Open Bots/openbots" "serve" "--service"')
  expect(entry).toContain("X-GNOME-Autostart-enabled=true")
})

test("installing on linux writes one autostart entry and uninstalling removes it", async () => {
  await using home = await tmpdir()
  const input = { ...registration(home.path, "linux"), command: ["/opt/openbots", "serve", "--service"] }
  const run = <A, E>(effect: Effect.Effect<A, E, FileSystem.FileSystem>) =>
    Effect.runPromise(effect.pipe(Effect.provide(NodeFileSystem.layer)))

  const file = await run(Autostart.install(input))
  expect(file).toBe(path.posix.join(home.path, ".config", "autostart", "openbots-service.desktop"))
  const entry = await Bun.file(file).text()
  expect(entry).toContain('Exec="/opt/openbots" "serve" "--service"')
  expect((await run(Autostart.status(input))).registered).toBe(true)

  await run(Autostart.uninstall(input))
  expect((await run(Autostart.status(input))).registered).toBe(false)
})
