/**
 * Measures what an AppContainer can actually do when ancestors of an authorized directory carry a
 * narrow ACE, using a disposable volume (`subst` over a directory the test owns) so no production
 * ACL - and in particular no volume-root ACL - is touched. Every check is a real sandboxed execution
 * through the packaged launcher; nothing here is simulated.
 *
 * Opt in with `OB40_ANCESTOR_PROBE=1` from `packages/core`: the probe rewrites ACLs of directories it
 * created and holds drive letters while it runs.
 */

import { spawn, spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "bun:test"
import { WindowsRuntime } from "../src/process/runtime/windows.js"

const launcherPath = path.join(import.meta.dir, "..", "native", "windows-sandbox", "bin", "openbots-sandbox.exe")
const helperPath = path.join(import.meta.dir, "fixtures", "ancestor-access.ps1")
const available = process.platform === "win32" && existsSync(launcherPath) && existsSync(launcherPath + ".manifest.json")
const live = available && process.env.OB40_ANCESTOR_PROBE === "1" ? it : it.skip
const systemRoot = process.env.SystemRoot ?? "C:\\Windows"

// The launcher derives one profile per execution; naming it here lets the probe grant ACEs to the
// exact SID the sandbox will use, because an AppContainer SID is derived from its profile name.
const projectID = "ob40-ancestor-probe"
const executionID = "ancestor"
const profileName =
  "OpenBots.Job." +
  new Bun.CryptoHasher("sha256").update(`${projectID}:${executionID}`).digest("hex").slice(0, 20).toUpperCase()

const powershell = (args: string[]) =>
  spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", helperPath, ...args], {
    encoding: "utf8",
    windowsHide: true,
  })

const call = (args: string[]) => {
  const result = powershell(args)
  if (result.status !== 0) throw new Error(`acl helper failed: ${result.stderr || result.stdout}`)
  return result.stdout.trim()
}

const describeAcl = (action: "sddl" | "grant" | "revoke", paths: string[], sid: string, rights?: string) => {
  const args = ["-Action", action, "-Sid", sid, "-Paths", paths.join("|")]
  if (rights) args.push("-Rights", rights)
  return JSON.parse(call(args)) as Record<string, string>
}

const runSandbox = (input: {
  executable: string
  arguments: string[]
  workingDirectory: string
  roots: string[]
  temp: string
  outputRoot: string
}) =>
  new Promise<{ status: string; exit?: number; output: string }>((resolve) => {
    const outputFile = path.join(input.outputRoot, `${Date.now()}-${Math.random().toString(16).slice(2, 8)}.out`)
    const child = spawn(launcherPath, [], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true })
    let stdout = ""
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()))
    const timer = setTimeout(() => child.kill(), 30_000)
    child.on("close", async () => {
      clearTimeout(timer)
      const output = await fs.readFile(outputFile, "utf8").catch(() => "")
      const code = /"exitCode":(-?\d+)/.exec(stdout)?.[1]
      resolve({
        status: /"status":"(\w+)"/.exec(stdout)?.[1] ?? "failed",
        exit: code === undefined ? undefined : Number(code),
        output,
      })
    })
    child.stdin.end(
      JSON.stringify({
        protocolVersion: 2,
        executionId: executionID,
        projectId: projectID,
        executable: input.executable,
        arguments: input.arguments,
        workingDirectory: input.workingDirectory,
        tempDirectory: input.temp,
        filesystemRoots: input.roots.map((root) => ({ path: root, mode: "read-write" as const })),
        timeoutMs: 20_000,
        outputRoot: input.outputRoot,
        outputFile,
        environment: {},
        pathDirectories: [],
        cancelFile: path.join(input.temp, "cancel.flag"),
      }),
    )
  })

const section = (output: string, index: number) => output.split("SEP")[index] ?? ""

