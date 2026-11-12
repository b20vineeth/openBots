import { useCommand, type CommandOption } from "@/shell/commands/command"
import { useLanguage } from "@/runtime/i18n/language"
import { knowledgeCommands, parseKnowledgeArguments } from "@/composer/knowledge-command"
import { useComposerState } from "@/composer/persistence"
import { DialogKnowledgePicker } from "@/knowledge/picker"
import { DialogSelectModel } from "@/providers/models/select-dialog"
import { useLocal, type ModelSelection } from "@/providers/models/selection"
import { useDialog } from "@openbots/ui/context/dialog"
import { useSessionLayout } from "@/session/session-layout"
import { createSessionOwnership } from "@/session/session-ownership"
import { useWorkspaceLocation } from "@/workspaces/location"

const withCategory = (category: string) => {
  return (option: Omit<CommandOption, "category">): CommandOption => ({
    ...option,
    category,
  })
}

export const useComposerCommands = (input: { model?: ModelSelection } = {}) => {
  const command = useCommand()
  const dialog = useDialog()
  const language = useLanguage()
  const local = useLocal()
  const prompt = useComposerState()
  const workspace = useWorkspaceLocation()
  const { sessionKey } = useSessionLayout()
  const sessionOwnership = createSessionOwnership(sessionKey)
  const model = input.model ?? local.model
  const modelCommand = withCategory(language.t("command.category.model"))
  const agentCommand = withCategory(language.t("command.category.agent"))
  const providerCommand = withCategory(language.t("command.category.provider"))

  // AI Provider Connectivity owns the entry point; the credential and CLI dialogs it links to own
  // the sign-in flows themselves.
  const connectProvider = async () => {
    const { DialogProviderConnectivity } = await import("@/providers/connectivity/dialog")
    void dialog.show(() => <DialogProviderConnectivity directory={workspace().directory} />)
  }

  // Attaching knowledge stays in the chat: the picker adds the passage to the composer as a chip.
  const openKnowledge = (input?: string) => {
    const parsed = parseKnowledgeArguments(input)
    void dialog.show(() => (
      <DialogKnowledgePicker mode={parsed.mode} query={parsed.query} onAttach={(item) => prompt.context.add(item)} />
    ))
  }

  const chooseModel = () => {
    sessionOwnership.capture().run(() => {
      void dialog.show(() => <DialogSelectModel model={model} />)
    })
  }

  command.register("composer", () => [
    modelCommand({
      id: "model.choose",
      title: language.t("command.model.choose"),
      description: language.t("command.model.choose.description"),
      keybind: "mod+'",
      slash: "model",
      onSelect: chooseModel,
    }),
    modelCommand({
      id: "model.variant.cycle",
      title: language.t("command.model.variant.cycle"),
      description: language.t("command.model.variant.cycle.description"),
      keybind: "shift+mod+d",
      onSelect: () => model.variant.cycle(),
    }),
    providerCommand({
      id: "provider.connect",
      title: language.t("command.provider.connect"),
      description: language.t("command.provider.connect.description"),
      slash: "connect",
      onSelect: connectProvider,
    }),
    agentCommand({
      id: "agent.cycle",
      title: language.t("command.agent.cycle"),
      description: language.t("command.agent.cycle.description"),
      keybind: "mod+.",
      slash: "agent",
      disabled: !local.agent.visible(),
      onSelect: () => local.agent.move(1),
    }),
    ...knowledgeCommands({
      title: language.t("command.knowledge.open"),
      description: language.t("command.knowledge.open.description"),
      category: language.t("command.category.knowledge"),
      open: openKnowledge,
    }),
    agentCommand({
      id: "agent.cycle.reverse",
      title: language.t("command.agent.cycle.reverse"),
      description: language.t("command.agent.cycle.reverse.description"),
      keybind: "shift+mod+.",
      disabled: !local.agent.visible(),
      onSelect: () => local.agent.move(-1),
    }),
  ])
}
