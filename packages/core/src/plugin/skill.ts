/// <reference path="../markdown.d.ts" />

export * as SkillPlugin from "./skill.js"

import { define, type Context } from "@openbots/plugin/effect/plugin"
import { Document } from "@openbots/schema/config"
import { Effect } from "effect"
import { AbsolutePath } from "../schema.js"
import { Skill } from "../skill.js"
import { Config } from "../config.js"
import os from "os"
import opencodeContent from "./skill/opencode.md" with { type: "text" }
import releaseNotesContent from "./skill/release-notes.md" with { type: "text" }
import reportContent from "./skill/report.md" with { type: "text" }

export const OpencodeContent = opencodeContent
export const ReleaseNotesContent = releaseNotesContent
export const ReportContent = reportContent

export const OpencodeDescription =
  "Use this skill for any question about openbots itself, including how openbots works, using or configuring it, migrating from V1 to V2, troubleshooting it, developing plugins or integrations, using the openbots SDK, clients, server, or API, and contributing to the openbots codebase. Also use it for openbots agents, commands, skills, tools, permissions, MCP servers, providers, models, themes, keybinds, formatters, the CLI, TUI, desktop app, and web app."
const REPORT_DESCRIPTION =
  "Use when the user wants to report an openbots issue or bug. Collect standard diagnostics, add user-specific reproduction context, and publish the issue with GitHub CLI."
const RELEASE_NOTES_DESCRIPTION =
  "Use when generating or reviewing release notes, changelogs, release comparisons, or release-readiness reports. Collects Git, JIRA, Bitbucket, CI, and test evidence, explains code changes and root causes, recommends regression coverage, and reports whether the release is ready."

export const Plugin = define({
  id: "tool.skill",
  effect: Effect.fn(function* (ctx) {
    const reportContent = yield* reportContentWithDiagnostics(ctx.app)
    yield* ctx.skill.transform((editor) => {
      editor.add(
        Skill.Info.make({
          id: Skill.ID.make("openbots"),
          name: Skill.Name.make("openbots"),
          description: OpencodeDescription,
          path: AbsolutePath.make("/builtin/openbots.md"),
          content: OpencodeContent,
          origin: "builtin",
          editable: false,
        }),
      )
      editor.add(
        Skill.Info.make({
          id: Skill.ID.make("report"),
          name: Skill.Name.make("Report"),
          description: REPORT_DESCRIPTION,
          path: AbsolutePath.make("/builtin/report.md"),
          content: reportContent,
          origin: "builtin",
          editable: false,
        }),
      )
      editor.add(
        Skill.Info.make({
          id: Skill.ID.make("release-notes-generator"),
          name: Skill.Name.make("Release Notes Generator"),
          description: RELEASE_NOTES_DESCRIPTION,
          path: AbsolutePath.make("/builtin/release-notes-generator.md"),
          content: ReleaseNotesContent,
          origin: "builtin",
          editable: false,
        }),
      )
    })
  }),
})

const reportContentWithDiagnostics = Effect.fn("SkillPlugin.reportContentWithDiagnostics")(function* (
  app: Context["app"],
) {
  const plugins = yield* configuredPlugins()
  // Under emulation on Windows ARM64, os.arch() reads x64 but PROCESSOR_IDENTIFIER still names the ARM host.
  const emulated =
    process.platform === "win32" && os.arch() === "x64" && process.env.PROCESSOR_IDENTIFIER?.startsWith("ARM")
  return [
    ReportContent,
    "",
    "## Runtime Diagnostics Snapshot",
    "",
    "These values were captured when the built-in report skill was registered. Verify them before publishing.",
    "",
    `- openbots version: ${app.version}`,
    `- install/channel: ${app.channel}`,
    `- OS: ${os.type()} ${os.release()} (${os.platform()} ${os.arch()}${emulated ? ", emulated on ARM64" : ""})`,
    `- Terminal: ${terminal()}`,
    `- Shell: ${shell()}`,
    `- Active plugins: ${plugins.length === 0 ? "None found in config" : plugins.join(", ")}`,
  ].join("\n")
})

const configuredPlugins = Effect.fn("SkillPlugin.configuredPlugins")(function* () {
  const config = yield* Config.Service
  return (yield* config.entries())
    .filter((entry): entry is Document => entry.type === "document")
    .flatMap((entry) => entry.info.plugins ?? [])
    .map((entry) => (typeof entry === "string" ? entry : entry.package))
    .toSorted()
})

function terminal() {
  return (
    [
      process.env.TERM_PROGRAM ? `TERM_PROGRAM=${process.env.TERM_PROGRAM}` : undefined,
      process.env.TERM ? `TERM=${process.env.TERM}` : undefined,
      process.env.COLORTERM ? `COLORTERM=${process.env.COLORTERM}` : undefined,
    ]
      .filter((item): item is string => item !== undefined)
      .join(", ") || "Unavailable: terminal environment variables are not set"
  )
}

function shell() {
  return (
    process.env.SHELL ??
    process.env.ComSpec ??
    process.env.COMSPEC ??
    "Unavailable: shell environment variable is not set"
  )
}
