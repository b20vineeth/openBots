import { ExtensionApproval } from "@openbots/core/extension-repository/approval"
import { Effect, Layer } from "effect"

/**
 * Approves every plugin source.
 *
 * Used by tests that are about *how* plugins activate (reload, duplicate IDs, failures) rather than
 * about whether they are allowed to. Activation authorization itself is covered by
 * `test/plugin/activation-authorization.test.ts`, which supplies its own record set.
 */
const everything = new Set<string>()
// A real Set, so every method the interface requires exists; only membership is unconditional.
everything.has = () => true

export const approveAll = Layer.mock(ExtensionApproval.Service, {
  approved: () => Effect.succeed(everything),
})
