import { Button } from "@openbots/ui/button"
import { GlobalDialog } from "./global-dialog"

export default {
  title: "UI/Global Dialog",
  id: "ui-global-dialog",
  component: GlobalDialog,
}

export const Foundation = {
  render: () => (
    <GlobalDialog
      open
      onOpenChange={() => {}}
      title="Dialog chrome"
      description="Shared header, body, close, and footer spacing."
      footer={
        <>
          <Button variant="secondary">Cancel</Button>
          <Button variant="primary">Save</Button>
        </>
      }
    >
      <p>Shared dialog body.</p>
    </GlobalDialog>
  ),
}