// @ts-nocheck
import { Button } from "@openbots/ui/button"
import { useDialog } from "@openbots/ui/context/dialog"
import { onMount } from "solid-js"
import { MigrationDialog } from "./dialog"

const offered = {
  phase: "available",
  required: true,
  legacy: { config: true, data: true },
  counts: { config: 2, skills: 4, plans: 1, databases: 1, projects: 3 },
  copies: [
    { kind: "config", from: "~/.config/opencode/opencode.json", to: "~/.config/openbots/openbots.json" },
    { kind: "skill", from: "~/.config/opencode/skill/review", to: "~/.config/openbots/skill/review" },
    { kind: "database", from: "~/.local/share/opencode/opencode-next.db", to: "~/.local/share/openbots/opencode-next.db" },
  ],
  conflicts: [],
  backup: { config: "~/.config/opencode", data: "~/.local/share/opencode" },
}

function Open(props: { status: typeof offered; panel: "offer" | "progress" | "conflict" | "decline" | "error" | "complete" }) {
  const dialog = useDialog()

  const open = () =>
    dialog.show(() => (
      <MigrationDialog
        status={props.status}
        panel={props.panel}
        stage="restoring"
        restartRequired={props.panel === "complete"}
        onPanel={() => undefined}
        onRestore={() => undefined}
        onDecline={() => undefined}
        onClose={() => dialog.close()}
      />
    ))

  onMount(open)

  return (
    <Button variant="neutral" onClick={open}>
      Open restore dialog
    </Button>
  )
}

export default {
  title: "App/Dialogs/Restore Workspace",
  id: "app-dialog-restore-workspace",
}

export const Offer = {
  render: () => <Open status={offered} panel="offer" />,
}

export const ManyCategories = {
  render: () => (
    <Open status={{ ...offered, counts: { config: 1, skills: 4, plans: 3, databases: 2, projects: 6 } }} panel="offer" />
  ),
}

export const Restoring = {
  render: () => <Open status={offered} panel="progress" />,
}

export const Conflicts = {
  render: () => (
    <Open
      status={{
        ...offered,
        phase: "conflict",
        copies: [],
        conflicts: [
          {
            kind: "config",
            from: "~/.config/opencode/opencode.json",
            to: "~/.config/openbots/openbots.json",
            reason: "a canonical document already exists",
          },
        ],
      }}
      panel="conflict"
    />
  ),
}

export const Failed = {
  render: () => (
    <Open
      status={{ ...offered, phase: "failed" }}
      panel="error"
    />
  ),
}

export const Restored = {
  render: () => <Open status={{ ...offered, phase: "completed", copies: [] }} panel="complete" />,
}
