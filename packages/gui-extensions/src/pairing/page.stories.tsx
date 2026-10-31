import { PairingHost } from "../../../storybook/.storybook/mocks/gui-extensions/pairing"
import PairingPage from "./page"

export default {
  title: "Extensions/Pairing",
  id: "extensions-pairing",
  parameters: {
    docs: {
      description: {
        component: "Settings → Pairing on desktop: a placeholder while pairing is developed.",
      },
    },
  },
}

/** The pairing placeholder, which starts no tunnel, code request, poll or transport. */
export const Placeholder = {
  render: () => (
    <PairingHost>
      <PairingPage />
    </PairingHost>
  ),
}
