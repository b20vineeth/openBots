import { Button } from "@openbots/ui/button"
import { GlobalDialog } from "@openbots/ui/global-dialog"
import { Icon } from "@openbots/ui/icon"
import {
  displayName,
  getProjectAvatarVariant,
  ProjectAvatar,
  PROJECT_AVATAR_VARIANTS,
} from "@openbots/ui/project-avatar"
import { Select } from "@openbots/ui/select"
import { Textarea } from "@openbots/ui/textarea"
import { TextInput } from "@openbots/ui/text-input"
import { useLocation, useNavigate } from "@solidjs/router"
import { For, Show, createMemo, createSignal, type Component } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import type { LocalProject } from "@/shell/state/layout"
import { ServerConnection, serverName } from "@/runtime/server/registry"
import { useSettingsServers } from "@/settings/servers/inventory"
import { useServerCtx } from "@/runtime/server/runtime"
import { useServerSDK } from "@/runtime/server/client"
import { projectSettingsKey, useSettings } from "@/settings/model"
import { ProjectIcon } from "@/shell/layout/project-icon"
import { fileManagerApp } from "@/home/projects/file-manager"
import { usePlatform } from "@/runtime/platform/platform"
import { ProjectFolderMissing } from "./project-folder-missing"
import { ProjectOptions } from "./project-options"
import { SettingsList } from "@/settings/list"
import { SettingsRow } from "@/settings/row"
import { useDirectoryPicker } from "@/workspaces/selection/picker"
import { useTabs } from "@/shell/tabs/tabs"
import { createEditProjectModel } from "./project-model"
import { revealable } from "./project-folders"
import { ProjectFoldersView } from "./project-folders-view"
import "./project.css"

