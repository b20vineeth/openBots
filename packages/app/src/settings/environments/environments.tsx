import { Option, Schema } from "effect"
import type { EnvironmentEntry } from "@openbots/client/promise"
import { Environment } from "@openbots/schema/environment"
import { ProjectV2ID } from "@openbots/schema/project-v2-id"
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  on,
  onCleanup,
  onMount,
  Show,
  type Component,
} from "solid-js"
import { createStore, reconcile } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { formatServerError } from "@/runtime/server/errors"
import { showToast } from "@/shell/notifications/toast"
import { SettingsButton, SettingsIconButton } from "../components/SettingsButton"
import { SettingsDialog } from "../components/SettingsDialog"
import { SettingsIcon } from "../components/SettingsIcon"
import { SettingsTextarea, SettingsTextInput } from "../components/SettingsInput"
import { SettingsSelect } from "../components/SettingsSelect"
import { useSettingsSurface } from "../surface"
import { EnvironmentDetails } from "./environment-details"
import { mask, secret, typeLabelKeys } from "./environment-format"
import "./environments.css"

type Draft = {
  mode: "add" | "edit"
  id?: string
  key: string
  type: Environment.VariableType
  value: string
  description: string
  scope: Environment.Scope
  profile: string
  integration: string
  projectID: string
  configuredSecret: boolean
  replaceSecret: boolean
}

const initialDraft = (): Draft => ({
  mode: "add",
  key: "",
  type: "text",
  value: "",
  description: "",
  scope: "global",
  profile: "default",
  integration: "",
  projectID: "",
  configuredSecret: false,
  replaceSecret: false,
})

const keyPattern = /^[A-Za-z_][A-Za-z0-9_]*$/
const profilePattern = /^[A-Za-z0-9][A-Za-z0-9_-]*$/
const integrationPattern = /^[A-Za-z0-9][A-Za-z0-9_-]*$/
const bannerKey = "openbots.environments.banner-dismissed"
const json = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown))

