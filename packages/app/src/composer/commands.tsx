import { useCommand, type CommandOption } from "@/shell/commands/command"
import { useLanguage } from "@/runtime/i18n/language"
import { knowledgeCommands, parseKnowledgeArguments } from "@/composer/knowledge-command"
import {
  draftForCreate,
  draftForUpdate,
  interpretScheduleRequest,
  matchSchedules,
  scheduleCommands,
  timeChangeNeedsCadence,
} from "@/composer/schedule-command"
import { useComposerState } from "@/composer/persistence"
import { DialogKnowledgePicker } from "@/knowledge/picker"
import { DialogSelectModel } from "@/providers/models/select-dialog"
import { useLocal, type ModelSelection } from "@/providers/models/selection"
import { useDialog } from "@openbots/ui/context/dialog"
import { useSessionLayout } from "@/session/session-layout"
import { createSessionOwnership } from "@/session/session-ownership"
import { useServerSDK } from "@/runtime/server/client"
import { showToast } from "@/shell/notifications/toast"
import type { AgentInfo, ProjectV2Info, ScheduleInfo } from "@openbots/client/promise"
import type { Draft } from "@/scheduler/model"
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
  const server = useServerSDK()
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

  const scheduling = async (input?: string) => {
    const sdk = server
    const text = (input ?? "").trim()
    const describe = (cause: unknown) => (cause instanceof Error ? cause.message : "The server refused the request")

    const projectFor = (projects: ReadonlyArray<ProjectV2Info>, name: string | undefined) => {
      if (name) {
        const query = name.trim().toLowerCase()
        return (
          projects.find((project) => project.name.toLowerCase() === query) ??
          projects.find((project) => project.name.toLowerCase().includes(query) || query.includes(project.name.toLowerCase()))
        )
      }
      return (
        projects.find((project) => project.defaultRoot === workspace().directory) ??
        projects.find((project) => project.roots.some((root) => root === workspace().directory)) ??
        projects[0]
      )
    }

    // Agent ids are directory-scoped. A named agent in the request is resolved after the project
    // has been chosen, so the prefilled select uses a real id and not a display name.
    const withAgent = async (
      draft: Draft,
      project: ProjectV2Info | undefined,
      name: string | undefined,
    ): Promise<Draft> => {
      if (!name) return draft
      const folder = project?.defaultRoot ?? project?.roots[0]
      if (!folder) return draft
      const agents = await sdk.api.agent
        .list({ location: { directory: folder } })
        .then((value) => value.data)
        .catch(() => [] as AgentInfo[])
      const query = name.trim().toLowerCase()
      const agent =
        agents.find((item) => item.id === name) ??
        agents.find((item) => item.name.toLowerCase() === query) ??
        agents.find((item) => item.name.toLowerCase().includes(query))
      return agent ? { ...draft, agent: agent.id } : draft
    }

    try {
      const [schedules, projects] = await Promise.all([
        sdk.api.schedule.list(),
        sdk.api.project.projectV2.list(),
      ])
      const [{ DialogSchedule }, { DialogScheduleCommand }] = await Promise.all([
        import("@/scheduler/schedule-dialog"),
        import("@/scheduler/command-dialog"),
      ])

      const openEditor = (info?: ScheduleInfo, draft?: Draft) => {
        dialog.show(() => (
          <DialogSchedule
            sdk={sdk}
            schedule={info}
            draft={draft}
            projects={projects}
            onSaved={() => {
              showToast({
                variant: "success",
                icon: "circle-check",
                title: info ? "Schedule updated" : "Schedule created",
              })
            }}
          />
        ))
      }

      if (!text) {
        openEditor()
        return
      }

      const request = await interpretScheduleRequest(sdk, text)

      if (request.intent === "create") {
        const project = projectFor(projects, request.project)
        const draft = await withAgent(draftForCreate(request, project?.id ?? ""), project, request.agent)
        if (request.clarify) {
          dialog.show(() => (
            <DialogScheduleCommand
              sdk={sdk}
              projects={projects}
              schedules={schedules}
              request={request}
              draft={draft}
              onOpenEditor={(info, prefill) => openEditor(info, prefill ?? draft)}
            />
          ))
          return
        }
        openEditor(undefined, draft)
        return
      }

      if (request.intent === "update") {
        const matches = matchSchedules(schedules, request.target)
        if (matches.length !== 1) {
          dialog.show(() => (
            <DialogScheduleCommand
              sdk={sdk}
              projects={projects}
              schedules={schedules}
              request={request}
              onOpenEditor={openEditor}
            />
          ))
          return
        }

        const target = matches[0]!
        const project = request.project
          ? projectFor(projects, request.project)
          : projects.find((item) => item.id === target.projectID)
        const draft = await withAgent(
          {
            ...draftForUpdate(target, request),
            ...(request.project ? { projectID: project?.id ?? "" } : {}),
          },
          project,
          request.agent,
        )
        const needsCadence = timeChangeNeedsCadence(target, request)
        if (request.clarify || needsCadence) {
          const clarified = needsCadence
            ? {
                ...request,
                clarify:
                  "This schedule runs on a fixed interval, so it has no time of day to change. Choose a cadence or edit the interval in the editor.",
              }
            : request
          dialog.show(() => (
            <DialogScheduleCommand
              sdk={sdk}
              projects={projects}
              schedules={schedules}
              request={clarified}
              draft={draft}
              onOpenEditor={(_, prefill) => openEditor(target, prefill ?? draft)}
            />
          ))
          return
        }
        openEditor(target, draft)
        return
      }

      dialog.show(() => (
        <DialogScheduleCommand
          sdk={sdk}
          projects={projects}
          schedules={schedules}
          request={request}
          onOpenEditor={openEditor}
        />
      ))
    } catch (cause) {
      showToast({
        title: language.t("common.requestFailed"),
        description: describe(cause),
      })
    }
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
    ...scheduleCommands({
      title: language.t("command.schedule.open"),
      description: language.t("command.schedule.open.description"),
      category: language.t("command.category.scheduler"),
      open: scheduling,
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
