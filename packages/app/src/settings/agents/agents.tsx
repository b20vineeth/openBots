import { Icon } from "@openbots/ui/icon"
import { For, Show, createResource, createSignal, onCleanup, type Component } from "solid-js"
import { useData } from "@/runtime/server/current"
import { useServerSDK } from "@/runtime/server/client"
import { GlobalPageLoader } from "@/shell/loading/page-loader"
import { SettingsBadge } from "@/settings/components/SettingsBadge"
import { SettingsButton, SettingsIconButton } from "@/settings/components/SettingsButton"
import { SettingsDialog } from "@/settings/components/SettingsDialog"
import { SettingsIcon } from "@/settings/components/SettingsIcon"
import { SettingsTextInput } from "@/settings/components/SettingsInput"
import { SettingsSelect } from "@/settings/components/SettingsSelect"
import { SettingsList } from "@/settings/list"
import { AgentDialog } from "./agent-dialog"
import type { AgentRow, AgentSave, AgentScope } from "./agent-types"

const originLabels = {
  builtin: "Built-in",
  config: "Configuration",
  markdown: "Markdown",
  external: "External",
} as const

const modeLabels = {
  primary: "Primary",
  subagent: "Subagent",
  all: "Primary and subagent",
} as const

/** Agent Management: built-in and custom agents, overrides, enable/disable, reset, and history. */
export const SettingsAgents: Component = () => {
  const sdk = useServerSDK()
  const data = useData()
  const [error, setError] = createSignal<string>()
  const [busy, setBusy] = createSignal<string>()
  const [editing, setEditing] = createSignal<{ kind: "create" | "edit" | "copy"; row?: AgentRow }>()
  const [removing, setRemoving] = createSignal<AgentRow>()
  const [duplicating, setDuplicating] = createSignal<AgentRow>()
  const [newID, setNewID] = createSignal("")
  const [scope, setScope] = createSignal<AgentScope>("global")
  const [history, setHistory] = createSignal<AgentRow>()

  const connected = () => sdk.connection.status() === "connected"
  const directory = () => data.location.default()?.directory || undefined
  const location = () => (directory() ? { location: { directory: directory()! } } : {})

  const [agents, { refetch }] = createResource(
    () => (connected() ? (directory() ?? "default") : undefined),
    () => sdk.api.agent.managed(directory() ? { location: { directory: directory()! } } : {}),
  )

  // Plugins activate and configuration reloads asynchronously after a launch, so the first list can
  // precede the custom agents. Refetch whenever the server reports either source changed.
  onCleanup(
    sdk.event.listen((event) => {
      if (event.type === "agent.updated" || event.type === "config.updated") void refetch()
    }),
  )

  const [runs] = createResource(history, (row) =>
    sdk.api.agent.history({ agentID: String(row.id), limit: 25, ...location() }),
  )

  const builtin = () => (agents() ?? []).filter((row) => row.origin.kind === "builtin")
  const custom = () => (agents() ?? []).filter((row) => row.origin.kind !== "builtin")

  const report = (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause))

  async function refresh() {
    setError(undefined)
    await refetch()
    data.location.agent.invalidate()
  }

  const save = async (input: AgentSave) => {
    setBusy("save")
    setError(undefined)
    try {
      if (input.revision) {
        await sdk.api.agent.update({ agentID: input.id, revision: input.revision, ...input.draft, ...location() })
      } else {
        await sdk.api.agent.create({ id: input.id, scope: input.scope, ...input.draft, ...location() })
      }
      setEditing(undefined)
      await refresh()
    } catch (cause) {
      report(cause)
    } finally {
      setBusy()
    }
  }

  const duplicate = async (row: AgentRow) => {
    setBusy(String(row.id))
    setError(undefined)
    try {
      await sdk.api.agent.duplicate({ agentID: String(row.id), id: newID().trim(), scope: scope(), ...location() })
      setDuplicating(undefined)
      await refresh()
    } catch (cause) {
      report(cause)
    } finally {
      setBusy()
    }
  }

  const toggle = async (row: AgentRow) => {
    if (!row.revision) return
    setBusy(String(row.id))
    setError(undefined)
    try {
      if (row.enabled) {
        await sdk.api.agent.disable({ agentID: String(row.id), revision: row.revision, ...location() })
      } else {
        await sdk.api.agent.enable({ agentID: String(row.id), revision: row.revision, ...location() })
      }
      await refresh()
    } catch (cause) {
      report(cause)
    } finally {
      setBusy()
    }
  }

  const reset = async (row: AgentRow) => {
    if (!row.revision) return
    setBusy(String(row.id))
    setError(undefined)
    try {
      await sdk.api.agent.reset({ agentID: String(row.id), revision: row.revision, ...location() })
      await refresh()
    } catch (cause) {
      report(cause)
    } finally {
      setBusy()
    }
  }

  const remove = async (row: AgentRow) => {
    if (!row.revision) return
    setBusy(String(row.id))
    setError(undefined)
    try {
      await sdk.api.agent.delete({ agentID: String(row.id), revision: row.revision, ...location() })
      setRemoving(undefined)
      await refresh()
    } catch (cause) {
      report(cause)
    } finally {
      setBusy()
    }
  }

  const openDuplicate = (row: AgentRow) => {
    setError(undefined)
    setNewID(`${row.id}-copy`)
    setScope(row.origin.scope ?? "global")
    setDuplicating(row)
  }

  const rowView = (row: AgentRow) => (
    <div class="settings-extension-row" data-slot="agent-row">
      <div class="settings-extension-lead">
        <div class="settings-extension-icon-wrap">
          <Icon name={row.icon ?? "workspace"} class="text-v2-icon-icon-base shrink-0" />
        </div>
        <div class="flex min-w-0 flex-col gap-1">
          <div class="flex min-w-0 flex-wrap items-center gap-2">
            <span class="settings-extension-name truncate">{row.name}</span>
            <SettingsBadge size="sm" variant={row.enabled ? "success" : "outline"}>
              {row.enabled ? "Enabled" : "Disabled"}
            </SettingsBadge>
            <SettingsBadge size="sm" variant="outline">
              {originLabels[row.origin.kind]}
            </SettingsBadge>
            <SettingsBadge size="sm" variant="outline">
              {modeLabels[row.mode]}
            </SettingsBadge>
            <Show when={row.overridden}>
              <SettingsBadge size="sm" variant="outline">
                Overridden
              </SettingsBadge>
            </Show>
            <Show when={row.protected}>
              <SettingsBadge size="sm">System</SettingsBadge>
            </Show>
          </div>
          <Show when={row.description}>
            {(description) => (
              <span class="text-11-regular text-settings-text-muted break-words">{description()}</span>
            )}
          </Show>
          <Show when={(row.capabilities ?? []).length > 0}>
            <div class="flex flex-wrap items-center gap-1">
              <For each={(row.capabilities ?? []).slice(0, 4)}>
                {(capability) => (
                  <span class="rounded-md bg-settings-surface-elevated px-1.5 py-0.5 text-10-regular text-settings-text-muted">
                    {capability}
                  </span>
                )}
              </For>
              <Show when={(row.capabilities ?? []).length > 4}>
                <span class="text-10-regular text-settings-text-muted">
                  +{(row.capabilities ?? []).length - 4} more
                </span>
              </Show>
            </div>
          </Show>
          <div class="flex flex-wrap items-center gap-2 text-10-regular text-settings-text-muted">
            <span>{String(row.id)}</span>
            <span>·</span>
            <span>
              {row.routing?.mode ?? (row.model ? "fixed" : "automatic")}
              {row.routing?.preferred
                ? ` ${row.routing.preferred.providerID}/${row.routing.preferred.id}`
                : row.model
                  ? ` ${row.model.providerID}/${row.model.id}`
                  : ""}
            </span>
            <span>·</span>
            <span>{row.permissions.length} permission rules</span>
            <Show when={row.tools}>
              {(tools) => (
                <>
                  <span>·</span>
                  <span>{tools().length} tools</span>
                </>
              )}
            </Show>
            <Show when={row.skills}>
              {(skills) => (
                <>
                  <span>·</span>
                  <span>{skills().length} skills</span>
                </>
              )}
            </Show>
            <Show when={row.delegation?.maxDepth}>
              {(depth) => (
                <>
                  <span>·</span>
                  <span>delegates to depth {depth()}</span>
                </>
              )}
            </Show>
            <Show when={row.steps}>
              {(steps) => (
                <>
                  <span>·</span>
                  <span>{steps()} step limit</span>
                </>
              )}
            </Show>
          </div>
          <span class="text-10-regular text-settings-text-muted">
            {row.last
              ? `Last run ${new Date(row.last.at).toLocaleString()}${row.last.outcome ? ` · ${row.last.outcome}` : ""}`
              : "Never run"}
          </span>
        </div>
      </div>

      <div class="flex flex-wrap items-center justify-end gap-2">
        <SettingsButton size="sm" variant="ghost" onClick={() => setHistory(row)}>
          History
        </SettingsButton>
        <Show when={row.editable}>
          <SettingsButton size="sm" variant="secondary" onClick={() => setEditing({ kind: "edit", row })}>
            Edit
          </SettingsButton>
        </Show>
        <Show when={row.origin.kind === "builtin" && row.overridden && row.revision}>
          <SettingsButton
            size="sm"
            variant="ghost"
            loading={busy() === String(row.id)}
            onClick={() => void reset(row)}
          >
            Reset to default
          </SettingsButton>
        </Show>
        <SettingsButton size="sm" variant="ghost" onClick={() => openDuplicate(row)}>
          Duplicate
        </SettingsButton>
        <Show when={row.revision && (!row.protected || !row.enabled)}>
          <SettingsButton
            size="sm"
            variant="ghost"
            loading={busy() === String(row.id)}
            onClick={() => void toggle(row)}
          >
            {row.enabled ? "Disable" : "Enable"}
          </SettingsButton>
        </Show>
        <Show when={row.deletable}>
          <SettingsIconButton
            label={`Delete ${row.name}`}
            size="sm"
            variant="ghost"
            disabled={busy() === String(row.id)}
            onClick={() => setRemoving(row)}
          >
            <SettingsIcon name="outline-trash" size="small" />
          </SettingsIconButton>
        </Show>
      </div>
    </div>
  )

  return (
    <div class="settings-section settings-general-sections">
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <div class="settings-general-heading">
            <div class="settings-general-title-row">
              <h2 class="settings-tab-title">Agents</h2>
            </div>
            <span class="settings-general-subtitle">
              Specialized built-in agents and custom agents, with routing, instructions, tools, permissions, and delegation.
            </span>
          </div>
          <SettingsButton
            size="sm"
            variant="primary"
            data-action="settings-agent-create"
            disabled={!connected()}
            onClick={() => setEditing({ kind: "create" })}
          >
            New agent
          </SettingsButton>
        </div>
      </div>

      <Show when={error()}>
        {(message) => (
          <p role="alert" class="text-11-regular text-settings-state-error break-words">
            {message()}
          </p>
        )}
      </Show>

      <Show when={connected()} fallback={<p class="text-11-regular text-settings-text-muted">Connect a server to manage agents.</p>}>
        <Show when={!agents.loading} fallback={<GlobalPageLoader />}>
          <Show
            when={(agents() ?? []).length > 0}
            fallback={
              <div class="flex flex-col gap-1 py-3">
                <span class="text-13-regular text-settings-text-secondary">No agents yet</span>
                <span class="text-11-regular text-settings-text-muted">
                  Create an agent to give a workflow its own routing, instructions, and permissions.
                </span>
              </div>
            }
          >
            <Show when={builtin().length > 0}>
              <div class="flex flex-col gap-2 py-2">
                <h3 class="text-13-medium">Built-in agents</h3>
                <span class="text-10-regular text-settings-text-muted">
                  Product defaults. Configure overrides, disable optional agents, or restore the defaults at any time.
                </span>
                <SettingsList variant="catalog">
                  <For each={builtin()}>{(row) => rowView(row)}</For>
                </SettingsList>
              </div>
            </Show>
            <Show when={custom().length > 0}>
              <div class="flex flex-col gap-2 py-2">
                <h3 class="text-13-medium">Custom agents</h3>
                <span class="text-10-regular text-settings-text-muted">
                  Agents from configuration, Markdown, or installed plugins.
                </span>
                <SettingsList variant="catalog">
                  <For each={custom()}>{(row) => rowView(row)}</For>
                </SettingsList>
              </div>
            </Show>
          </Show>
        </Show>
      </Show>

      <Show when={editing()}>
        {(state) => (
          <AgentDialog
            kind={state().kind}
            source={state().row}
            taken={(agents() ?? []).map((row) => String(row.id))}
            busy={busy() === "save"}
            error={error()}
            onClose={() => setEditing(undefined)}
            onSave={save}
          />
        )}
      </Show>

      <Show when={duplicating()}>
        {(row) => (
          <SettingsDialog
            open
            maxWidth="sm"
            onClose={() => setDuplicating(undefined)}
            title={`Duplicate ${row().name}`}
            description="The copy keeps this agent's routing, instructions, tools, skills, delegation, and permissions."
            footer={
              <>
                <SettingsButton variant="ghost" disabled={busy() === String(row().id)} onClick={() => setDuplicating(undefined)}>
                  Cancel
                </SettingsButton>
                <SettingsButton
                  variant="primary"
                  loading={busy() === String(row().id)}
                  disabled={!newID().trim()}
                  onClick={() => void duplicate(row())}
                >
                  Duplicate
                </SettingsButton>
              </>
            }
          >
            <div class="flex flex-col gap-3">
              <label class="flex flex-col gap-1.5">
                <span class="text-11-regular text-settings-text-secondary">New agent name</span>
                <SettingsTextInput value={newID()} onInput={(event) => setNewID(event.currentTarget.value)} />
              </label>
              <label class="flex flex-col gap-1.5">
                <span class="text-11-regular text-settings-text-secondary">Configuration scope</span>
                <SettingsSelect
                  options={[
                    { value: "global", label: "Global" },
                    { value: "project", label: "This project" },
                  ]}
                  current={scope()}
                  onSelect={(value) => setScope(value as AgentScope)}
                />
              </label>
            </div>
          </SettingsDialog>
        )}
      </Show>

      <Show when={removing()}>
        {(row) => (
          <SettingsDialog
            open
            maxWidth="sm"
            onClose={() => setRemoving(undefined)}
            title={`Delete ${row().name}?`}
            description="The definition is removed from its configuration document."
            footer={
              <>
                <SettingsButton variant="ghost" onClick={() => setRemoving(undefined)}>
                  Cancel
                </SettingsButton>
                <SettingsButton
                  variant="danger"
                  loading={busy() === String(row().id)}
                  onClick={() => void remove(row())}
                >
                  Delete agent
                </SettingsButton>
              </>
            }
          >
            <p class="text-11-regular text-settings-text-muted">
              Sessions that already ran under this agent keep their history. Running sessions are not interrupted.
            </p>
          </SettingsDialog>
        )}
      </Show>

      <Show when={history()}>
        {(row) => (
          <SettingsDialog
            open
            maxWidth="lg"
            onClose={() => setHistory(undefined)}
            title={`${row().name} history`}
            description="Recent sessions that ran under this agent, newest first."
          >
            <Show
              when={(runs() ?? []).length > 0}
              fallback={<p class="text-11-regular text-settings-text-muted">This agent has no recorded runs yet.</p>}
            >
              <div class="flex max-h-[60vh] flex-col gap-2 overflow-y-auto">
                <For each={runs() ?? []}>
                  {(run) => (
                    <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-settings-surface-elevated px-3 py-2">
                      <div class="flex min-w-0 flex-col">
                        <span class="text-11-regular text-settings-text-primary truncate">
                          {run.title ?? String(run.id)}
                        </span>
                        <span class="text-10-regular text-settings-text-muted">
                          {new Date(run.created).toLocaleString()}
                          {run.model ? ` · ${run.model.providerID}/${run.model.id}` : ""}
                        </span>
                      </div>
                      <div class="flex flex-wrap items-center gap-2">
                        <SettingsBadge
                          size="sm"
                          variant={
                            run.outcome === "succeeded" ? "success" : run.outcome === "failed" ? "error" : "outline"
                          }
                        >
                          {run.outcome ?? "running"}
                        </SettingsBadge>
                        <Show when={run.idle}>
                          {(idle) => (
                            <span class="text-10-regular text-settings-text-muted">
                              {Math.max(0, Math.round((Number(idle()) - Number(run.created)) / 1000))}s
                            </span>
                          )}
                        </Show>
                        <span class="text-10-regular text-settings-text-muted">
                          {tokenTotal(run.tokens).toLocaleString()} tokens · ${run.cost.toFixed(4)}
                        </span>
                      </div>
                    </div>
                  )}
                </For>
              </div>
            </Show>
          </SettingsDialog>
        )}
      </Show>
    </div>
  )
}

function tokenTotal(tokens: unknown) {
  if (!tokens || typeof tokens !== "object") return 0
  return Object.values(tokens).reduce((sum, value) => sum + (typeof value === "number" ? value : 0), 0)
}
