import { For, Show, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import { createStore, reconcile } from "solid-js/store"
import { Button } from "@openbots/ui/button"
import { Switch } from "@openbots/ui/switch"
import type { Installed, ProjectChoice } from "@openbots/gui-extensions/sdk/bridge"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { SettingsList } from "@/settings/list"
import { SettingsRow } from "@/settings/row"
import { useExtensionHost } from "./host"

/** The app-scoped capabilities this build classifies, so the UI can label a permission's reach. */
const application = new Set([
  "storage.extension",
  "process.cli",
  "app.restart",
  "ai.model",
  "http.request",
  "workflow.execute",
])

const scopeOf = (permission: string) => (application.has(permission) ? "application" : "project")

/** Development builds: every built-in GUI extension of this window, with enable and reload controls. */
export function GuiExtensionsSettings() {
  const language = useLanguage()
  const host = useExtensionHost()
  const bridge = usePlatform().extensions
  const [installed, setInstalled] = createStore<{ list: Installed[] }>({ list: [] })
  const [projects, setProjects] = createSignal<readonly ProjectChoice[]>([])
  const [selected, setSelected] = createSignal("")
  const [bound, setBound] = createSignal<{ readonly id: string; readonly root: string }>()
  const [error, setError] = createSignal<string>()

  if (bridge) {
    void bridge.manager.list().then((list) => setInstalled("list", reconcile([...list])))
    onCleanup(
      bridge.on((message) => {
        if (message.type === "extensions") setInstalled("list", reconcile([...message.list]))
      }),
    )
  }

  onMount(async () => {
    if (!bridge) return
    const current = await bridge.boundProject?.().catch(() => undefined)
    setBound(current)
    const items = await bridge.manager.projects("sidecar").catch(() => [])
    setProjects(items)
    // The project this window is authorized for is the one a person is most likely scoping to.
    setSelected(current && items.some((item) => item.id === current.id) ? current.id : (items[0]?.id ?? ""))
  })

  const enabled = (id: string) => installed.list.find((item) => item.id === id)?.enabled ?? true

  const status = (id: string) => {
    const value = host.state.status[id] ?? "loading"

    if (value === "active") return language.t("settings.guiExtensions.status.active")

    if (value === "failed") return language.t("settings.guiExtensions.status.failed")

    if (value === "disabled") return language.t("settings.guiExtensions.status.disabled")

    if (value === "blocked") return language.t("settings.guiExtensions.status.blocked")

    return language.t("settings.guiExtensions.status.loading")
  }

  const toggle = (id: string, next: boolean) => void (next ? bridge?.manager.enable(id) : bridge?.manager.disable(id))

  // Main entries reload through the manager; the renderer entry reloads here.
  const reload = (id: string) => {
    host.reload(id)
    void bridge?.manager.reload(id)
  }

  // An installed extension's declared capabilities are the only ones a person can approve. A
  // built-in ships inside the app, so its installation is its approval and it has nothing to show here.
  const withCapabilities = createMemo(() =>
    installed.list.filter((item) => !item.builtin && (item.permissions?.length ?? 0) > 0),
  )

  // An installed archive whose execution is blocked is still visible and manageable. Saying so
  // here is the difference between a deliberate boundary and an extension that silently never runs.
  const blocked = createMemo(() => installed.list.find((item) => !item.builtin && item.isolation === "blocked"))

  const approved = (item: Installed, permission: string) => (item.grants ?? []).includes(permission)
  const denied = (item: Installed, permission: string) => (item.denials ?? []).includes(permission)
  const projectApproved = (item: Installed, permission: string) =>
    (item.projectGrants?.[selected()] ?? []).includes(permission)
  const projectDenied = (item: Installed, permission: string) =>
    (item.projectDenials?.[selected()] ?? []).includes(permission)

  const act = (run: Promise<void> | undefined) => {
    setError(undefined)

    if (run) void run.catch((cause: unknown) => setError(String(cause)))
  }

  const current = () => projects().find((project) => project.id === bound()?.id)

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <div class="flex flex-col gap-1">
            <h2 class="settings-tab-title">{language.t("settings.guiExtensions.title")}</h2>
            <span class="text-11-regular text-v2-text-text-muted">
              {language.t("settings.guiExtensions.description")}
            </span>
          </div>
        </div>
      </div>
      <Show when={blocked()}>
        {(item) => (
          <div class="settings-section px-1 pb-2" role="status">
            <p class="text-12-medium text-text-danger-base">
              {language.t("settings.guiExtensions.isolation.blocked")}
            </p>
            <p class="text-11-regular text-v2-text-text-muted">
              {item().isolationReason ?? language.t("settings.guiExtensions.isolation.blockedDescription")}
            </p>
          </div>
        )}
      </Show>
      <div class="settings-tab-body settings-tab-body--sectioned">
        <section class="settings-section" aria-label={language.t("settings.guiExtensions.title")}>
          <SettingsList>
            <For each={host.definitions()}>
              {(definition) => (
                <SettingsRow
                  title={<bdi dir="ltr">{definition.id}</bdi>}
                  description={
                    <>
                      {status(definition.id)}
                      <Show when={host.state.failures[definition.id]?.error}>
                        {(failure) => <pre class="mt-1 whitespace-pre-wrap text-text-danger-base">{failure()}</pre>}
                      </Show>
                    </>
                  }
                >
                  <div class="flex items-center gap-3">
                    <Button size="small" variant="ghost" onClick={() => reload(definition.id)}>
                      {language.t("settings.guiExtensions.reload")}
                    </Button>
                    <Switch hideLabel checked={enabled(definition.id)} onChange={(next) => toggle(definition.id, next)}>
                      {definition.id}
                    </Switch>
                  </div>
                </SettingsRow>
              )}
            </For>
          </SettingsList>
        </section>

        <section
          class="settings-section"
          aria-label={language.t("settings.guiExtensions.capabilities.title")}
        >
          <div class="flex flex-col gap-1 px-1 pb-2">
            <h3 class="settings-section-title">{language.t("settings.guiExtensions.capabilities.title")}</h3>
            <span class="text-11-regular text-v2-text-text-muted">
              {language.t("settings.guiExtensions.capabilities.description")}
            </span>
          </div>

          <SettingsList>
            <SettingsRow
              title={language.t("settings.guiExtensions.capabilities.currentProject")}
              description={
                bound()
                  ? language.t("settings.guiExtensions.capabilities.boundProject", {
                      project: current()?.name ?? bound()!.root,
                    })
                  : language.t("settings.guiExtensions.capabilities.noProject")
              }
            >
              <Show when={projects().length > 0} fallback={
                <span class="text-12-regular text-v2-text-text-muted">
                  {language.t("settings.guiExtensions.capabilities.projectsEmpty")}
                </span>
              }>
                <select
                  class="rounded-md border border-v2-border-border-muted bg-v2-background-bg-base px-2 py-1 text-12-regular"
                  aria-label={language.t("settings.guiExtensions.capabilities.project")}
                  value={selected()}
                  onChange={(event) => setSelected(event.currentTarget.value)}
                >
                  <For each={projects()}>
                    {(project) => (
                      <option value={project.id}>{project.name ?? project.root}</option>
                    )}
                  </For>
                </select>
              </Show>
            </SettingsRow>
          </SettingsList>

          <Show
            when={withCapabilities().length > 0}
            fallback={
              <p class="px-1 pt-2 text-12-regular text-v2-text-text-muted">
                {language.t("settings.guiExtensions.capabilities.empty")}
              </p>
            }
          >
            <For each={withCapabilities()}>
              {(item) => (
                <div class="flex flex-col gap-2 pt-3">
                  <div class="flex flex-wrap items-baseline gap-2 px-1">
                    <h4 class="settings-section-title">{item.name}</h4>
                    <span class="text-11-regular text-v2-text-text-muted">
                      {item.version}
                      {" · "}
                      {item.enabled
                        ? language.t("settings.guiExtensions.capabilities.enabled")
                        : language.t("settings.guiExtensions.capabilities.disabled")}
                      {item.isolation === "blocked"
                        ? ` · ${language.t("settings.guiExtensions.status.blocked")}`
                        : ""}
                    </span>
                  </div>

                  <SettingsList>
                    <For each={item.permissions ?? []}>
                      {(permission) => (
                        <SettingsRow
                          title={
                            <bdi dir="ltr">
                              {permission}
                              <span class="ml-2 text-11-regular text-v2-text-text-muted">
                                {scopeOf(permission) === "application"
                                  ? language.t("settings.guiExtensions.capabilities.scope.application")
                                  : language.t("settings.guiExtensions.capabilities.scope.project")}
                              </span>
                            </bdi>
                          }
                          description={
                            <>
                              {approved(item, permission)
                                ? language.t("settings.guiExtensions.capabilities.approved")
                                : denied(item, permission)
                                  ? language.t("settings.guiExtensions.capabilities.denied")
                                  : language.t("settings.guiExtensions.capabilities.pending")}
                              <Show when={selected()}>
                                {" · "}
                                {projectApproved(item, permission)
                                  ? language.t("settings.guiExtensions.capabilities.projectApproved")
                                  : projectDenied(item, permission)
                                    ? language.t("settings.guiExtensions.capabilities.projectDenied")
                                    : language.t("settings.guiExtensions.capabilities.projectPending")}
                              </Show>
                            </>
                          }
                        >
                          <div class="flex flex-wrap items-center gap-2">
                            {/* Application-level approval: for capabilities that reach the app itself. */}
                            <Button
                              size="small"
                              variant={approved(item, permission) ? "ghost" : "contrast"}
                              onClick={() =>
                                act(
                                  approved(item, permission)
                                    ? bridge?.manager.revoke(item.id, permission)
                                    : bridge?.manager.grant(item.id, [permission]),
                                )
                              }
                            >
                              {approved(item, permission)
                                ? language.t("settings.guiExtensions.capabilities.revoke")
                                : language.t("settings.guiExtensions.capabilities.approve")}
                            </Button>
                            <Show when={!denied(item, permission)}>
                              <Button
                                size="small"
                                variant="ghost"
                                onClick={() => act(bridge?.manager.deny(item.id, [permission]))}
                              >
                                {language.t("settings.guiExtensions.capabilities.deny")}
                              </Button>
                            </Show>
                            <Show when={selected()}>
                              {/* Project-level approval: only this project may reach the capability. */}
                              <Button
                                size="small"
                                variant={projectApproved(item, permission) ? "ghost" : "contrast"}
                                onClick={() =>
                                  act(
                                    projectApproved(item, permission)
                                      ? bridge?.manager.revoke(item.id, permission, { project: selected() })
                                      : bridge?.manager.grant(item.id, [permission], { project: selected() }),
                                  )
                                }
                              >
                                {projectApproved(item, permission)
                                  ? language.t("settings.guiExtensions.capabilities.revokeProject")
                                  : language.t("settings.guiExtensions.capabilities.approveProject")}
                              </Button>
                              <Show when={!projectDenied(item, permission)}>
                                <Button
                                  size="small"
                                  variant="ghost"
                                  onClick={() =>
                                    act(bridge?.manager.deny(item.id, [permission], { project: selected() }))
                                  }
                                >
                                  {language.t("settings.guiExtensions.capabilities.denyProject")}
                                </Button>
                              </Show>
                            </Show>
                          </div>
                        </SettingsRow>
                      )}
                    </For>
                  </SettingsList>

                  <Show when={Object.keys(item.projectGrants ?? {}).length > 0}>
                    <div class="px-1 pt-1">
                      <h5 class="settings-section-title">
                        {language.t("settings.guiExtensions.capabilities.projectGrants")}
                      </h5>
                      <For each={Object.entries(item.projectGrants ?? {})}>
                        {([project, grants]) => (
                          <p class="text-11-regular text-v2-text-text-muted">
                            <bdi dir="ltr">
                              {projects().find((entry) => entry.id === project)?.name ?? project}
                              {": "}
                              {grants.join(", ")}
                            </bdi>
                          </p>
                        )}
                      </For>
                    </div>
                  </Show>
                </div>
              )}
            </For>
          </Show>

          <Show when={error()}>
            {(message) => <p class="px-1 pt-2 text-12-regular text-text-danger-base">{message()}</p>}
          </Show>
        </section>
      </div>
    </>
  )
}
