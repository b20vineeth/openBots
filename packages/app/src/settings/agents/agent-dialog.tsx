import { For, Show, createMemo, createSignal, type Component } from "solid-js"
import { SettingsButton, SettingsIconButton } from "@/settings/components/SettingsButton"
import { SettingsDialog } from "@/settings/components/SettingsDialog"
import { SettingsIcon } from "@/settings/components/SettingsIcon"
import { SettingsTextInput, SettingsTextarea } from "@/settings/components/SettingsInput"
import { SettingsSelect } from "@/settings/components/SettingsSelect"
import { SettingsSwitch } from "@/settings/components/SettingsSwitch"
import type { AgentDraft, AgentRow, AgentSave, AgentScope } from "./agent-types"

type Rule = { action: string; resource: string; effect: "allow" | "deny" | "ask" }
type Tab = "general" | "model" | "instructions" | "tools" | "skills" | "permissions" | "delegation" | "execution"

const tabs: ReadonlyArray<{ id: Tab; label: string }> = [
  { id: "general", label: "General" },
  { id: "model", label: "AI Model" },
  { id: "instructions", label: "Instructions" },
  { id: "tools", label: "Tools" },
  { id: "skills", label: "Skills" },
  { id: "permissions", label: "Permissions" },
  { id: "delegation", label: "Delegation" },
  { id: "execution", label: "Execution" },
]

const builtinIDs = [
  "build",
  "general",
  "explore",
  "compaction",
  "title",
  "summary",
  "coding",
  "testing",
  "code-review",
  "debugging",
  "security",
  "devops",
  "database",
  "browser-automation",
  "document-excel",
  "business-analyst",
  "research",
  "verification",
  "orchestrator",
]

/**
 * The create, edit, and duplicate form, split into the sections Agent Management exposes.
 * Only fields the runtime reads are offered; provider API keys stay in the environment profile.
 */