export const SettingsEnvironments: Component = () => {
  const language = useLanguage()
  const sdk = useServerSDK()
  const surface = useSettingsSurface()
  // The route owns the selection, so refreshing or reopening the app restores the same details.
  const selectedID = () => surface.view().variable
  const [detailRevision, setDetailRevision] = createSignal(0)
  const openDetails = (entry: EnvironmentEntry) => surface.variable(entry.id)
  const closeDetails = () => surface.variable(undefined)

  const [items, setItems] = createSignal<ReadonlyArray<EnvironmentEntry>>([])
  const [total, setTotal] = createSignal(0)
  const [pageNumber, setPageNumber] = createSignal(1)
  const [pageSize, setPageSize] = createSignal(10)
  const [search, setSearch] = createSignal("")
  const [typeFilter, setTypeFilter] = createSignal<Environment.VariableType | "all">("all")
  const [variableFilter, setVariableFilter] = createSignal<Environment.VariableFilter>("all")
  const [environmentFilter, setEnvironmentFilter] = createSignal<string>("all")
  const [environments, setEnvironments] = createSignal<ReadonlyArray<string>>([])
  const [integrations, setIntegrations] = createSignal<ReadonlyArray<string>>([])
  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal<string>()
  const [selected, setSelected] = createSignal<ReadonlySet<string>>(new Set<string>())
  const [projects, setProjects] = createSignal<ReadonlyArray<{ id: string; name: string }>>([])
  const [bannerVisible, setBannerVisible] = createSignal(
    typeof localStorage !== "object" || localStorage.getItem(bannerKey) !== "1",
  )

  const [editorOpen, setEditorOpen] = createSignal(false)
  const [draft, setDraft] = createStore<Draft>(initialDraft())
  const [errors, setErrors] = createSignal<Record<string, string | undefined>>({})
  const [formError, setFormError] = createSignal<string>()
  const [saving, setSaving] = createSignal(false)

  const [deleteTarget, setDeleteTarget] = createSignal<EnvironmentEntry>()
  const [deleting, setDeleting] = createSignal(false)
  const [revealTarget, setRevealTarget] = createSignal<EnvironmentEntry>()
  const [revealing, setRevealing] = createSignal(false)
  const [revealed, setRevealed] = createSignal<{ id: string; value: string }>()

  const [defaultsOpen, setDefaultsOpen] = createSignal(false)
  const [defaultsProjectID, setDefaultsProjectID] = createSignal("")
  const [defaultsEnvironment, setDefaultsEnvironment] = createSignal("")
  const [defaultsIntegrations, setDefaultsIntegrations] = createSignal<Record<string, string>>({})
  const [defaultsSaving, setDefaultsSaving] = createSignal(false)
  const [defaultsError, setDefaultsError] = createSignal<string>()

  let searchTimer: number | undefined
  let revealTimer: number | undefined

  const totalPages = createMemo(() => Math.max(1, Math.ceil(total() / pageSize())))
  const pageSizeOptions = [10, 25, 50, 100].map((value) => ({ value, label: language.t("settings.environments.page.size", { count: value }) }))
  const typeOptions = () => [
    { value: "all" as const, label: language.t("settings.environments.allTypes") },
    ...Object.entries(typeLabelKeys).map(([value, label]) => ({
      value: value as Environment.VariableType,
      label: language.t(label),
    })),
  ]
  const variableOptions = () => [
    { value: "all" as const, label: language.t("settings.environments.filter.all") },
    { value: "secret" as const, label: language.t("settings.environments.filter.secret") },
    { value: "nonsecret" as const, label: language.t("settings.environments.filter.nonsecret") },
    { value: "global" as const, label: language.t("settings.environments.filter.global") },
    { value: "project" as const, label: language.t("settings.environments.filter.project") },
  ]
  const scopeOptions = [
    { value: "global" as const, label: language.t("settings.environments.scope.global") },
    { value: "project" as const, label: language.t("settings.environments.scope.project") },
  ]
  const environmentOptions = () => environments().map((environment) => ({ value: environment, label: environment }))
  const environmentFilterOptions = () => [
    { value: "all", label: language.t("settings.environments.allEnvironments") },
    ...environmentOptions(),
  ]

  const load = async () => {
    setLoading(true)
    setError(undefined)
    hideRevealed()
    try {
      const selectedType = typeFilter()
      const result = await sdk.api.environment.list({
        search: search().trim() || undefined,
        type: selectedType === "all" ? undefined : selectedType,
        filter: variableFilter(),
        profile: environmentFilter() === "all" ? undefined : environmentFilter(),
        page: String(pageNumber()),
        pageSize: String(pageSize()),
      })
      setItems(result.items)
      setTotal(result.total)
      setSelected(new Set<string>())
      const last = Math.max(1, Math.ceil(result.total / result.pageSize))
      if (pageNumber() > last) setPageNumber(last)
    } catch (cause) {
      setError(formatServerError(cause, language.t, language.t("settings.environments.loadFailed")))
    } finally {
      setLoading(false)
    }
  }

  const loadProjects = () => {
    void sdk.api.project.projectV2
      .list()
      .then((items) => setProjects(items.map((item) => ({ id: item.id, name: item.name }))))
      .catch(() => undefined)
  }

  const loadOptions = async () => {
    try {
      const options = await sdk.api.environment.options({})
      setEnvironments(options.environments)
      setIntegrations(options.integrations)
    } catch {
      // Options only drive filters and defaults; the table itself still loads.
    }
  }

  onMount(() => {
    loadProjects()
    void loadOptions()
    void load()
    window.addEventListener("blur", hideRevealed)
    document.addEventListener("visibilitychange", hideWhenHidden)
    onCleanup(() => {
      window.removeEventListener("blur", hideRevealed)
      document.removeEventListener("visibilitychange", hideWhenHidden)
      window.clearTimeout(searchTimer)
      window.clearTimeout(revealTimer)
    })
  })

  createEffect(
    on(
      [typeFilter, variableFilter, environmentFilter, pageSize],
      () => {
        if (pageNumber() !== 1) setPageNumber(1)
        else void load()
      },
      { defer: true },
    ),
  )

  createEffect(on(pageNumber, () => void load(), { defer: true }))

  createEffect(
    on(
      search,
      () => {
        window.clearTimeout(searchTimer)
        searchTimer = window.setTimeout(() => {
          if (pageNumber() !== 1) setPageNumber(1)
          else void load()
        }, 180)
      },
      { defer: true },
    ),
  )

  const hideWhenHidden = () => {
    if (document.hidden) hideRevealed()
  }

  function hideRevealed() {
    window.clearTimeout(revealTimer)
    setRevealed(undefined)
  }

  const dismissBanner = () => {
    setBannerVisible(false)
    if (typeof localStorage === "object") localStorage.setItem(bannerKey, "1")
  }

  const openAdd = () => {
    setDraft(reconcile(initialDraft()))
    setErrors({})
    setFormError(undefined)
    setEditorOpen(true)
  }

  const openEdit = (entry: EnvironmentEntry) => {
    setDraft(
      reconcile({
        mode: "edit",
        id: entry.id,
        key: entry.key,
        type: entry.type,
        value: entry.isSecret ? "" : (entry.value ?? ""),
        description: entry.description ?? "",
        scope: entry.scope,
        profile: entry.profile,
        integration: entry.integration ?? "",
        projectID: entry.projectID ?? "",
        configuredSecret: entry.isSecret,
        replaceSecret: false,
      }),
    )
    setErrors({})
    setFormError(undefined)
    setEditorOpen(true)
  }

  const closeEditor = () => {
    if (saving()) return
    setEditorOpen(false)
  }

  const needsValue = () => draft.mode === "add" || !draft.configuredSecret || draft.replaceSecret

  const validateDraft = () => {
    const next: Record<string, string | undefined> = {}
    if (!keyPattern.test(draft.key) || draft.key.length > 128)
      next.key = language.t("settings.environments.editor.keyInvalid")
    if (!profilePattern.test(draft.profile) || draft.profile.length > 64)
      next.profile = language.t("settings.environments.editor.profileInvalid")
    if (draft.integration && (!integrationPattern.test(draft.integration) || draft.integration.length > 64))
      next.integration = language.t("settings.environments.editor.integrationInvalid")
    if (draft.scope === "project" && !draft.projectID)
      next.projectID = language.t("settings.environments.editor.projectRequired")
    if (needsValue()) {
      if (!draft.value) next.value = language.t("settings.environments.editor.valueRequired")
      else if (draft.type === "json" && Option.isNone(json(draft.value)))
        next.value = language.t("settings.environments.editor.valueInvalidJson")
      else if (draft.type === "boolean" && draft.value !== "true" && draft.value !== "false")
        next.value = language.t("settings.environments.editor.valueInvalidBoolean")
      else if (draft.type === "number" && (!Number.isFinite(Number(draft.value)) || draft.value.trim() === ""))
        next.value = language.t("settings.environments.editor.valueInvalidNumber")
    }
    setErrors(next)
    return Object.keys(next).length === 0
  }

  const save = async () => {
    if (!validateDraft()) return
    setSaving(true)
    setFormError(undefined)
    const projectID = draft.scope === "project" ? ProjectV2ID.ascending(draft.projectID) : undefined
    const description = draft.description.trim() || undefined
    try {
      const saved =
        draft.mode === "add"
          ? await sdk.api.environment.create({
              key: draft.key,
              type: draft.type,
              value: draft.value,
              description,
              scope: draft.scope,
              projectID,
              profile: draft.profile,
              integration: draft.integration.trim() || undefined,
            })
          : await sdk.api.environment.update({
              variableID: draft.id!,
              ...(needsValue() ? { value: draft.value } : {}),
              description: description ?? null,
              scope: draft.scope,
              projectID: projectID ?? null,
              profile: draft.profile,
              integration: draft.integration.trim() || null,
            })
      setEditorOpen(false)
      hideRevealed()
      await load()
      await loadOptions()
      // A new variable opens its own details; an edited one refreshes the screen already open.
      if (draft.mode === "add") openDetails(saved)
      else setDetailRevision((value) => value + 1)
      showToast({
        variant: "success",
        title: language.t(
          draft.mode === "add"
            ? "settings.environments.editor.savedCreated"
            : "settings.environments.editor.savedUpdated",
        ),
      })
    } catch (cause) {
      setFormError(
        formatServerError(cause, language.t, language.t("settings.environments.editor.failed")),
      )
    } finally {
      setSaving(false)
    }
  }

  const confirmDelete = async () => {
    const target = deleteTarget()
    if (!target) return
    setDeleting(true)
    try {
      await sdk.api.environment.remove({ variableID: target.id })
      setDeleteTarget(undefined)
      if (revealed()?.id === target.id) hideRevealed()
      // The open details screen no longer exists, so return to the list instead of showing a missing row.
      if (selectedID() === target.id) closeDetails()
      await load()
      setDetailRevision((value) => value + 1)
      showToast({ variant: "success", title: language.t("settings.environments.delete.done") })
    } catch (cause) {
      showToast({
        title: language.t("settings.environments.delete.failed"),
        description: formatServerError(cause, language.t),
      })
    } finally {
      setDeleting(false)
    }
  }

  const reveal = async () => {
    const target = revealTarget()
    if (!target) return
    setRevealing(true)
    try {
      const result = await sdk.api.environment.reveal({ variableID: target.id })
      setRevealTarget(undefined)
      setRevealed({ id: target.id, value: result.value })
      window.clearTimeout(revealTimer)
      revealTimer = window.setTimeout(() => setRevealed(undefined), 10_000)
    } catch (cause) {
      setRevealTarget(undefined)
      showToast({
        title: language.t("settings.environments.reveal.failed"),
        description: formatServerError(cause, language.t),
      })
    } finally {
      setRevealing(false)
    }
  }

  const openDefaults = () => {
    setDefaultsOpen(true)
    setDefaultsProjectID("")
    setDefaultsError(undefined)
    void loadDefaults("")
  }

  const loadDefaults = async (projectID: string) => {
    try {
      const [current, options] = await Promise.all([
        sdk.api.environment.defaults({ projectID: projectID ? ProjectV2ID.ascending(projectID) : undefined }),
        sdk.api.environment.options({ projectID: projectID ? ProjectV2ID.ascending(projectID) : undefined }),
      ])
      setEnvironments(options.environments)
      setIntegrations(options.integrations)
      setDefaultsEnvironment(current.environment ?? "")
      setDefaultsIntegrations(Object.fromEntries(current.integrations.map((item) => [item.integration, item.environment])))
    } catch (cause) {
      setDefaultsError(formatServerError(cause, language.t, language.t("settings.environments.defaults.failed")))
    }
  }

  const saveDefaults = async () => {
    setDefaultsSaving(true)
    setDefaultsError(undefined)
    try {
      await sdk.api.environment.setDefaults({
        projectID: defaultsProjectID() ? ProjectV2ID.ascending(defaultsProjectID()) : undefined,
        environment: defaultsEnvironment() || null,
        integrations: Object.fromEntries(
          integrations().map((integration) => [integration, defaultsIntegrations()[integration] || null]),
        ),
      })
      setDefaultsOpen(false)
      showToast({ variant: "success", title: language.t("settings.environments.defaults.saved") })
    } catch (cause) {
      setDefaultsError(formatServerError(cause, language.t, language.t("settings.environments.defaults.failed")))
    } finally {
      setDefaultsSaving(false)
    }
  }

  const visible = (entry: EnvironmentEntry) => revealed()?.id === entry.id
  const selectedAll = () => items().length > 0 && items().every((item) => selected().has(item.id))
  const toggleAll = () =>
    setSelected(() => (selectedAll() ? new Set<string>() : new Set(items().map((item) => item.id))))
  const toggleSelected = (id: string) =>
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const updated = (time: number) => {
    const seconds = Math.round((time - Date.now()) / 1000)
    const formatter = new Intl.RelativeTimeFormat(language.intl(), { numeric: "auto" })
    if (Math.abs(seconds) < 60) return formatter.format(seconds, "second")
    const minutes = Math.round(seconds / 60)
    if (Math.abs(minutes) < 60) return formatter.format(minutes, "minute")
    const hours = Math.round(minutes / 60)
    if (Math.abs(hours) < 24) return formatter.format(hours, "hour")
    const days = Math.round(hours / 24)
    if (Math.abs(days) < 30) return formatter.format(days, "day")
    return new Intl.DateTimeFormat(language.intl(), { dateStyle: "medium" }).format(new Date(time))
  }

  return (
    <>
      <Show when={selectedID()}>
        {(variableID) => (
          <EnvironmentDetails
            variableID={variableID()}
            revision={detailRevision()}
            initial={items().find((item) => item.id === variableID())}
            revealed={revealed()?.id === variableID() ? revealed()!.value : undefined}
            projectName={(projectID) => projects().find((project) => project.id === projectID)?.name}
            onReveal={(entry) => setRevealTarget(entry)}
            onHide={hideRevealed}
            onBack={closeDetails}
            onEdit={openEdit}
            onDelete={(entry) => setDeleteTarget(entry)}
          />
        )}
      </Show>

      <Show when={!selectedID()}>
      <div class="settings-tab-header settings-environments-header">
        <div class="settings-tab-header-row">
          <div class="settings-environments-heading">
            <SettingsIcon name="lock" size="large" class="settings-environments-heading-icon" />
            <div class="settings-environments-heading-copy">
              <h2 class="settings-tab-title">{language.t("settings.environments.title")}</h2>
              <span class="settings-tab-subtitle">{language.t("settings.environments.description")}</span>
            </div>
          </div>
        </div>
      </div>

      <div class="settings-tab-body settings-environments">
        <Show when={bannerVisible()}>
          <section class="settings-environments-banner">
            <div class="settings-environments-banner-icon">
              <SettingsIcon name="lock" size="large" />
            </div>
            <div class="settings-environments-banner-copy">
              <h3>{language.t("settings.environments.banner.title")}</h3>
              <p>{language.t("settings.environments.banner.description")}</p>
            </div>
            <SettingsIconButton
              label={language.t("settings.environments.banner.dismiss")}
              variant="ghost"
              size="sm"
              onClick={dismissBanner}
            >
              <SettingsIcon name="close" size="small" />
            </SettingsIconButton>
          </section>
        </Show>

        <div class="settings-environments-toolbar">
          <div class="settings-environments-search">
            <SettingsIcon name="magnifying-glass" size="small" class="settings-environments-search-icon" />
            <SettingsTextInput
              value={search()}
              placeholder={language.t("settings.environments.search")}
              aria-label={language.t("settings.environments.search")}
              onInput={(event) => setSearch(event.currentTarget.value)}
            />
          </div>
          <SettingsSelect<Environment.VariableType | "all">
            class="settings-environments-filter"
            options={typeOptions()}
            current={typeFilter()}
            onSelect={(value) => setTypeFilter(value)}
            aria-label={language.t("settings.environments.allTypes")}
          />
          <SettingsSelect<Environment.VariableFilter>
            class="settings-environments-filter"
            options={variableOptions()}
            current={variableFilter()}
            onSelect={(value) => setVariableFilter(value)}
            aria-label={language.t("settings.environments.allVariables")}
          />
          <SettingsSelect<string>
            class="settings-environments-filter"
            options={environmentFilterOptions()}
            current={environmentFilter()}
            onSelect={(value) => setEnvironmentFilter(value)}
            aria-label={language.t("settings.environments.allEnvironments")}
          />
          <SettingsButton type="button" variant="secondary" onClick={openDefaults}>
            <SettingsIcon name="sliders" size="small" />
            {language.t("settings.environments.defaults.button")}
          </SettingsButton>
          <SettingsButton type="button" variant="primary" onClick={openAdd}>
            <SettingsIcon name="plus" size="small" />
            {language.t("settings.environments.add")}
          </SettingsButton>
        </div>

        <Show when={error()}>
          <div class="settings-environments-state settings-environments-state--error">
            <SettingsIcon name="circle-exclamation" />
            <div>
              <strong>{language.t("settings.environments.loadFailed")}</strong>
              <p>{error()}</p>
            </div>
            <SettingsButton type="button" variant="secondary" onClick={() => void load()}>
              {language.t("settings.environments.retry")}
            </SettingsButton>
          </div>
        </Show>

        <Show when={!error()}>
          <div class="settings-environments-table-card">
            <div class="settings-environments-table-scroll">
              <table class="settings-environments-table">
                <thead>
                  <tr>
                    <th class="settings-environments-check">
                      <input
                        type="checkbox"
                        aria-label={language.t("settings.environments.table.select", { key: "all" })}
                        checked={selectedAll()}
                        disabled={items().length === 0}
                        onChange={toggleAll}
                      />
                    </th>
                    <th>{language.t("settings.environments.table.key")}</th>
                    <th>{language.t("settings.environments.table.type")}</th>
                    <th>{language.t("settings.environments.table.value")}</th>
                    <th>{language.t("settings.environments.table.description")}</th>
                    <th>{language.t("settings.environments.table.updated")}</th>
                    <th class="settings-environments-actions-heading">
                      {language.t("settings.environments.table.actions")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <For each={items()}>
                    {(entry) => (
                      <tr
                        class="settings-environments-row"
                        data-component="environment-row"
                        data-environment={entry.id}
                        onClick={(event) => {
                          if (event.target instanceof Element && event.target.closest("input, button, a")) return
                          openDetails(entry)
                        }}
                      >
                        <td class="settings-environments-check">
                          <input
                            type="checkbox"
                            aria-label={language.t("settings.environments.table.select", { key: entry.key })}
                            checked={selected().has(entry.id)}
                            onChange={() => toggleSelected(entry.id)}
                          />
                        </td>
                        <td class="settings-environments-key">
                          <button
                            type="button"
                            class="settings-environments-key-link"
                            aria-label={language.t("settings.environments.row.open", { key: entry.key })}
                            onClick={() => openDetails(entry)}
                          >
                            {entry.integration ? `${entry.profile}.${entry.integration}.${entry.key}` : entry.key}
                          </button>
                        </td>
                        <td>
                          <span class={`settings-environments-type settings-environments-type--${entry.type}`}>
                            {language.t(typeLabelKeys[entry.type])}
                          </span>
                        </td>
                        <td class="settings-environments-value">
                          <Show
                            when={entry.isSecret}
                            fallback={
                              <span class="settings-environments-value-text">
                                {entry.value || language.t("settings.environments.noValue")}
                              </span>
                            }
                          >
                            <span class="settings-environments-value-text">
                              {visible(entry) ? revealed()!.value : mask}
                            </span>
                            <SettingsIconButton
                              label={language.t(
                                visible(entry)
                                  ? "settings.environments.action.hide"
                                  : "settings.environments.action.reveal",
                                { key: entry.key },
                              )}
                              variant="ghost"
                              size="sm"
                              onClick={() => (visible(entry) ? hideRevealed() : setRevealTarget(entry))}
                            >
                              <SettingsIcon name={visible(entry) ? "close" : "eye"} size="small" />
                            </SettingsIconButton>
                          </Show>
                        </td>
                        <td class="settings-environments-description">
                          {entry.description || language.t("settings.environments.noDescription")}
                        </td>
                        <td class="settings-environments-updated">{updated(entry.time.updated)}</td>
                        <td class="settings-environments-actions">
                          <SettingsIconButton
                            label={language.t("settings.environments.action.edit", { key: entry.key })}
                            variant="ghost"
                            size="sm"
                            onClick={() => openEdit(entry)}
                          >
                            <SettingsIcon name="edit" size="small" />
                          </SettingsIconButton>
                          <SettingsIconButton
                            label={language.t("settings.environments.action.delete", { key: entry.key })}
                            variant="ghost"
                            size="sm"
                            class="settings-environments-delete"
                            onClick={() => setDeleteTarget(entry)}
                          >
                            <SettingsIcon name="trash" size="small" />
                          </SettingsIconButton>
                        </td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </div>

            <Show when={loading()}>
              <div class="settings-environments-state">
                <SettingsIcon name="outline-rotate-clockwise" class="settings-environments-spin" />
                <span>{language.t("settings.environments.loading")}</span>
              </div>
            </Show>

            <Show when={!loading() && items().length === 0}>
              <div class="settings-environments-state settings-environments-state--empty">
                <SettingsIcon name="lock" size="large" />
                <div>
                  <strong>{language.t("settings.environments.empty.title")}</strong>
                  <p>{language.t("settings.environments.empty.description")}</p>
                </div>
                <SettingsButton type="button" variant="primary" onClick={openAdd}>
                  <SettingsIcon name="plus" size="small" />
                  {language.t("settings.environments.add")}
                </SettingsButton>
              </div>
            </Show>

            <div class="settings-environments-pagination">
              <span>
                {language.t(
                  total() === 1 ? "settings.environments.countOne" : "settings.environments.count",
                  { count: total() },
                )}
              </span>
              <div class="settings-environments-pagination-controls">
                <SettingsIconButton
                  label={language.t("settings.environments.page.previous")}
                  variant="ghost"
                  size="sm"
                  disabled={pageNumber() <= 1 || loading()}
                  onClick={() => setPageNumber((page) => Math.max(1, page - 1))}
                >
                  <SettingsIcon name="outline-arrow-left" size="small" />
                </SettingsIconButton>
                <span class="settings-environments-page-number">{pageNumber()}</span>
                <SettingsIconButton
                  label={language.t("settings.environments.page.next")}
                  variant="ghost"
                  size="sm"
                  disabled={pageNumber() >= totalPages() || loading()}
                  onClick={() => setPageNumber((page) => Math.min(totalPages(), page + 1))}
                >
                  <SettingsIcon name="outline-arrow-right" size="small" />
                </SettingsIconButton>
                <SettingsSelect<number>
                  class="settings-environments-page-size"
                  options={pageSizeOptions}
                  current={pageSize()}
                  onSelect={(value) => setPageSize(value)}
                  aria-label={language.t("settings.environments.page.size", { count: pageSize() })}
                />
              </div>
            </div>
          </div>
        </Show>
      </div>
      </Show>

      <SettingsDialog
        open={editorOpen()}
        onClose={closeEditor}
        title={language.t(
          draft.mode === "add"
            ? "settings.environments.editor.addTitle"
            : "settings.environments.editor.editTitle",
        )}
        description={language.t(
          draft.mode === "add"
            ? "settings.environments.editor.addDescription"
            : "settings.environments.editor.editDescription",
        )}
        maxWidth="md"
        footer={
          <div class="settings-environments-dialog-footer">
            <SettingsButton type="button" variant="secondary" disabled={saving()} onClick={closeEditor}>
              {language.t("settings.environments.editor.cancel")}
            </SettingsButton>
            <SettingsButton type="button" variant="primary" loading={saving()} onClick={() => void save()}>
              {language.t("settings.environments.editor.save")}
            </SettingsButton>
          </div>
        }
      >
        <div class="settings-environments-form">
          <label class="settings-environments-field">
            <span>{language.t("settings.environments.editor.key")}</span>
            <SettingsTextInput
              value={draft.key}
              disabled={draft.mode === "edit"}
              error={!!errors().key}
              placeholder="JIRA_API_TOKEN"
              onInput={(event) => {
                setDraft("key", event.currentTarget.value)
                setErrors({ ...errors(), key: undefined })
              }}
            />
            <Show when={errors().key}>
              <small class="settings-environments-field-error">{errors().key}</small>
            </Show>
          </label>

          <label class="settings-environments-field">
            <span>{language.t("settings.environments.editor.type")}</span>
            <SettingsSelect<Environment.VariableType>
              options={Object.entries(typeLabelKeys).map(([value, label]) => ({
                value: value as Environment.VariableType,
                label: language.t(label),
              }))}
              current={draft.type}
              disabled={draft.mode === "edit"}
              onSelect={(value) => {
                setDraft("type", value)
                setDraft("replaceSecret", secret(value))
                setErrors({ ...errors(), value: undefined })
              }}
            />
          </label>

          <div class="settings-environments-field settings-environments-field--wide">
            <span>{language.t("settings.environments.editor.value")}</span>
            <Show
              when={!draft.configuredSecret || draft.replaceSecret}
              fallback={
                <div class="settings-environments-configured-secret">
                  <span>
                    <SettingsIcon name="check" size="small" />
                    {language.t("settings.environments.editor.configuredSecret")}
                  </span>
                  <SettingsButton type="button" variant="secondary" size="sm" onClick={() => setDraft("replaceSecret", true)}>
                    {language.t("settings.environments.editor.replaceSecret")}
                  </SettingsButton>
                </div>
              }
            >
              <Show
                when={draft.type === "json"}
                fallback={
                  <SettingsTextInput
                    type={secret(draft.type) ? "password" : "text"}
                    value={draft.value}
                    error={!!errors().value}
                    autocomplete="off"
                    spellcheck={false}
                    onInput={(event) => {
                      setDraft("value", event.currentTarget.value)
                      setErrors({ ...errors(), value: undefined })
                    }}
                  />
                }
              >
                <SettingsTextarea
                  value={draft.value}
                  error={!!errors().value}
                  spellcheck={false}
                  onInput={(event) => {
                    setDraft("value", event.currentTarget.value)
                    setErrors({ ...errors(), value: undefined })
                  }}
                />
              </Show>
            </Show>
            <Show when={draft.configuredSecret && !draft.replaceSecret}>
              <small class="settings-environments-field-hint">
                {language.t("settings.environments.editor.secretPreserved")}
              </small>
            </Show>
            <Show when={errors().value}>
              <small class="settings-environments-field-error">{errors().value}</small>
            </Show>
          </div>

          <label class="settings-environments-field settings-environments-field--wide">
            <span>{language.t("settings.environments.editor.description")}</span>
            <SettingsTextInput
              value={draft.description}
              placeholder={language.t("settings.environments.editor.description")}
              onInput={(event) => setDraft("description", event.currentTarget.value)}
            />
          </label>

          <label class="settings-environments-field">
            <span>{language.t("settings.environments.editor.scope")}</span>
            <SettingsSelect<Environment.Scope>
              options={scopeOptions}
              current={draft.scope}
              onSelect={(value) => {
                setDraft("scope", value)
                setErrors({ ...errors(), projectID: undefined })
              }}
            />
          </label>

          <Show when={draft.scope === "project"}>
            <label class="settings-environments-field">
              <span>{language.t("settings.environments.editor.project")}</span>
              <Show
                when={projects().length > 0}
                fallback={<small class="settings-environments-field-hint">{language.t("settings.environments.editor.noProjects")}</small>}
              >
                <SettingsSelect<string>
                  options={projects().map((project) => ({ value: project.id, label: project.name }))}
                  current={draft.projectID || undefined}
                  placeholder={language.t("settings.environments.project.none")}
                  onSelect={(value) => {
                    setDraft("projectID", value)
                    setErrors({ ...errors(), projectID: undefined })
                  }}
                />
              </Show>
              <Show when={errors().projectID}>
                <small class="settings-environments-field-error">{errors().projectID}</small>
              </Show>
            </label>
          </Show>

          <label class="settings-environments-field">
            <span>{language.t("settings.environments.editor.profile")}</span>
            <SettingsTextInput
              value={draft.profile}
              error={!!errors().profile}
              placeholder="Alpha"
              onInput={(event) => {
                setDraft("profile", event.currentTarget.value)
                setErrors({ ...errors(), profile: undefined })
              }}
            />
            <Show when={errors().profile}>
              <small class="settings-environments-field-error">{errors().profile}</small>
            </Show>
          </label>

          <label class="settings-environments-field">
            <span>{language.t("settings.environments.editor.integration")}</span>
            <SettingsTextInput
              value={draft.integration}
              error={!!errors().integration}
              placeholder="kibana"
              onInput={(event) => {
                setDraft("integration", event.currentTarget.value)
                setErrors({ ...errors(), integration: undefined })
              }}
            />
            <Show when={errors().integration}>
              <small class="settings-environments-field-error">{errors().integration}</small>
            </Show>
            <small class="settings-environments-field-hint">
              {language.t("settings.environments.editor.integrationHint")}
            </small>
          </label>

          <Show when={formError()}>
            <div class="settings-environments-form-error">
              <SettingsIcon name="circle-exclamation" size="small" />
              <span>{formError()}</span>
            </div>
          </Show>
        </div>
      </SettingsDialog>

      <SettingsDialog
        open={defaultsOpen()}
        onClose={() => (defaultsSaving() ? undefined : setDefaultsOpen(false))}
        title={language.t("settings.environments.defaults.title")}
        description={language.t("settings.environments.defaults.description")}
        maxWidth="md"
        footer={
          <div class="settings-environments-dialog-footer">
            <SettingsButton type="button" variant="secondary" disabled={defaultsSaving()} onClick={() => setDefaultsOpen(false)}>
              {language.t("settings.environments.editor.cancel")}
            </SettingsButton>
            <SettingsButton type="button" variant="primary" loading={defaultsSaving()} onClick={() => void saveDefaults()}>
              {language.t("settings.environments.defaults.save")}
            </SettingsButton>
          </div>
        }
      >
        <div class="settings-environments-form">
          <label class="settings-environments-field settings-environments-field--wide">
            <span>{language.t("settings.environments.defaults.project")}</span>
            <SettingsSelect<string>
              options={[
                { value: "", label: language.t("settings.environments.defaults.global") },
                ...projects().map((project) => ({ value: project.id, label: project.name })),
              ]}
              current={defaultsProjectID()}
              onSelect={(value) => {
                setDefaultsProjectID(value)
                void loadDefaults(value)
              }}
            />
          </label>

          <label class="settings-environments-field settings-environments-field--wide">
            <span>{language.t("settings.environments.defaults.defaultEnvironment")}</span>
            <Show
              when={environments().length > 0}
              fallback={
                <small class="settings-environments-field-hint">
                  {language.t("settings.environments.defaults.noEnvironments")}
                </small>
              }
            >
              <SettingsSelect<string>
                options={[
                  { value: "", label: language.t("settings.environments.defaults.none") },
                  ...environmentOptions(),
                ]}
                current={defaultsEnvironment()}
                onSelect={(value) => setDefaultsEnvironment(value)}
              />
            </Show>
          </label>

          <div class="settings-environments-field settings-environments-field--wide">
            <span>{language.t("settings.environments.defaults.integrationDefaults")}</span>
            <Show
              when={integrations().length > 0}
              fallback={
                <small class="settings-environments-field-hint">
                  {language.t("settings.environments.defaults.noIntegrations")}
                </small>
              }
            >
              <div class="settings-environments-defaults-list">
                <For each={integrations()}>
                  {(integration) => (
                    <div class="settings-environments-default-row">
                      <span>{integration}</span>
                      <SettingsSelect<string>
                        options={[
                          { value: "", label: language.t("settings.environments.defaults.none") },
                          ...environmentOptions(),
                        ]}
                        current={defaultsIntegrations()[integration] ?? ""}
                        onSelect={(value) =>
                          setDefaultsIntegrations({ ...defaultsIntegrations(), [integration]: value })
                        }
                        aria-label={language.t("settings.environments.defaults.integrationDefault", { integration })}
                      />
                    </div>
                  )}
                </For>
              </div>
            </Show>
          </div>

          <Show when={defaultsError()}>
            <div class="settings-environments-form-error">
              <SettingsIcon name="circle-exclamation" size="small" />
              <span>{defaultsError()}</span>
            </div>
          </Show>
        </div>
      </SettingsDialog>

      <SettingsDialog
        open={!!deleteTarget()}
        onClose={() => (deleting() ? undefined : setDeleteTarget(undefined))}
        title={language.t("settings.environments.delete.title", { key: deleteTarget()?.key ?? "" })}
        description={language.t("settings.environments.delete.description")}
        maxWidth="sm"
        footer={
          <div class="settings-environments-dialog-footer">
            <SettingsButton type="button" variant="secondary" disabled={deleting()} onClick={() => setDeleteTarget(undefined)}>
              {language.t("settings.environments.delete.cancel")}
            </SettingsButton>
            <SettingsButton type="button" variant="danger" loading={deleting()} onClick={() => void confirmDelete()}>
              {language.t("settings.environments.delete.confirm")}
            </SettingsButton>
          </div>
        }
      >
        <div class="settings-environments-confirm">
          <SettingsIcon name="trash" size="large" />
          <p>{language.t("settings.environments.delete.description")}</p>
        </div>
      </SettingsDialog>

      <SettingsDialog
        open={!!revealTarget()}
        onClose={() => (revealing() ? undefined : setRevealTarget(undefined))}
        title={language.t("settings.environments.reveal.title", { key: revealTarget()?.key ?? "" })}
        description={language.t("settings.environments.reveal.description")}
        maxWidth="sm"
        footer={
          <div class="settings-environments-dialog-footer">
            <SettingsButton type="button" variant="secondary" disabled={revealing()} onClick={() => setRevealTarget(undefined)}>
              {language.t("settings.environments.reveal.cancel")}
            </SettingsButton>
            <SettingsButton type="button" variant="primary" loading={revealing()} onClick={() => void reveal()}>
              {language.t("settings.environments.reveal.confirm")}
            </SettingsButton>
          </div>
        }
      >
        <div class="settings-environments-confirm">
          <SettingsIcon name="eye" size="large" />
          <p>{language.t("settings.environments.reveal.description")}</p>
        </div>
      </SettingsDialog>
    </>
  )
}