export const SettingsProjectGeneral: Component<{
  project: LocalProject
  server: ServerConnection.Any
  onOpenServer: () => void
  onClose: () => void
}> = (props) => {
  const language = useLanguage()
  const platform = usePlatform()
  const model = createEditProjectModel(props)
  const servers = useSettingsServers()
  const pickDirectory = useDirectoryPicker()
  const navigate = useNavigate()
  const location = useLocation()
  const sdk = useServerSDK()
  const tabs = useTabs()
  const [removing, setRemoving] = createSignal(false)
  const [removeBusy, setRemoveBusy] = createSignal(false)
  const [removeError, setRemoveError] = createSignal<string>()

  const revealLabel = createMemo(() =>
    language.t(fileManagerApp(platform.platform === "desktop" ? (platform.os ?? "unknown") : "unknown").actionLabel),
  )

  const handleReveal = (directory: string) => {
    const reveal = platform.revealPath
    if (!reveal) return
    void reveal(directory)
  }

  // Reconnecting is an explicit pick that stays pending until Save, so a folder that comes back
  // later is never replaced on the user's behalf.
  const handleReconnect = (directory: string) => {
    const server = props.server
    pickDirectory({
      server,
      title: language.t("project.folders.reconnect"),
      multiple: false,
      onSelect: (result) => {
        const chosen = Array.isArray(result) ? result[0] : result
        if (chosen) void model.folders.reconnect(directory, chosen)
      },
    })
  }

  /**
   * Closes the removed project's session tabs. The conversations stay on disk, but a tab left bound to
   * an unregistered project would keep showing that project and its workspace path in the chat header.
   */
  const closeRemovedProjectTabs = async (projectID: string) => {
    const key = ServerConnection.key(props.server)
    const open = tabs.store.flatMap((tab) => (tab.type === "session" && tab.server === key ? [tab] : []))

    const owned = await Promise.all(
      [...new Set(open.map((tab) => tab.sessionId))].map(async (sessionID) => {
        const info = await sdk.api.session.get({ sessionID }).catch(() => undefined)

        return info?.projectV2ID === projectID ? sessionID : undefined
      }),
    )

    owned
      .flatMap((sessionID) => (sessionID ? [sessionID] : []))
      .forEach((sessionID) => tabs.removeSessionTab({ server: key, sessionId: sessionID }))
  }

  const removeProject = async () => {
    const projectID = props.project.id
    if (!projectID) return
    setRemoveBusy(true)
    setRemoveError(undefined)

    try {
      await sdk.api.project.projectV2.archive({ projectID })
      await closeRemovedProjectTabs(projectID)
      setRemoving(false)
      if (location.pathname.includes(projectID)) navigate("/")
      props.onClose()
    } catch (cause) {
      setRemoveError(cause instanceof Error ? cause.message : language.t("common.requestFailed"))
    } finally {
      setRemoveBusy(false)
    }
  }

  const folderLabels = createMemo(() => ({
    title: language.t("project.folders.title"),
    description: language.t("project.folders.description"),
    count: (count: number) => language.t("project.folders.count", { count }),
    empty: language.t("project.folders.empty"),
    loading: language.t("project.folders.loading"),
    unavailable: language.t("project.folders.unavailable"),
    primary: language.t("project.folders.primary"),
    makePrimary: language.t("project.folders.makePrimary"),
    reveal: revealLabel(),
    revealUnsaved: language.t("project.folders.revealUnsaved"),
    folderUnavailable: language.t("project.folders.folderUnavailable"),
    reconnect: language.t("project.folders.reconnect"),
    remove: (name: string) => language.t("project.folders.remove", { name }),
    add: language.t("project.folders.add"),
    save: language.t("project.folders.save"),
    saving: language.t("project.folders.saving"),
    cancel: language.t("project.folders.cancel"),
    error: {
      duplicate: language.t("project.folders.error.duplicate"),
      invalid: language.t("project.folders.error.invalid"),
      primary: language.t("project.folders.error.primary"),
      name: language.t("project.folders.error.name"),
      load: language.t("project.folders.loadFailed"),
      save: language.t("project.folders.error.save"),
    },
  }))

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <div class="flex min-w-0 items-center gap-3">
            <ProjectIcon
              project={props.project}
              fallback={model.folders.state.name || model.defaultName()}
              icon={{
                color: model.store.color,
                url: props.project.icon?.url,
                override: model.store.iconOverride,
              }}
              class="!size-8 shrink-0 [&_[data-slot=project-avatar-surface]]:!rounded-[6px] [&_[data-slot=project-avatar-surface]]:!text-[16px]"
            />
            <div class="flex min-w-0 flex-col gap-1">
              <h2 class="settings-tab-title truncate">{language.t("project.settings.title")}</h2>
              <div class="project-settings-header-meta">
                <span class="project-settings-header-name">
                  <bdi dir="auto">{model.folders.state.name || displayName(props.project)}</bdi>
                </span>
                <Show when={servers().length > 1}>
                  <Button
                    type="button"
                    variant="link"
                    size="small"
                    class="project-settings-server-link"
                    onClick={() => props.onOpenServer()}
                  >
                    <bdi dir="auto">{serverName(props.server) || ServerConnection.key(props.server)}</bdi>
                  </Button>
                </Show>
              </div>
            </div>
          </div>
          <ProjectOptions
            server={props.server}
            project={props.project}
            size="large"
            onRemove={() => setRemoving(true)}
            onClose={props.onClose}
          />
        </div>
      </div>

      <div
        class="settings-tab-body project-settings-general"
        aria-busy={model.store.saving > 0 || model.folders.state.saving}
      >
        <ProjectFolderMissing />
        <SettingsList>
          <SettingsRow
            title={language.t("project.settings.name.title")}
            description={language.t("project.settings.name.description")}
          >
            <div class="project-settings-name">
              <TextInput
                data-action="settings-project-name"
                type="text"
                appearance="base"
                value={model.folders.state.name}
                placeholder={model.folderName()}
                aria-label={language.t("project.settings.name.title")}
                onInput={(event) => model.folders.setName(event.currentTarget.value)}
                onBlur={model.saveName}
              />
            </div>
          </SettingsRow>

          <ProjectFoldersView
            status={model.folders.state.status}
            rows={model.folders.rows()}
            dirty={model.folders.dirty()}
            saving={model.folders.state.saving}
            error={model.folders.state.error}
            labels={folderLabels()}
            onAdd={() =>
              pickDirectory({
                server: props.server,
                title: language.t("project.folders.add"),
                onSelect: (result) =>
                  model.folders.add(Array.isArray(result) ? result : result ? [result] : null),
              })
            }
            onRemove={model.folders.remove}
            onReveal={handleReveal}
            folderState={model.folders.checkOf}
            onReconnect={handleReconnect}
            canReveal={(directory) => revealable(directory, model.folders.state.savedRoots)}
            onMakePrimary={model.folders.makePrimary}
            onSave={() => void model.folders.save()}
            onCancel={model.folders.reset}
          />

          <Show when={model.folders.state.projectID}>
            <div class="project-settings-instructions">
              <div class="project-settings-startup-copy">
                <span class="project-settings-startup-title">{language.t("project.settings.instructions.title")}</span>
                <span class="project-settings-startup-description">
                  {language.t("project.settings.instructions.description")}
                </span>
              </div>
              <Textarea
                class="!w-full"
                data-action="settings-project-instructions"
                rows={4}
                value={model.store.instructions}
                placeholder={language.t("project.settings.instructions.placeholder")}
                aria-label={language.t("project.settings.instructions.title")}
                onInput={(event) => model.setStore("instructions", event.currentTarget.value)}
                onBlur={model.saveInstructions}
              />
            </div>
          </Show>

          <SettingsRow
            title={language.t("dialog.project.edit.icon")}
            description={language.t("project.settings.icon.description")}
          >
            <button
              data-action="settings-project-icon"
              type="button"
              aria-label={language.t("dialog.project.edit.icon.alt")}
              class="project-settings-icon"
              classList={{ "project-settings-icon--active": model.store.dragOver }}
              onMouseEnter={() => model.setStore("iconHover", true)}
              onMouseLeave={() => model.setStore("iconHover", false)}
              onDrop={(event) => model.drop(event)}
              onDragOver={(event) => model.dragOver(event)}
              onDragLeave={() => model.dragLeave()}
              onClick={() => model.iconClick()}
            >
              <ProjectIcon
                project={props.project}
                fallback={model.folders.state.name || model.defaultName()}
                icon={{
                  color: model.store.color,
                  url: props.project.icon?.url,
                  override: model.store.iconOverride,
                }}
                class="!size-8 [&_[data-slot=project-avatar-surface]]:!rounded-[6px] [&_[data-slot=project-avatar-surface]]:!text-[16px]"
              />
              <span classList={{ "project-settings-icon-overlay": true, visible: model.store.iconHover }}>
                <Icon name={model.store.iconOverride ? "close" : "share"} />
              </span>
            </button>
            <input
              ref={(element) => model.setIconInput(element)}
              type="file"
              accept="image/*"
              class="hidden"
              onChange={(event) => model.inputChange(event.currentTarget)}
            />
          </SettingsRow>

          <Show when={!model.store.iconOverride}>
            <SettingsRow
              title={language.t("dialog.project.edit.color")}
              description={language.t("project.settings.color.description")}
            >
              <div class="project-settings-colors" data-action="settings-project-color">
                <For each={PROJECT_AVATAR_VARIANTS}>
                  {(color) => {
                    const selected = () => getProjectAvatarVariant(model.store.color) === color

                    return (
                      <button
                        type="button"
                        aria-label={language.t("dialog.project.edit.color.select", {
                          color: language.t(`common.color.${color}`),
                        })}
                        aria-pressed={selected()}
                        class="project-settings-color"
                        classList={{ "project-settings-color--selected": selected() }}
                        onClick={() => model.setColor(selected() ? undefined : color)}
                      >
                        <ProjectAvatar
                          fallback=""
                          variant={color}
                          class="!size-5 [&_[data-slot=project-avatar-surface]]:!rounded-[6px]"
                        />
                        <Show when={selected()}>
                          <Icon name="check" size="small" class="project-settings-color-check" />
                        </Show>
                      </button>
                    )
                  }}
                </For>
              </div>
            </SettingsRow>
          </Show>

          <AutoAcceptPermissionsSetting project={props.project} server={props.server} />
        </SettingsList>
      </div>

      <Show when={removing()}>
        <GlobalDialog
          open
          onOpenChange={(open) => {
            if (!open && !removeBusy()) setRemoving(false)
          }}
          variant="confirmation"
          size="medium"
          tone="danger"
          title={language.t("sidebar.project.removeTitle")}
          description={language.t("sidebar.project.removeHint", {
            project: props.project.name?.trim() || model.folders.state.name || displayName(props.project),
          })}
          dismissible={!removeBusy()}
          footer={
            <>
              <Button variant="secondary" disabled={removeBusy()} onClick={() => setRemoving(false)}>
                {language.t("common.cancel")}
              </Button>
              <Button variant="danger" loading={removeBusy()} onClick={() => void removeProject()}>
                {language.t("sidebar.project.remove")}
              </Button>
            </>
          }
        >
          <Show when={removeError()}>
            {(message) => (
              <p role="alert" class="text-11-regular text-settings-state-error break-words">
                {message()}
              </p>
            )}
          </Show>
        </GlobalDialog>
      </Show>
    </>
  )
}

