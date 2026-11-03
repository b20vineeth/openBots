import { InlinePermissionCardView } from "./inline-permission-card"
import type { InlinePermissionStatus } from "./inline-permission-details"

const labels = {
  heading: "Permission Required",
  awaiting: "Awaiting Your Response",
  request: ({ provider, project }: { provider: string; project: string }) =>
    `${provider} is requesting to run a critical action in ${project}.`,
  target: "Target",
  command: "Command",
  allowOnce: "Allow Once",
  deny: "Deny",
  cancel: "Cancel",
  status: (status: Exclude<InlinePermissionStatus, "pending">) =>
    ({
      approved: "Approved",
      denied: "Denied",
      cancelled: "Cancelled",
      expired: "Approval Expired",
      executing: "Executing",
      completed: "Completed",
      failed: "Execution Failed",
    })[status],
}

const details = {
  title: "Delete Folder",
  target: "./test-data",
  command: "rm -rf ./test-data",
  warning: "This will permanently delete the folder and all of its contents. This action cannot be undone.",
  permanent: true,
}

const Card = (props: { status: InlinePermissionStatus; width?: string; details?: typeof details }) => (
  <div class="bg-v2-background-bg-base p-4">
    <div style={{ width: props.width ?? "720px" }} class="max-w-full">
      <InlinePermissionCardView
        details={props.details ?? details}
        status={props.status}
        labels={labels}
        provider="DeepSeek"
        project="Project A"
      />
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
          "The approval a critical action waits on, rendered in the conversation under the tool call that asked for it.",
      },
    },
  },
}

export const Pending = { render: () => <Card status="pending" /> }

export const Narrow = { render: () => <Card status="pending" width="360px" /> }

export const Executing = { render: () => <Card status="executing" /> }

export const Denied = { render: () => <Card status="denied" /> }

export const LongCommand = {
  render: () => (
    <Card
      status="pending"
      details={{
        ...details,
        command: `rm -rf ${Array.from({ length: 24 }, (_, index) => `./packages/example-${index}`).join(" ")}`,
      }}
    />
  ),
}
