import { InlinePermissionCardView } from "./inline-permission-card"
import type { InlinePermissionStatus } from "./inline-permission-details"
import type { PermissionCardModel } from "./permission-card-model"

const copy: Record<string, string> = {
  "session.permission.card.title.terminal": "Terminal execution",
  "session.permission.card.title.file_delete": "Delete Folder",
  "session.permission.card.description.terminal": "OpenBots is requesting permission to run a terminal command.",
  "session.permission.card.description.file_delete":
    "OpenBots is requesting permission to delete a file or folder.",
  "session.permission.card.label.operation": "Operation",
  "session.permission.card.label.command": "Command",
  "session.permission.card.label.workingDirectory": "Working directory",
  "session.permission.card.label.delete": "Delete",
  "session.permission.card.label.target": "Target",
  "session.permission.card.label.project": "Project",
  "session.permission.card.operation.delete": "Delete",
  "session.permission.card.hint": "OpenBots will continue only after you decide. Your project permission rules still apply.",
  "session.permission.card.warning.file_delete":
    "This permanently deletes the file and its contents. This action cannot be undone.",
  "session.permission.card.status.pending": "Approval needed",
  "session.permission.card.status.approved": "Approved",
  "session.permission.card.status.rejected": "Rejected",
  "session.permission.card.status.cancelled": "Cancelled",
  "session.permission.card.status.expired": "Expired",
  "session.permission.card.status.processing": "Processing",
  "session.permission.card.status.failed": "Failed",
  "session.permission.card.reject": "Reject",
  "session.permission.card.allowAlways": "Always allow",
  "session.permission.card.allowOnce": "Allow once",
}

const t = (key: string) => copy[key] ?? key

const terminal: PermissionCardModel = {
  category: "terminal",
  icon: "terminal",
  tone: "danger",
  titleKey: "session.permission.card.title.terminal",
  descriptionKey: "session.permission.card.description.terminal",
  details: [
    { labelKey: "session.permission.card.label.command", value: "mvn clean test", code: true },
    { labelKey: "session.permission.card.label.workingDirectory", value: "D:/app/proj/openbots" },
    { labelKey: "session.permission.card.label.project", value: "OpenBots" },
  ],
  notes: [],
  hintKey: "session.permission.card.hint",
  destructive: false,
  allowAlways: false,
}

const deletion: PermissionCardModel = {
  category: "file_delete",
  icon: "trash",
  tone: "danger",
  titleKey: "session.permission.card.title.file_delete",
  descriptionKey: "session.permission.card.description.file_delete",
  details: [
    { labelKey: "session.permission.card.label.target", value: "./test-data" },
    { labelKey: "session.permission.card.label.operation", valueKey: "session.permission.card.operation.delete" },
    { labelKey: "session.permission.card.label.project", value: "Project A" },
  ],
  notes: [],
  hintKey: "session.permission.card.hint",
  warningKey: "session.permission.card.warning.file_delete",
  destructive: true,
  allowAlways: false,
}

const Card = (props: {
  status: InlinePermissionStatus
  width?: string
  model?: PermissionCardModel
}) => (
  <div class="bg-v2-background-bg-base p-4">
    <div style={{ width: props.width ?? "720px" }} class="max-w-full">
      <InlinePermissionCardView model={props.model ?? deletion} status={props.status} t={t} />
    </div>
  </div>
)

export default {
  title: "openbots/Session/Inline permission",
  id: "session-inline-permission",
  parameters: {
    docs: {
      description: {
        component:
          "The shared approval card for every permission request, rendered inline under its tool call or in the composer dock.",
      },
    },
  },
}

export const Pending = { render: () => <Card status="pending" model={terminal} /> }

export const Narrow = { render: () => <Card status="pending" width="360px" model={terminal} /> }

export const DeleteWarning = { render: () => <Card status="pending" /> }

export const Executing = { render: () => <Card status="executing" model={terminal} /> }

export const Denied = { render: () => <Card status="denied" model={terminal} /> }

export const LongCommand = {
  render: () => (
    <Card
      status="pending"
      model={{
        ...deletion,
        details: [
          {
            labelKey: "session.permission.card.label.target",
            value: `rm -rf ${Array.from({ length: 24 }, (_, index) => `./packages/example-${index}`).join(" ")}`,
            code: true,
          },
          ...deletion.details.slice(1),
        ],
      }}
    />
  ),
}
