import { createSignal, type JSX } from "solid-js"

interface DialogState {
  open: boolean
  content: (() => JSX.Element) | null
}

const [dialogState, setDialogState] = createSignal<DialogState>({
  open: false,
  content: null,
})

export function useSettingsDialog() {
  return {
    show: (render: () => JSX.Element) => {
      setDialogState({
        open: true,
        content: () => render(),
      })
    },
    close: () => {
      setDialogState({
        open: false,
        content: null,
      })
    },
    isOpen: () => dialogState().open,
    content: () => dialogState().content?.(),
  }
}
