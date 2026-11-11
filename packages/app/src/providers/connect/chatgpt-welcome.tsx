import { GlobalDialog } from "@openbots/ui/global-dialog"
import { ProviderIcon } from "@openbots/ui/provider-icon"
import { createSignal } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { ExternalLink } from "@/runtime/platform/external-link"
import { SettingsButton } from "@/settings/components/SettingsButton"
import "./chatgpt-welcome.css"

const [open, setOpen] = createSignal(false)

/**
 * Opens the confirmation once the connection controller reports the server accepted the ChatGPT
 * sign-in. It is a top-level dialog rather than a managed one, so the connect flow's own surface is
 * gone before this appears.
 */
export function showChatGptConnected() {
  setOpen(true)
}

export function DialogChatGPTConnected(props: { open: boolean; onClose: () => void }) {
  const language = useLanguage()

  return (
    <GlobalDialog
      open={props.open}
      onOpenChange={(next) => {
        if (!next) props.onClose()
      }}
      variant="connection"
      size="small"
      tone="neutral"
      class="chatgpt-connected"
      icon={<ProviderIcon id="openai" class="size-6" aria-hidden="true" />}
      title={
        <>
          <span class="chatgpt-connected-label">
            {language.t("provider.connect.chatgptWelcome.title")}
            <span class="chatgpt-connected-badge" aria-hidden="true">
              <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
                <path
                  d="M2.5 6.4L4.8 8.6L9.5 3.7"
                  stroke="currentColor"
                  stroke-width="1.7"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </span>
          </span>
        </>
      }
      description={language.t("provider.connect.chatgptWelcome.description")}
      footer={
        <SettingsButton variant="primary" size="lg" autofocus onClick={props.onClose}>
          {language.t("provider.connect.chatgptWelcome.confirm")}
        </SettingsButton>
      }
    >
      <ExternalLink href="https://chatgpt.com/settings/usage" class="chatgpt-connected-usage" dir="auto">
        {language.t("provider.connect.chatgptWelcome.usage")}
      </ExternalLink>
    </GlobalDialog>
  )
}

/** Mounted with the application so the confirmation outlives the connect dialog that opens it. */
export function ChatGptConnectedHost() {
  return <DialogChatGPTConnected open={open()} onClose={() => setOpen(false)} />
}
