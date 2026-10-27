import { For, Show, createMemo, createUniqueId } from "solid-js"
import { createStore } from "solid-js/store"
import { Collapsible } from "@openbots/ui/collapsible"
import { Icon } from "@openbots/ui/icon"
import { IconButton } from "@openbots/ui/icon-button"
import { Switch } from "@openbots/ui/switch"
import { Tooltip } from "@openbots/ui/tooltip"
import {
  timelineCategories,
  timelinePreset,
  timelinePresets,
  type TimelineCategory,
  type TimelineDetail,
  type TimelinePlacement,
} from "@openbots/session-ui/timeline/detail"
import { useLanguage } from "@/runtime/i18n/language"
import "./timeline-detail.css"

// presets in order: [text-only (0), quiet (1), compact/balanced (2), detailed (3), everything (4)]
const presets = timelinePresets.toReversed()

export function TimelineDetailControl(props: { value: TimelineDetail; onChange: (value: TimelineDetail) => void }) {
  const language = useLanguage()
  const id = createUniqueId()

  const [visiblePlacements, setVisiblePlacements] = createStore<
    Partial<Record<TimelineCategory, Exclude<TimelinePlacement, "hidden">>>
  >({})

  // Persisted or current active preset
  const preset = createMemo(() => timelinePreset(props.value))

  // Slider position: 0 to 4 if matching a preset, or 2 (default balanced position) when custom
  const position = () => {
    const current = preset()
    return current ? presets.indexOf(current) : 2
  }

  // Label displayed next to description: "Minimal", "Balanced", "Detailed", or "Custom"
  const label = () => {
    const current = preset()
    if (!current) return language.t("settings.timeline.custom")

    const presetId = current.id as string
    if (presetId === "text-only" || presetId === "quiet") return "Minimal"
    if (presetId === "compact") return "Balanced"
    if (presetId === "everything" || presetId === "detailed") return "Detailed"
    return language.t(`settings.timeline.preset.${presetId}`)
  }

  // Active status for the three preset buttons
  const isMinimalActive = () => preset()?.id === "text-only" || preset()?.id === "quiet"
  const isBalancedActive = () => preset()?.id === "compact"
  const isDetailedActive = () => preset()?.id === "everything" || preset()?.id === "detailed"

  return (
    <div data-component="timeline-detail-control" class="timeline-detail-control">
      {/* Header Row */}
      <div class="timeline-detail-header">
        <div class="timeline-detail-header-left">
          <div data-slot="settings-row-icon" class="timeline-detail-icon">
            <Icon name="outline-dots" size="normal" />
          </div>
          <div data-slot="settings-row-copy" class="timeline-detail-copy">
            <label data-slot="settings-row-title" for={`${id}-slider`} class="timeline-detail-title">
              {language.t("settings.timeline.detail")}
            </label>
            <div id={`${id}-description`} data-slot="settings-row-description" class="timeline-detail-desc">
              {language.t("settings.timeline.description")}
            </div>
          </div>
        </div>
        <div class="timeline-engine-badge">
          <span class="timeline-engine-badge-dot" />
          <span>Snapshot Engine Active</span>
        </div>
      </div>

      {/* Preset Granularity & Slider Box */}
      <div class="timeline-detail-box">
        <div class="timeline-presets-group" role="group" aria-label="Preset Granularity Modes">
          {/* Minimal button (presets[0] -> quiet/text-only) */}
          <button
            type="button"
            class="timeline-preset-button"
            classList={{
              "timeline-preset-button--active": isMinimalActive(),
            }}
            aria-pressed={isMinimalActive()}
            onClick={() => props.onChange({ ...presets[0].value })}
          >
            <span class="timeline-preset-name">Minimal</span>
            <span class="timeline-preset-subtext">At milestone commits</span>
          </button>

          {/* Balanced button (presets[2] -> compact, default preset) */}
          <button
            type="button"
            class="timeline-preset-button"
            classList={{
              "timeline-preset-button--active": isBalancedActive(),
            }}
            aria-pressed={isBalancedActive()}
            onClick={() => props.onChange({ ...presets[2].value })}
          >
            <span class="timeline-preset-name timeline-preset-name--with-badge">
              Balanced
              <span class="timeline-preset-default-badge" title="Default Configuration">Default</span>
            </span>
            <span class="timeline-preset-subtext">Per completed tool & diff</span>
          </button>

          {/* Detailed button (presets[4] -> everything/detailed) */}
          <button
            type="button"
            class="timeline-preset-button"
            classList={{
              "timeline-preset-button--active": isDetailedActive(),
            }}
            aria-pressed={isDetailedActive()}
            onClick={() => props.onChange({ ...presets[presets.length - 1].value })}
          >
            <span class="timeline-preset-name">Detailed</span>
            <span class="timeline-preset-subtext">Every line edit & stdout</span>
          </button>
        </div>

        {/* Continuous Slider with Track Progress */}
        <div data-slot="timeline-detail-scale" class="timeline-scale">
          <div
            data-slot="timeline-detail-track"
            class="timeline-scale-track"
            aria-hidden="true"
            style={{ "--timeline-detail-progress": `${(position() / (presets.length - 1)) * 100}%` }}
          >
            <For each={presets}>
              {(_, index) => (
                <span
                  class="timeline-scale-tick"
                  data-selected={index() <= position() ? "" : undefined}
                  style={{ "inset-inline-start": `${(index() / (presets.length - 1)) * 100}%` }}
                />
              )}
            </For>
          </div>
          <input
            id={`${id}-slider`}
            data-action="settings-timeline-detail"
            type="range"
            min="0"
            max={presets.length - 1}
            step="1"
            value={position()}
            aria-valuetext={label()}
            aria-describedby={`${id}-description ${id}-preset-description`}
            class="timeline-slider-input"
            onInput={(event) => props.onChange({ ...presets[event.currentTarget.valueAsNumber].value })}
          />
        </div>

        {/* Description & info note */}
        <div class="timeline-info-row">
          <Icon name="info" size="small" class="timeline-info-icon" />
          <p id={`${id}-preset-description`} aria-live="polite" class="timeline-info-text">
            <strong class="timeline-info-label">
              {label()}:{" "}
            </strong>
            {preset()
              ? language.t(`settings.timeline.description.${preset()!.id}`)
              : language.t("settings.timeline.description.custom")}
          </p>
        </div>
      </div>

      {/* Advanced Parameters Accordion */}
      <Collapsible variant="ghost" data-slot="timeline-detail-advanced" defaultOpen={!preset()} class="timeline-advanced-collapsible">
        <Collapsible.Trigger class="timeline-advanced-trigger">
          <div class="timeline-advanced-trigger-label">
            <Icon name="sliders" size="small" class="timeline-advanced-icon" />
            <span>Advanced Checkpoint & Diff Engine Parameters</span>
          </div>
          <Collapsible.Arrow class="timeline-advanced-arrow" />
        </Collapsible.Trigger>
        <Collapsible.Content class="timeline-advanced-content">
          <div
            data-slot="timeline-detail-categories"
            class="timeline-categories"
            role="group"
            aria-label={language.t("settings.timeline.advanced.description")}
          >
            <div data-slot="timeline-detail-columns" class="timeline-category-columns">
              <span aria-hidden="true" />
              <span>{language.t("settings.timeline.group")}</span>
              <span>{language.t("settings.timeline.collapse")}</span>
            </div>
            <div data-slot="timeline-detail-list" class="timeline-category-list">
              <For each={timelineCategories}>
                {(category) => (
                  <div
                    data-slot="timeline-detail-category"
                    class="timeline-category-item"
                    data-hidden={props.value[category].placement === "hidden" ? "" : undefined}
                    role="group"
                    aria-labelledby={`${id}-${category}`}
                  >
                    <div data-slot="timeline-detail-activity" class="timeline-category-activity">
                      <Tooltip
                        placement="top"
                        value={language.t(
                          props.value[category].placement === "hidden"
                            ? "settings.timeline.visibility.show"
                            : "settings.timeline.visibility.hide",
                        )}
                      >
                        <IconButton
                          id={`${id}-${category}-visibility`}
                          type="button"
                          variant="ghost-muted"
                          icon={props.value[category].placement === "hidden" ? "eye-closed" : "eye"}
                          aria-label={language.t("settings.timeline.visibility.label", {
                            activity: language.t(`settings.timeline.category.${category}`),
                          })}
                          onClick={() => {
                            if (props.value[category].placement === "hidden") {
                              props.onChange({
                                ...props.value,
                                [category]: {
                                  ...props.value[category],
                                  placement: visiblePlacements[category] ?? "grouped",
                                },
                              })
                              return
                            }

                            setVisiblePlacements(category, props.value[category].placement as "separate" | "grouped")
                            props.onChange({
                              ...props.value,
                              [category]: {
                                ...props.value[category],
                                placement: "hidden",
                              },
                            })
                          }}
                        />
                      </Tooltip>
                      <label id={`${id}-${category}`} for={`${id}-${category}-grouped`}>
                        {language.t(`settings.timeline.category.${category}`)}
                      </label>
                    </div>

                    <div data-slot="timeline-detail-grouped" class="timeline-category-placement">
                      <Switch
                        id={`${id}-${category}-grouped`}
                        aria-label={language.t("settings.timeline.grouped.label", {
                          activity: language.t(`settings.timeline.category.${category}`),
                        })}
                        checked={props.value[category].placement === "grouped"}
                        disabled={props.value[category].placement === "hidden"}
                        onChange={(checked) =>
                          props.onChange({
                            ...props.value,
                            [category]: {
                              ...props.value[category],
                              placement: checked ? "grouped" : "separate",
                            },
                          })
                        }
                      />
                    </div>

                    <div data-slot="timeline-detail-collapsed" class="timeline-category-expansion">
                      <Show when={"details" in props.value[category]}>
                        <Switch
                          aria-label={language.t("settings.timeline.collapsed.label", {
                            activity: language.t(`settings.timeline.category.${category}`),
                          })}
                          checked={(props.value[category] as { details: "collapsed" | "expanded" }).details === "collapsed"}
                          disabled={props.value[category].placement === "hidden"}
                          onChange={(checked) =>
                            props.onChange({
                              ...props.value,
                              [category]: {
                                ...props.value[category],
                                details: checked ? "collapsed" : "expanded",
                              },
                            })
                          }
                        />
                      </Show>
                    </div>
                  </div>
                )}
              </For>
            </div>
          </div>
        </Collapsible.Content>
      </Collapsible>
    </div>
  )
}