// A project uses the app-wide default unless it is explicitly turned on or off here.
const AutoAcceptPermissionsSetting: Component<{ project: LocalProject; server: ServerConnection.Any }> = (props) => {
  const language = useLanguage()
  const settings = useSettings()
  const serverCtx = useServerCtx(() => props.server)

  const key = createMemo(() => {
    const scope = serverCtx()?.sdk.scope

    return scope ? projectSettingsKey(scope, props.project.id) : undefined
  })

  const options = createMemo(() => [
    {
      value: undefined,
      label: settings.permissions.autoApproveDefault()
        ? language.t("project.settings.autoAccept.default.on")
        : language.t("project.settings.autoAccept.default.off"),
    },
    { value: true, label: language.t("project.settings.autoAccept.on") },
    { value: false, label: language.t("project.settings.autoAccept.off") },
  ])

  return (
    <Show when={key()}>
      {(project) => (
        <SettingsRow
          title={language.t("command.permissions.autoaccept.enable")}
          description={language.t("project.settings.autoAccept.description")}
        >
          <Select
            data-action="settings-project-auto-accept-permissions"
            options={options()}
            current={options().find((option) => option.value === settings.permissions.autoApproveOverride(project()))}
            value={(option) => String(option.value)}
            label={(option) => option.label}
            placement="bottom-end"
            gutter={6}
            onSelect={(option) => option && settings.permissions.setAutoApproveOverride(project(), option.value)}
          />
        </SettingsRow>
      )}
    </Show>
  )
}
