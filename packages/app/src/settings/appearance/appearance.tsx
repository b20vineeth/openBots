import { Component, createMemo } from "solid-js"
import { TextInput } from "@openbots/ui/text-input"
import { useLanguage } from "@/runtime/i18n/language"
import { SettingsIcon, SettingsSelect } from "@/settings/components"
import { SettingsList } from "@/settings/list"
import { SettingsRow } from "@/settings/row"
import { createAppearanceSettingsController, type AppearanceSettingsController } from "@/settings/general/controllers"
import "@/settings/settings.css"

const fontSettings = {
  ui: {
    action: "settings-ui-font",
    title: "settings.general.row.uiFont.title",
    description: "settings.general.row.uiFont.description",
    font: "ui",
    input: "setUI",
  },
  code: {
    action: "settings-code-font",
    title: "settings.general.row.font.title",
    description: "settings.general.row.font.description",
    font: "code",
    input: "setCode",
  },
  terminal: {
    action: "settings-terminal-font",
    title: "settings.general.row.terminalFont.title",
    description: "settings.general.row.terminalFont.description",
    font: "terminal",
    input: "setTerminal",
  },
} as const

const FontSetting: Component<{
  kind: "ui" | "code" | "terminal"
  fonts: AppearanceSettingsController["fonts"]
}> = (props) => {
  const language = useLanguage()
  const config = () => fontSettings[props.kind]
  return (
    <SettingsRow
      title={language.t(config().title)}
      description={language.t(config().description)}
    >
      <div class="settings-appearance-font-control">
        <span
          class="settings-appearance-font-preview"
          style={{ "font-family": props.fonts[config().font]().family }}
          aria-hidden="true"
        >
          Aa
        </span>
        <TextInput
          data-action={config().action}
          type="text"
          appearance="base"
          value={props.fonts[config().font]().value}
          onInput={(event) => props.fonts[config().input](event.currentTarget.value)}
          placeholder={props.fonts[config().font]().placeholder}
          spellcheck={false}
          autocorrect="off"
          autocomplete="off"
          autocapitalize="off"
          aria-label={language.t(config().title)}
          style={{ "font-family": props.fonts[config().font]().family }}
        />
      </div>
    </SettingsRow>
  )
}