export const AgentDialog: Component<{
  kind: "create" | "edit" | "copy"
  source?: AgentRow
  taken: ReadonlyArray<string>
  busy: boolean
  error?: string
  onClose: () => void
  onSave: (input: AgentSave) => void
}> = (props) => {
  const [tab, setTab] = createSignal<Tab>("general")
  const [id, setID] = createSignal(
    props.kind === "edit"
      ? String(props.source?.id ?? "")
      : props.kind === "copy"
        ? `${props.source?.id ?? "agent"}-copy`
        : "",
  )
  const [scope, setScope] = createSignal<AgentScope>(props.source?.origin.scope ?? "global")
  const [icon, setIcon] = createSignal(props.source?.icon ?? "")
  const [description, setDescription] = createSignal(props.source?.description ?? "")
  const [role, setRole] = createSignal<AgentDraft["mode"]>(props.source?.mode ?? "primary")
  const [capabilities, setCapabilities] = createSignal((props.source?.capabilities ?? []).join(", "))
  const [tools, setTools] = createSignal((props.source?.tools ?? []).join(", "))
  const [skills, setSkills] = createSignal((props.source?.skills ?? []).join(", "))
  const [instructions, setInstructions] = createSignal(props.source?.system ?? "")
  const [steps, setSteps] = createSignal(props.source?.steps ? String(props.source.steps) : "")
  const [routingMode, setRoutingMode] = createSignal<NonNullable<AgentDraft["routing"]>["mode"]>(
    props.source?.routing?.mode ?? (props.source?.model ? "fixed" : "automatic"),
  )
  const [provider, setProvider] = createSignal(props.source?.routing?.preferred?.providerID ?? props.source?.model?.providerID ?? "")
  const [model, setModel] = createSignal(props.source?.routing?.preferred?.id ?? props.source?.model?.id ?? "")
  const [allowProviders, setAllowProviders] = createSignal((props.source?.routing?.allowProviders ?? []).join(", "))
  const [denyProviders, setDenyProviders] = createSignal((props.source?.routing?.denyProviders ?? []).join(", "))
  const [requireInput, setRequireInput] = createSignal((props.source?.routing?.requireInput ?? []).join(", "))
  const [requireTools, setRequireTools] = createSignal(props.source?.routing?.requireTools === true)
  const [minContext, setMinContext] = createSignal(props.source?.routing?.minContext ? String(props.source.routing.minContext) : "")
  const [maxCost, setMaxCost] = createSignal(
    props.source?.routing?.maxInputCostPerMillionTokens ? String(props.source.routing.maxInputCostPerMillionTokens) : "",
  )
  const [permissions, setPermissions] = createSignal<Rule[]>((props.source?.permissions ?? []).map((rule) => ({ ...rule })))
  const [permissionMode, setPermissionMode] = createSignal<"read-only" | "ask" | "policy" | "custom">(
    (props.source?.permissions ?? []).length > 0 ? "custom" : "policy",
  )
  const [delegationDepth, setDelegationDepth] = createSignal(
    props.source?.delegation?.maxDepth ? String(props.source.delegation.maxDepth) : "",
  )
  const [delegationAllow, setDelegationAllow] = createSignal((props.source?.delegation?.allow ?? []).join(", "))
  const [delegationAuto, setDelegationAuto] = createSignal(props.source?.delegation?.auto === true)
  const [discarding, setDiscarding] = createSignal(false)

  const draft = createMemo<AgentDraft>(() => ({
    mode: role(),
    ...(description().trim() ? { description: description().trim() } : {}),
    ...(instructions().trim() ? { system: instructions().trim() } : {}),
    ...(steps().trim() ? { steps: Number(steps()) } : {}),
    ...(icon().trim() ? { icon: icon().trim() } : {}),
    ...(split(capabilities()).length ? { capabilities: split(capabilities()) } : {}),
    ...(split(tools()).length ? { tools: split(tools()) } : {}),
    ...(split(skills()).length ? { skills: split(skills()) } : {}),
    routing: {
      mode: routingMode(),
      ...(provider().trim() && model().trim() ? { preferred: { providerID: provider().trim(), id: model().trim() } } : {}),
      ...(split(allowProviders()).length ? { allowProviders: split(allowProviders()) } : {}),
      ...(split(denyProviders()).length ? { denyProviders: split(denyProviders()) } : {}),
      ...(split(requireInput()).length ? { requireInput: split(requireInput()) } : {}),
      ...(requireTools() ? { requireTools: true } : {}),
      ...(minContext().trim() ? { minContext: Number(minContext()) } : {}),
      ...(maxCost().trim() ? { maxInputCostPerMillionTokens: Number(maxCost()) } : {}),
    },
    ...(permissions().length ? { permissions: permissions() } : {}),
    ...(delegationDepth().trim() || split(delegationAllow()).length || delegationAuto()
      ? {
          delegation: {
            ...(delegationDepth().trim() ? { maxDepth: Number(delegationDepth()) } : {}),
            ...(split(delegationAllow()).length ? { allow: split(delegationAllow()) } : {}),
            ...(delegationAuto() ? { auto: true } : {}),
          },
        }
      : {}),
  }))

  const payload = () => JSON.stringify({ id: id().trim(), scope: scope(), draft: draft() })
  const initial = payload()
  const dirty = () => payload() !== initial

  const validation = createMemo(() => {
    const value = id().trim()
    if (!value) return "Enter an agent name."
    if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(value))
      return "Use lowercase letters, numbers, and single hyphens, for example release-reviewer."
    if (value.length > 64) return "Agent names are at most 64 characters."
    if (props.kind !== "edit" && builtinIDs.includes(value)) return `${value} is a built-in agent.`
    if (value !== String(props.source?.id ?? "") && props.taken.includes(value))
      return `An agent named ${value} already exists.`
    if ((routingMode() === "preferred" || routingMode() === "fixed") && !(provider().trim() && model().trim()))
      return "Choose a preferred provider and model for this routing mode."
    if (steps().trim() && (!Number.isInteger(Number(steps())) || Number(steps()) < 1))
      return "Maximum steps must be a positive whole number."
    if (minContext().trim() && (!Number.isInteger(Number(minContext())) || Number(minContext()) < 1))
      return "Minimum context must be a positive whole number."
    if (delegationDepth().trim() && (!Number.isInteger(Number(delegationDepth())) || Number(delegationDepth()) < 1))
      return "Delegation depth must be a positive whole number."
    if (maxCost().trim() && !(Number(maxCost()) >= 0)) return "Maximum input cost must be a non-negative number."
    return undefined
  })

  const close = () => {
    if (dirty()) {
      setDiscarding(true)
      return
    }
    props.onClose()
  }

  const submit = () => {
    if (validation()) return
    props.onSave({
      id: id().trim(),
      scope: scope(),
      draft: draft(),
      ...(props.kind === "edit" && props.source?.revision ? { revision: props.source.revision } : {}),
    })
  }

  const updateRule = (index: number, patch: Partial<Rule>) =>
    setPermissions((rules) => rules.map((rule, position) => (position === index ? { ...rule, ...patch } : rule)))

  const applyMode = (value: "read-only" | "ask" | "policy" | "custom") => {
    setPermissionMode(value)
    if (value === "read-only")
      setPermissions([
        { action: "*", resource: "*", effect: "deny" },
        { action: "read", resource: "*", effect: "allow" },
        { action: "grep", resource: "*", effect: "allow" },
        { action: "glob", resource: "*", effect: "allow" },
        { action: "webfetch", resource: "*", effect: "allow" },
        { action: "websearch", resource: "*", effect: "allow" },
        { action: "subagent", resource: "*", effect: "deny" },
      ])
    if (value === "ask")
      setPermissions([
        { action: "*", resource: "*", effect: "deny" },
        { action: "read", resource: "*", effect: "allow" },
        { action: "grep", resource: "*", effect: "allow" },
        { action: "glob", resource: "*", effect: "allow" },
        { action: "edit", resource: "*", effect: "ask" },
        { action: "write", resource: "*", effect: "ask" },
        { action: "shell", resource: "*", effect: "ask" },
      ])
    if (value === "policy") setPermissions([])
  }

  return (
    <>
      <SettingsDialog
        open
        maxWidth="xl"
        onClose={close}
        title={props.kind === "edit" ? "Edit agent" : props.kind === "copy" ? "Duplicate agent" : "New agent"}
        description="Agents combine routing, instructions, tools, permissions, and delegation. Credentials are never stored here."
        footer={
          <>
            <SettingsButton variant="ghost" disabled={props.busy} onClick={close}>
              Cancel
            </SettingsButton>
            <SettingsButton variant="primary" loading={props.busy} disabled={!!validation()} onClick={submit}>
              {props.kind === "edit" ? "Save changes" : "Create agent"}
            </SettingsButton>
          </>
        }
      >
        <div class="flex max-h-[65vh] flex-col gap-5 overflow-y-auto pr-1">
          <Show when={props.error}>
            {(message) => (
              <p role="alert" class="text-11-regular text-settings-state-error break-words">
                {message()}
              </p>
            )}
          </Show>

          <div class="flex flex-wrap gap-1" role="tablist">
            <For each={tabs}>
              {(item) => (
                <SettingsButton
                  size="sm"
                  variant={tab() === item.id ? "secondary" : "ghost"}
                  onClick={() => setTab(item.id)}
                >
                  {item.label}
                </SettingsButton>
              )}
            </For>
          </div>

          <Show when={tab() === "general"}>
            <section class="flex flex-col gap-3">
              <label class="flex flex-col gap-1.5">
                <span class="text-11-regular text-settings-text-secondary">Name</span>
                <SettingsTextInput
                  value={id()}
                  disabled={props.kind === "edit"}
                  placeholder="release-reviewer"
                  onInput={(event) => setID(event.currentTarget.value)}
                />
                <span class="text-10-regular text-settings-text-muted">
                  Stable id used by sessions and task history. It cannot change after creation.
                </span>
              </label>
              <label class="flex flex-col gap-1.5">
                <span class="text-11-regular text-settings-text-secondary">Description</span>
                <SettingsTextInput
                  value={description()}
                  placeholder="When this agent should be used"
                  onInput={(event) => setDescription(event.currentTarget.value)}
                />
              </label>
              <div class="grid gap-3 sm:grid-cols-3">
                <label class="flex flex-col gap-1.5">
                  <span class="text-11-regular text-settings-text-secondary">Icon</span>
                  <SettingsTextInput
                    value={icon()}
                    placeholder="workspace"
                    onInput={(event) => setIcon(event.currentTarget.value)}
                  />
                </label>
                <label class="flex flex-col gap-1.5">
                  <span class="text-11-regular text-settings-text-secondary">Role</span>
                  <SettingsSelect
                    options={[
                      { value: "primary", label: "Primary" },
                      { value: "subagent", label: "Subagent" },
                      { value: "all", label: "Primary and subagent" },
                    ]}
                    current={role()}
                    onSelect={(value) => setRole(value as AgentDraft["mode"])}
                  />
                </label>
                <label class="flex flex-col gap-1.5">
                  <span class="text-11-regular text-settings-text-secondary">Configuration scope</span>
                  <SettingsSelect
                    options={[
                      { value: "global", label: "Global" },
                      { value: "project", label: "This project" },
                    ]}
                    current={scope()}
                    disabled={props.kind === "edit"}
                    onSelect={(value) => setScope(value as AgentScope)}
                  />
                </label>
              </div>
              <label class="flex flex-col gap-1.5">
                <span class="text-11-regular text-settings-text-secondary">Capabilities</span>
                <SettingsTextInput
                  value={capabilities()}
                  placeholder="feature implementation, refactoring, REST API development"
                  onInput={(event) => setCapabilities(event.currentTarget.value)}
                />
                <span class="text-10-regular text-settings-text-muted">
                  Task categories used to explain and rank automatic agent selection.
                </span>
              </label>
            </section>
          </Show>

          <Show when={tab() === "model"}>
            <section class="flex flex-col gap-3">
              <label class="flex flex-col gap-1.5">
                <span class="text-11-regular text-settings-text-secondary">Routing mode</span>
                <SettingsSelect
                  options={[
                    { value: "automatic", label: "Automatic", description: "Rank every eligible model" },
                    { value: "preferred", label: "Preferred with fallback", description: "Use this model when eligible" },
                    { value: "fixed", label: "Fixed provider and model", description: "Never substitute another model" },
                  ]}
                  current={routingMode()}
                  onSelect={(value) => setRoutingMode(value as NonNullable<AgentDraft["routing"]>["mode"])}
                />
              </label>
              <Show when={routingMode() !== "automatic"}>
                <div class="grid gap-3 sm:grid-cols-2">
                  <label class="flex flex-col gap-1.5">
                    <span class="text-11-regular text-settings-text-secondary">Preferred provider id</span>
                    <SettingsTextInput
                      value={provider()}
                      placeholder="anthropic"
                      onInput={(event) => setProvider(event.currentTarget.value)}
                    />
                  </label>
                  <label class="flex flex-col gap-1.5">
                    <span class="text-11-regular text-settings-text-secondary">Preferred model id</span>
                    <SettingsTextInput
                      value={model()}
                      placeholder="claude-sonnet-4-5"
                      onInput={(event) => setModel(event.currentTarget.value)}
                    />
                  </label>
                </div>
              </Show>
              <div class="grid gap-3 sm:grid-cols-2">
                <label class="flex flex-col gap-1.5">
                  <span class="text-11-regular text-settings-text-secondary">Allowed providers</span>
                  <SettingsTextInput
                    value={allowProviders()}
                    placeholder="openai, anthropic"
                    onInput={(event) => setAllowProviders(event.currentTarget.value)}
                  />
                </label>
                <label class="flex flex-col gap-1.5">
                  <span class="text-11-regular text-settings-text-secondary">Denied providers</span>
                  <SettingsTextInput
                    value={denyProviders()}
                    placeholder="openrouter"
                    onInput={(event) => setDenyProviders(event.currentTarget.value)}
                  />
                </label>
              </div>
              <div class="flex items-center justify-between gap-3">
                <div class="flex flex-col">
                  <span class="text-11-regular text-settings-text-secondary">Require tool calling</span>
                  <span class="text-10-regular text-settings-text-muted">Only models that advertise tools are eligible.</span>
                </div>
                <SettingsSwitch checked={requireTools()} onChange={setRequireTools} label="Require tool calling" />
              </div>
              <div class="grid gap-3 sm:grid-cols-3">
                <label class="flex flex-col gap-1.5">
                  <span class="text-11-regular text-settings-text-secondary">Required input</span>
                  <SettingsTextInput
                    value={requireInput()}
                    placeholder="image, pdf"
                    onInput={(event) => setRequireInput(event.currentTarget.value)}
                  />
                </label>
                <label class="flex flex-col gap-1.5">
                  <span class="text-11-regular text-settings-text-secondary">Minimum context</span>
                  <SettingsTextInput
                    inputmode="numeric"
                    value={minContext()}
                    placeholder="128000"
                    onInput={(event) => setMinContext(event.currentTarget.value)}
                  />
                </label>
                <label class="flex flex-col gap-1.5">
                  <span class="text-11-regular text-settings-text-secondary">Max input cost / MTok</span>
                  <SettingsTextInput
                    inputmode="decimal"
                    value={maxCost()}
                    placeholder="3"
                    onInput={(event) => setMaxCost(event.currentTarget.value)}
                  />
                </label>
              </div>
            </section>
          </Show>

          <Show when={tab() === "instructions"}>
            <section class="flex flex-col gap-3">
              <label class="flex flex-col gap-1.5">
                <span class="text-11-regular text-settings-text-secondary">System instructions</span>
                <SettingsTextarea
                  value={instructions()}
                  rows={12}
                  placeholder="How this agent should behave"
                  onInput={(event) => setInstructions(event.currentTarget.value)}
                />
                <span class="text-10-regular text-settings-text-muted">
                  Leave empty to inherit the built-in instructions when this agent overrides a built-in.
                </span>
              </label>
            </section>
          </Show>

          <Show when={tab() === "tools"}>
            <section class="flex flex-col gap-3">
              <label class="flex flex-col gap-1.5">
                <span class="text-11-regular text-settings-text-secondary">Recommended tools</span>
                <SettingsTextInput
                  value={tools()}
                  placeholder="read, edit, grep, shell, subagent"
                  onInput={(event) => setTools(event.currentTarget.value)}
                />
                <span class="text-10-regular text-settings-text-muted">
                  Recommendations guide the agent but grant nothing. Availability comes from the tool registry, MCP and
                  UTCP integrations, and the project's permission rules.
                </span>
              </label>
            </section>
          </Show>

          <Show when={tab() === "skills"}>
            <section class="flex flex-col gap-3">
              <label class="flex flex-col gap-1.5">
                <span class="text-11-regular text-settings-text-secondary">Recommended skills</span>
                <SettingsTextInput
                  value={skills()}
                  placeholder="unit-tests, app-e2e-tests"
                  onInput={(event) => setSkills(event.currentTarget.value)}
                />
                <span class="text-10-regular text-settings-text-muted">
                  Skills resolve through the existing skill registry. Missing skills are reported, not installed.
                </span>
              </label>
            </section>
          </Show>

          <Show when={tab() === "permissions"}>
            <section class="flex flex-col gap-3">
              <div class="flex flex-col gap-1">
                <h3 class="text-13-medium">Permission mode</h3>
                <span class="text-10-regular text-settings-text-muted">
                  Rules are evaluated after project policy, so a deny rule always wins. A configured mode never overrides
                  platform security restrictions. API keys stay in the environment profile.
                </span>
              </div>
              <div class="grid gap-3 sm:max-w-64">
                <SettingsSelect
                  options={[
                    { value: "read-only", label: "Read-only" },
                    { value: "ask", label: "Ask before changes" },
                    { value: "policy", label: "Allow within project policy" },
                    { value: "custom", label: "Custom" },
                  ]}
                  current={permissionMode()}
                  onSelect={(value) => applyMode(value as "read-only" | "ask" | "policy" | "custom")}
                />
              </div>
              <div class="flex items-center justify-between gap-3">
                <span class="text-11-regular text-settings-text-secondary">Rules saved with this agent</span>
                <SettingsButton
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setPermissionMode("custom")
                    setPermissions((rules) => [...rules, { action: "read", resource: "*", effect: "ask" }])
                  }}
                >
                  Add rule
                </SettingsButton>
              </div>
              <Show
                when={permissions().length > 0}
                fallback={<p class="text-11-regular text-settings-text-muted">This agent inherits the project permission rules.</p>}
              >
                <div class="flex flex-col gap-2">
                  <For each={permissions()}>
                    {(rule, index) => (
                      <div class="flex flex-wrap items-center gap-2">
                        <div class="w-36">
                          <SettingsTextInput
                            value={rule.action}
                            placeholder="read"
                            onInput={(event) => updateRule(index(), { action: event.currentTarget.value })}
                          />
                        </div>
                        <div class="min-w-40 flex-1">
                          <SettingsTextInput
                            value={rule.resource}
                            placeholder="src/**"
                            onInput={(event) => updateRule(index(), { resource: event.currentTarget.value })}
                          />
                        </div>
                        <div class="w-28">
                          <SettingsSelect
                            options={[
                              { value: "allow", label: "Allow" },
                              { value: "ask", label: "Ask" },
                              { value: "deny", label: "Deny" },
                            ]}
                            current={rule.effect}
                            onSelect={(value) => updateRule(index(), { effect: value as Rule["effect"] })}
                          />
                        </div>
                        <SettingsIconButton
                          label="Remove rule"
                          size="sm"
                          variant="ghost"
                          onClick={() => setPermissions((rules) => rules.filter((_, position) => position !== index()))}
                        >
                          <SettingsIcon name="outline-trash" size="small" />
                        </SettingsIconButton>
                      </div>
                    )}
                  </For>
                </div>
              </Show>
            </section>
          </Show>

          <Show when={tab() === "delegation"}>
            <section class="flex flex-col gap-3">
              <label class="flex flex-col gap-1.5 sm:max-w-52">
                <span class="text-11-regular text-settings-text-secondary">Maximum delegation depth</span>
                <SettingsTextInput
                  inputmode="numeric"
                  value={delegationDepth()}
                  placeholder="1"
                  onInput={(event) => setDelegationDepth(event.currentTarget.value)}
                />
                <span class="text-10-regular text-settings-text-muted">
                  This can only narrow the runtime's experimental.subagent_depth setting.
                </span>
              </label>
              <label class="flex flex-col gap-1.5">
                <span class="text-11-regular text-settings-text-secondary">Allowed agents</span>
                <SettingsTextInput
                  value={delegationAllow()}
                  placeholder="testing, code-review, debugging"
                  onInput={(event) => setDelegationAllow(event.currentTarget.value)}
                />
                <span class="text-10-regular text-settings-text-muted">
                  An empty list forbids delegation. Leave the field empty only when this agent should not delegate.
                </span>
              </label>
              <div class="flex items-center justify-between gap-3">
                <div class="flex flex-col">
                  <span class="text-11-regular text-settings-text-secondary">Allow automatic target selection</span>
                  <span class="text-10-regular text-settings-text-muted">
                    Capability matching chooses a specialist when the caller asks for "auto".
                  </span>
                </div>
                <SettingsSwitch
                  checked={delegationAuto()}
                  onChange={setDelegationAuto}
                  label="Allow automatic target selection"
                />
              </div>
            </section>
          </Show>

          <Show when={tab() === "execution"}>
            <section class="flex flex-col gap-3">
              <label class="flex flex-col gap-1.5 sm:max-w-52">
                <span class="text-11-regular text-settings-text-secondary">Maximum steps</span>
                <SettingsTextInput
                  inputmode="numeric"
                  value={steps()}
                  placeholder="Default"
                  onInput={(event) => setSteps(event.currentTarget.value)}
                />
                <span class="text-10-regular text-settings-text-muted">
                  Leave empty to use the project default. Timeouts, concurrency, and token budgets are configured per
                  project, not per agent.
                </span>
              </label>
            </section>
          </Show>

          <Show when={validation()}>
            {(message) => <p class="text-11-regular text-settings-state-warning break-words">{message()}</p>}
          </Show>
        </div>
      </SettingsDialog>

      <SettingsDialog
        open={discarding()}
        maxWidth="sm"
        onClose={() => setDiscarding(false)}
        title="Discard changes?"
        description="This agent has unsaved changes."
        footer={
          <>
            <SettingsButton variant="ghost" onClick={() => setDiscarding(false)}>
              Keep editing
            </SettingsButton>
            <SettingsButton
              variant="danger"
              onClick={() => {
                setDiscarding(false)
                props.onClose()
              }}
            >
              Discard
            </SettingsButton>
          </>
        }
      >
        <p class="text-11-regular text-settings-text-muted">Closing now loses everything entered in this form.</p>
      </SettingsDialog>
    </>
  )
}

function split(value: string) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
}