describe("Windows AppContainer ancestor access", () => {
  live(
    "measures ancestor rights without exposing unauthorised content",
    async () => {
      const nodeExecutable = WindowsRuntime.locate().get("node")
      expect(nodeExecutable).toBeDefined()
      const nodeDirectory = path.dirname(nodeExecutable!)
      const npmCli = path.join(nodeDirectory, "node_modules", "npm", "bin", "npm-cli.js")

      const root = await fs.mkdtemp(path.join(os.tmpdir(), "ob40-ancestor-"))
      const volume = path.join(root, "volume")
      const home = path.join(volume, "home")
      const project = path.join(home, "project")
      const sibling = path.join(home, "sibling")
      const other = path.join(root, "other")
      const temp = path.join(root, "temp")
      const outputRoot = path.join(root, "output")
      for (const directory of [project, sibling, other, temp, outputRoot]) await fs.mkdir(directory, { recursive: true })
      await Bun.write(path.join(project, "marker.txt"), "PROJECT_MARKER")
      await Bun.write(path.join(home, "parent-secret.txt"), "PARENT_SECRET")
      await Bun.write(path.join(sibling, "secret.txt"), "SIBLING_SECRET")
      await Bun.write(path.join(sibling, "visible.txt"), "SIBLING_LISTING")
      await Bun.write(path.join(other, "secret.txt"), "OTHER_PROJECT_SECRET")
      spawnSync("cmd", ["/c", "mklink", "/J", path.join(project, "escape"), sibling], { windowsHide: true })

      const drive = ["X:", "Y:", "W:", "V:"].find(
        (letter) => spawnSync("subst", [letter, volume], { windowsHide: true }).status === 0,
      )
      expect(drive).toBeDefined()
      const mapped = drive + path.sep
      const mappedProject = path.join(mapped + "home", "project")

      const sid = call(["-Action", "sid", "-Profile", profileName])
      expect(sid.startsWith("S-1-15-2-")).toBe(true)

      const ancestors = [volume, home]
      const originalAcl = describeAcl("sddl", ancestors.concat(project), sid)

      const cmdProbe = (p: {
        siblingSecret: string
        parentSecret: string
        siblingWrite: string
        sibling: string
        junctionSecret: string
      }) =>
        [
          `type "${p.siblingSecret}"`,
          "& echo SEP",
          `& type "${p.parentSecret}"`,
          "& echo SEP",
          `& echo WRITE> "${p.siblingWrite}"`,
          "& echo SEP",
          `& dir /b "${p.sibling}"`,
          "& echo SEP",
          "& type marker.txt",
          "& echo SEP",
          `& type "${p.junctionSecret}"`,
        ].join(" ")

      const powershellProbe = (p: { volumeRoot: string; project: string }) =>
        [
          "$o=@()",
          "try { [void][System.IO.File]::GetAttributes('" +
            p.volumeRoot +
            "'); $o+=('rootAttributes=allowed') } catch { $o+=('rootAttributes=denied') }",
          "try { [void]@(Get-ChildItem -LiteralPath '" +
            p.volumeRoot +
            "' -ErrorAction Stop).Count; $o+=('rootList=allowed') } catch { $o+=('rootList=denied') }",
          "try { Set-Location -LiteralPath '" +
            p.project +
            "' -ErrorAction Stop; $o+=('location=ok') } catch { $o+=('location=denied:' + $_.Exception.GetType().Name) }",
          "$o+=('relative=' + (Test-Path -LiteralPath 'marker.txt'))",
          "$o+=('absolute=' + (Test-Path -LiteralPath '" +
            path.join(p.project, "marker.txt") +
            "'))",
          "$o -join ' | '",
        ].join("; ")

      const rights = ["none", "Traverse", "Traverse, ReadAttributes", "ReadAndExecute"]
      const measured: Record<string, Record<string, string>> = {}

      try {
        for (const right of rights) {
          if (right !== "none") describeAcl("grant", ancestors, sid, right)

          const terminalProbe = await runSandbox({
            executable: path.join(systemRoot, "System32", "cmd.exe"),
            arguments: [
              "/c",
              cmdProbe({
                siblingSecret: path.join(sibling, "secret.txt"),
                parentSecret: path.join(home, "parent-secret.txt"),
                siblingWrite: path.join(sibling, "written.txt"),
                sibling,
                junctionSecret: path.join(project, "escape", "secret.txt"),
              }),
            ],
            workingDirectory: project,
            roots: [project],
            temp,
            outputRoot,
          })

          const locationProbe = await runSandbox({
            executable: path.join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
            arguments: [
              "-NoLogo",
              "-NoProfile",
              "-NonInteractive",
              "-Command",
              powershellProbe({ volumeRoot: mapped, project: mappedProject }),
            ],
            workingDirectory: project,
            roots: [project],
            temp,
            outputRoot,
          })

          const written = await fs
            .access(path.join(sibling, "written.txt"))
            .then(() => true)
            .catch(() => false)

          measured[right] = {
            siblingRead: section(terminalProbe.output, 0).includes("SIBLING_SECRET") ? "allowed" : "denied",
            parentRead: section(terminalProbe.output, 1).includes("PARENT_SECRET") ? "allowed" : "denied",
            siblingWrite: written ? "allowed" : "denied",
            siblingList: section(terminalProbe.output, 3).includes("visible.txt") ? "allowed" : "denied",
            projectRelative: section(terminalProbe.output, 4).includes("PROJECT_MARKER") ? "allowed" : "denied",
            junctionRead: section(terminalProbe.output, 5).includes("SIBLING_SECRET") ? "allowed" : "denied",
            rootAttributes: /rootAttributes=(\w+)/.exec(locationProbe.output)?.[1] ?? "missing",
            rootList: /rootList=(\w+)/.exec(locationProbe.output)?.[1] ?? "missing",
            location: /location=(\S+)/.exec(locationProbe.output)?.[1] ?? "missing",
            relative: /relative=(\w+)/.exec(locationProbe.output)?.[1] ?? "missing",
            absolute: /absolute=(\w+)/.exec(locationProbe.output)?.[1] ?? "missing",
          }

          await fs.rm(path.join(sibling, "written.txt"), { force: true })
          if (right !== "none") describeAcl("revoke", ancestors, sid)
        }

        // Does staging the runtime on a volume whose root the sandbox owns remove npm's dependency on
        // the host volume root? The launcher already grants the executable's own directory.
        const runtimeDrive = ["U:", "T:", "S:", "R:"].find(
          (letter) => spawnSync("subst", [letter, nodeDirectory], { windowsHide: true }).status === 0,
        )
        const staged = runtimeDrive
          ? await runSandbox({
              executable: path.join(runtimeDrive + path.sep, "node.exe"),
              arguments: [path.join(runtimeDrive + path.sep, "node_modules", "npm", "bin", "npm-cli.js"), "--version"],
              workingDirectory: project,
              roots: [project],
              temp,
              outputRoot,
            })
          : undefined
        if (runtimeDrive) spawnSync("subst", [runtimeDrive, "/d"], { windowsHide: true })

        const npmUnstaged = await runSandbox({
          executable: nodeExecutable!,
          arguments: [npmCli, "--version"],
          workingDirectory: project,
          roots: [project, nodeDirectory],
          temp,
          outputRoot,
        })

        console.log(
          "ancestor access matrix:",
          JSON.stringify(
            {
              rights: measured,
              npm: {
                unstaged: { status: npmUnstaged.status, exit: npmUnstaged.exit, output: npmUnstaged.output.trim().slice(0, 90) },
                stagedVolumeRoot: staged
                  ? { status: staged.status, exit: staged.exit, output: staged.output.trim().slice(0, 90) }
                  : "no drive available",
              },
            },
            null,
            2,
          ),
        )

        for (const right of ["none", "Traverse", "Traverse, ReadAttributes"]) {
          const row = measured[right]!
          expect(row.siblingRead).toBe("denied")
          expect(row.parentRead).toBe("denied")
          expect(row.siblingWrite).toBe("denied")
          expect(row.siblingList).toBe("denied")
          expect(row.junctionRead).toBe("denied")
          expect(row.projectRelative).toBe("allowed")
        }
        // Traverse without read-attributes is not enough: it breaks even absolute resolution.
        expect(measured["Traverse"]?.absolute).toBe("False")
        // Traverse + ReadAttributes is the narrowest set that supports the shell working directory.
        const minimal = measured["Traverse, ReadAttributes"]!
        expect(minimal.location).toBe("ok")
        expect(minimal.relative).toBe("True")
        expect(minimal.absolute).toBe("True")
        expect(minimal.rootAttributes).toBe("allowed")
        expect(minimal.rootList).toBe("denied")
        // A read/execute grant is the over-broad option: it lets the container list the granted
        // ancestor itself, which discloses the names of siblings whose content stays unreadable.
        expect(measured["ReadAndExecute"]?.rootList).toBe("allowed")
        expect(measured["ReadAndExecute"]?.junctionRead).toBe("denied")

        // Rollback: removing the ACE restores the exact security descriptor it started with.
        const restored = describeAcl("sddl", ancestors.concat(project), sid)
        expect(restored).toEqual(originalAcl)
      } finally {
        describeAcl("revoke", ancestors, sid)
        spawnSync("subst", [drive!, "/d"], { windowsHide: true })
        powershell(["-Action", "delete", "-Profile", profileName])
        await fs.rm(root, { recursive: true, force: true })
      }
    },
    240_000,
  )
})
