import { Button } from "@openbots/ui/button"
import { ChatGptConnectedHost, showChatGptConnected } from "./chatgpt-welcome"

export default {
  title: "App/Dialogs/Connect Provider",
  id: "app-dialog-chatgpt-welcome",
}

export const Connected = {
  render: () => (
    <>
      <Button variant="neutral" onClick={() => showChatGptConnected()}>
        Open ChatGPT connected
      </Button>
      <ChatGptConnectedHost />
    </>
  ),
}