export const SettingsAppearance: Component = () => {
  const language = useLanguage()
  const appearance = createAppearanceSettingsController()

  const activeModeLabel = createMemo(() => {
    const scheme = appearance.scheme.current()
    if (scheme === "light") return "Light"
    if (scheme === "dark") return "Dark"
    return "System"
  })

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <div class="settings-general-heading">
            <div class="settings-general-title-row">
              <h2 class="settings-tab-title">{language.t("settings.general.section.appearance")}</h2>
              <div class="settings-appearance-header-status">
                <span class="settings-appearance-status-dot" aria-hidden="true" />
                <span>Theme: {activeModeLabel()} (Active)</span>
              </div>
            </div>
            <span class="settings-general-subtitle">{language.t("settings.appearance.description")}</span>
          </div>
        </div>
      </div>

      <div class="settings-tab-body settings-tab-body--sectioned">
        <div class="settings-appearance-sections">
          {/* Section 1: Interface Theme */}
          <section class="settings-section settings-appearance-group">
            <div class="settings-appearance-section-header">
              <h3 class="settings-appearance-section-label">Interface Theme</h3>
              <span class="settings-appearance-section-meta">workbench.colorTheme</span>
            </div>

            <div class="settings-theme-cards-container">
              <div class="settings-theme-cards-grid" data-action="settings-color-scheme">
                {/* System Default */}
                <button
                  type="button"
                  class="settings-theme-card"
                  data-scheme="system"
                  data-selected={appearance.scheme.current() === "system" ? "true" : undefined}
                  aria-pressed={appearance.scheme.current() === "system"}
                  onClick={() => appearance.scheme.select("system")}
                >
                  <div class="settings-theme-card-preview settings-theme-card-preview--system" aria-hidden="true">
                    <div class="settings-theme-mini-titlebar">
                      <div class="settings-theme-mini-dots">
                        <span /><span />
                      </div>
                      <span class="settings-theme-mini-tag">Auto</span>
                    </div>
                    <div class="settings-theme-mini-body">
                      <div class="settings-theme-mini-sidebar" />
                      <div class="settings-theme-mini-content" />
                    </div>
                    <div class="settings-theme-mini-footer">
                      <div class="settings-theme-mini-line" />
                      <div class="settings-theme-mini-accent" />
                    </div>
                  </div>
                  <div class="settings-theme-card-caption">
                    <div class="settings-theme-card-text">
                      <span class="settings-theme-card-title">{language.t("theme.scheme.system")}</span>
                      <span class="settings-theme-card-desc">Matches OS state</span>
                    </div>
                    {appearance.scheme.current() === "system" && (
                      <span class="settings-theme-check-badge" aria-hidden="true">
                        <SettingsIcon name="check" size="small" />
                      </span>
                    )}
                  </div>
                </button>

                {/* Dark Studio */}
                <button
                  type="button"
                  class="settings-theme-card"
                  data-scheme="dark"
                  data-selected={appearance.scheme.current() === "dark" ? "true" : undefined}
                  aria-pressed={appearance.scheme.current() === "dark"}
                  onClick={() => appearance.scheme.select("dark")}
                >
                  <div class="settings-theme-card-preview settings-theme-card-preview--dark" aria-hidden="true">
                    <div class="settings-theme-mini-titlebar">
                      <div class="settings-theme-mini-dots">
                        <span /><span />
                      </div>
                      <span class="settings-theme-mini-tag">#101118</span>
                    </div>
                    <div class="settings-theme-mini-body">
                      <div class="settings-theme-mini-sidebar" />
                      <div class="settings-theme-mini-content" />
                    </div>
                    <div class="settings-theme-mini-footer">
                      <div class="settings-theme-mini-line" />
                      <div class="settings-theme-mini-accent" />
                    </div>
                  </div>
                  <div class="settings-theme-card-caption">
                    <div class="settings-theme-card-text">
                      <span class="settings-theme-card-title">Dark Studio</span>
                      <span class="settings-theme-card-desc">Deep navy contrast</span>
                    </div>
                    {appearance.scheme.current() === "dark" && (
                      <span class="settings-theme-check-badge" aria-hidden="true">
                        <SettingsIcon name="check" size="small" />
                      </span>
                    )}
                  </div>
                </button>

                {/* Pure Light */}
                <button
                  type="button"
                  class="settings-theme-card"
                  data-scheme="light"
                  data-selected={appearance.scheme.current() === "light" ? "true" : undefined}
                  aria-pressed={appearance.scheme.current() === "light"}
                  onClick={() => appearance.scheme.select("light")}
                >
                  <div class="settings-theme-card-preview settings-theme-card-preview--light" aria-hidden="true">
                    <div class="settings-theme-mini-titlebar">
                      <div class="settings-theme-mini-dots">
                        <span /><span />
                      </div>
                      <span class="settings-theme-mini-tag">#FFFFFF</span>
                    </div>
                    <div class="settings-theme-mini-body">
                      <div class="settings-theme-mini-sidebar" />
                      <div class="settings-theme-mini-content" />
                    </div>
                    <div class="settings-theme-mini-footer">
                      <div class="settings-theme-mini-line" />
                      <div class="settings-theme-mini-accent" />
                    </div>
                  </div>
                  <div class="settings-theme-card-caption">
                    <div class="settings-theme-card-text">
                      <span class="settings-theme-card-title">Pure Light</span>
                      <span class="settings-theme-card-desc">Clean daylight clarity</span>
                    </div>
                    {appearance.scheme.current() === "light" && (
                      <span class="settings-theme-check-badge" aria-hidden="true">
                        <SettingsIcon name="check" size="small" />
                      </span>
                    )}
                  </div>
                </button>
              </div>

              {/* Theme Family Select */}
              <div class="settings-appearance-family-row">
                <SettingsRow
                  title={language.t("settings.general.row.theme.title")}
                  description={language.t("settings.general.row.theme.description")}
                >
                  <SettingsSelect
                    data-action="settings-theme"
                    options={appearance.theme.options()}
                    current={appearance.theme.current()}
                    placement="bottom-end"
                    gutter={6}
                    value={(theme) => theme.id}
                    label={(theme) => theme.name}
                    onSelect={appearance.theme.select}
                  />
                </SettingsRow>
              </div>
            </div>
          </section>

          {/* Section 2: Editor & Code Typography */}
          <section class="settings-section settings-appearance-group">
            <div class="settings-appearance-section-header">
              <h3 class="settings-appearance-section-label">Editor &amp; Code Typography</h3>
              <span class="settings-appearance-section-meta">editor.fontFamily</span>
            </div>
            <SettingsList>
              <FontSetting kind="code" fonts={appearance.fonts} />
              <FontSetting kind="ui" fonts={appearance.fonts} />
              <FontSetting kind="terminal" fonts={appearance.fonts} />
            </SettingsList>
          </section>

          {/* Section 3: Syntax Highlighting & Code Preview */}
          <section class="settings-section settings-appearance-group">
            <div class="settings-appearance-section-header">
              <h3 class="settings-appearance-section-label">Syntax Highlighting &amp; Code Specimen</h3>
              <span class="settings-appearance-section-meta">editor.preview</span>
            </div>
            <div class="settings-code-preview-card" aria-hidden="true" tabIndex={-1}>
              <div class="settings-code-preview-header">
                <div class="settings-code-preview-dots">
                  <span class="dot-close" />
                  <span class="dot-min" />
                  <span class="dot-max" />
                </div>
                <span class="settings-code-preview-filename">
                  <SettingsIcon name="code-slash" size="small" />
                  orchestrator.agent.ts
                </span>
                <span class="settings-code-preview-meta">TypeScript • UTF-8</span>
              </div>
              <div
                class="settings-code-preview-body"
                style={{ "font-family": appearance.fonts.code().family }}
              >
                <div class="code-line"><span class="line-num">1</span><span class="code-text"><span class="syn-kw">import</span> &#123; <span class="syn-type">AgentPipeline</span>, <span class="syn-type">McpContext</span> &#125; <span class="syn-kw">from</span> <span class="syn-str">"@openbots/runtime"</span>;</span></div>
                <div class="code-line"><span class="line-num">2</span><span class="code-text" /></div>
                <div class="code-line"><span class="line-num">3</span><span class="code-text"><span class="syn-cmt">// Orchestrates parallel reasoning execution</span></span></div>
                <div class="code-line"><span class="line-num">4</span><span class="code-text"><span class="syn-kw">export async function</span> <span class="syn-fn">runOrchestration</span>(ctx: <span class="syn-type">McpContext</span>): <span class="syn-type">Promise</span>&lt;<span class="syn-type">void</span>&gt; &#123;</span></div>
                <div class="code-line"><span class="line-num">5</span><span class="code-text">&nbsp;&nbsp;<span class="syn-kw">const</span> pipeline = <span class="syn-kw">new</span> <span class="syn-type">AgentPipeline</span>(ctx.session);</span></div>
                <div class="code-line"><span class="line-num">6</span><span class="code-text">&nbsp;&nbsp;<span class="syn-kw">const</span> tools = <span class="syn-kw">await</span> pipeline.resolveRegisteredTools();</span></div>
                <div class="code-line"><span class="line-num">7</span><span class="code-text">&nbsp;&nbsp;<span class="syn-kw">if</span> (tools.length === <span class="syn-num">0</span> || ctx.aborted) &#123;</span></div>
                <div class="code-line"><span class="line-num">8</span><span class="code-text">&nbsp;&nbsp;&nbsp;&nbsp;<span class="syn-type">console</span>.<span class="syn-fn">warn</span>(<span class="syn-str">"Fallback to local heuristic engine"</span>);</span></div>
                <div class="code-line"><span class="line-num">9</span><span class="code-text">&nbsp;&nbsp;&nbsp;&nbsp;<span class="syn-kw">return</span> pipeline.executeOfflineHeuristic();</span></div>
                <div class="code-line"><span class="line-num">10</span><span class="code-text">&nbsp;&nbsp;&#125;</span></div>
                <div class="code-line"><span class="line-num">11</span><span class="code-text">&#125;</span></div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </>
  )
}
