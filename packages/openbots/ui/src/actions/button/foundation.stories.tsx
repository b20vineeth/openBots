import { Icon } from "@openbots/ui/icon"
import { Button } from "./button"
import { IconButton } from "../icon-button/icon-button"
import { SplitButton, SplitButtonAction, SplitButtonMenuTrigger } from "../split-button/split-button"

export default {
  title: "UI/Button Foundation",
  id: "ui-button-foundation",
  component: Button,
  parameters: {
    frameHeight: "320px",
    frameBackground: "#fff",
  },
}

export const Foundation = {
  render: () => (
    <div style={{ display: "flex", gap: "12px", "align-items": "center", "flex-wrap": "wrap", padding: "16px" }}>
      <Button size="small" variant="primary">
        Small button
      </Button>
      <Button size="normal" variant="primary">
        Medium button
      </Button>
      <Button size="large" variant="primary">
        Large button
      </Button>
      <Button variant="secondary">Secondary button</Button>
      <Button variant="secondary" data-state="hover">
        Hover button
      </Button>
      <Button variant="secondary" aria-pressed="true">
        Selected button
      </Button>
      <Button variant="primary" disabled>
        Disabled button
      </Button>
      <Button variant="primary" loading>
        Loading button
      </Button>
      <IconButton icon={<Icon name="plus" />} size="small" variant="secondary" aria-label="Small icon" />
      <IconButton icon={<Icon name="plus" />} size="normal" variant="secondary" aria-label="Medium icon" />
      <IconButton icon={<Icon name="plus" />} size="large" variant="primary" aria-label="Large icon" />
      <IconButton icon={<Icon name="plus" />} variant="neutral" loading aria-label="Loading icon" />
      <SplitButton>
        <SplitButtonAction aria-label="Split action">
          <Icon name="plus" />
        </SplitButtonAction>
        <SplitButtonMenuTrigger aria-label="Split options">
          <Icon name="chevron-down" size="small" />
        </SplitButtonMenuTrigger>
      </SplitButton>
    </div>
  ),
}
