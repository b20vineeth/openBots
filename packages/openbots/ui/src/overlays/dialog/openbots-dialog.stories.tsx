import { OpenBotsDialog } from "./openbots-dialog"

export default {
  title: "UI/OpenBotsDialog",
  id: "ui-openbots-dialog",
  component: OpenBotsDialog,
  tags: ["autodocs"],
}

export const DeleteConversation = {
  render: () => (
    <div style={{ display: "flex", "align-items": "center", "justify-content": "center", padding: "40px", background: "rgba(15, 23, 42, 0.45)", "min-height": "400px" }}>
      <OpenBotsDialog
        type="delete"
        title="Delete conversation?"
        description="This will permanently delete this conversation and its entire history. This action cannot be undone."
        details="All messages, attachments, and related data will be permanently removed."
        confirmLabel="Delete conversation"
        cancelLabel="Cancel"
      />
    </div>
  ),
}

export const CloseWithoutSaving = {
  render: () => (
    <div style={{ display: "flex", "align-items": "center", "justify-content": "center", padding: "40px", background: "rgba(15, 23, 42, 0.45)", "min-height": "400px" }}>
      <OpenBotsDialog
        type="warning"
        title="Close without saving?"
        description="You have unsaved changes in this conversation. If you continue, your changes will be lost."
        details="Make sure to save your work before closing."
        confirmLabel="Close anyway"
        cancelLabel="Cancel"
      />
    </div>
  ),
}

export const InformationModal = {
  render: () => (
    <div style={{ display: "flex", "align-items": "center", "justify-content": "center", padding: "40px", background: "rgba(15, 23, 42, 0.45)", "min-height": "400px" }}>
      <OpenBotsDialog
        type="info"
        title="Information"
        description="Your session has been logged out on this device. You can log in again to continue."
        confirmLabel="Got it"
      />
    </div>
  ),
}

export const DeletedSuccessfully = {
  render: () => (
    <div style={{ display: "flex", "align-items": "center", "justify-content": "center", padding: "40px", background: "rgba(15, 23, 42, 0.45)", "min-height": "400px" }}>
      <OpenBotsDialog
        type="success"
        title="Deleted successfully"
        description="The conversation and its history have been permanently deleted."
        confirmLabel="OK"
      />
    </div>
  ),
}

export const ErrorModal = {
  render: () => (
    <div style={{ display: "flex", "align-items": "center", "justify-content": "center", padding: "40px", background: "rgba(15, 23, 42, 0.45)", "min-height": "400px" }}>
      <OpenBotsDialog
        type="error"
        title="Unable to complete operation"
        description="Something went wrong while processing your request. Please try again."
        details="Error: Network timeout while reaching the server (code: ETIMEDOUT)."
        confirmLabel="Retry"
        cancelLabel="Cancel"
      />
    </div>
  ),
}

export const ConfirmationModal = {
  render: () => (
    <div style={{ display: "flex", "align-items": "center", "justify-content": "center", padding: "40px", background: "rgba(15, 23, 42, 0.45)", "min-height": "400px" }}>
      <OpenBotsDialog
        type="confirm"
        title="Reset settings?"
        description="This will restore all default preferences for this workspace."
        confirmLabel="Reset settings"
        cancelLabel="Cancel"
      />
    </div>
  ),
}
