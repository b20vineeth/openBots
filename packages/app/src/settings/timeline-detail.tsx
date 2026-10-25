import { For, Show, createMemo, createUniqueId } from "solid-js"
import { createStore } from "solid-js/store"
import { Collapsible } from "@opencode/ui/collapsible"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { Switch } from "@opencode/ui/switch"
import { Tooltip } from "@opencode/ui/tooltip"
import {
  timelineCategories,
  timelinePreset,
  timelinePresets,
  type TimelineCategory,
  type TimelineDetail,
  type TimelinePlacement,
} from "@opencode/session-ui/timeline/detail"
import { useLanguage } from "@/runtime/i18n/language"
import "./timeline-detail.css"

const presets = timelinePresets.toReversed()

export function TimelineDetailControl(props: { value: TimelineDetail; onChange: (value: TimelineDetail) => void }) {
  const language = useLanguage()
  const id = createUniqueId()

  const [visiblePlacements, setVisiblePlacements] = createStore<
    Partial<Record<TimelineCategory, Exclude<TimelinePlacement, "hidden">>>
  >({})

  const preset = createMemo(() => timelinePreset(props.value))

  const position = () => {
    const current = preset()

    return current ? presets.indexOf(current) : 2
  }

  const label = () => {
    const current = preset()

    return current ? language.t(`settings.timeline.preset.${current.id}`) : language.t("settings.timeline.custom")
  }

  return (
    <div data-component="timeline-detail-control" class="flex flex-col gap-4">
      <div class="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div class="flex items-start gap-3">
          <div data-slot="settings-row-icon" class="mt-0.5">
            <Icon name="outline-dots" size="normal" />
          </div>
          <div data-slot="settings-row-copy">
            <label data-slot="settings-row-title" for={`${id}-slider`}>
              {language.t("settings.timeline.detail")}
            </label>
            <div id={`${id}-description`} data-slot="settings-row-description">
              {language.t("settings.timeline.description")}
            </div>
          </div>
        </div>
        <div class="flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-medium bg-[var(--settings-surface-control)] border border-[var(--settings-border-subtle)] text-[var(--settings-accent-emerald)] shrink-0 self-start md:self-center">
          <span class="w-1.5 h-1.5 rounded-full bg-[var(--settings-accent-emerald)]" />
          <span>Snapshot Engine Ready</span>
        </div>
      </div>

      <div class="bg-[var(--settings-surface-control)] p-3.5 rounded-xl border border-[var(--settings-border-subtle)] flex flex-col gap-3">
        <div class="grid grid-cols-3 gap-2" role="group" aria-label="Preset Granularity Modes">
          <button
            type="button"
            class="p-2.5 rounded-lg flex flex-col items-center gap-1 transition-all text-center border"
            classList={{
              "bg-[var(--settings-accent-blue)] text-white border-transparent shadow-md font-semibold": position() <= 1,
              "bg-[var(--settings-surface-card)] text-[var(--settings-text-secondary)] border-[var(--settings-border-subtle)] hover:bg-[var(--settings-surface-card-hover)]": position() > 1,
            }}
            onClick={() => props.onChange({ ...presets[0].value })}
          >
            <span class="text-[13px] font-semibold">Minimal</span>
            <span class="text-[10px] opacity-80">At milestone commits</span>
          </button>
          <button
            type="button"
            class="p-2.5 rounded-lg flex flex-col items-center gap-1 transition-all text-center border"
            classList={{
              "bg-[var(--settings-accent-blue)] text-white border-transparent shadow-md font-semibold": position() === 2,
              "bg-[var(--settings-surface-card)] text-[var(--settings-text-secondary)] border-[var(--settings-border-subtle)] hover:bg-[var(--settings-surface-card-hover)]": position() !== 2,
            }}
            onClick={() => props.onChange({ ...presets[2].value })}
          >
            <span class="text-[13px] font-semibold flex items-center gap-1.5">
              Balanced
              <span class="text-[9px] px-1.5 py-0.2 rounded-full font-bold uppercase tracking-wider bg-white/20 text-white">Default</span>
            </span>
            <span class="text-[10px] opacity-80">Per completed tool & diff</span>
          </button>
          <button
            type="button"
            class="p-2.5 rounded-lg flex flex-col items-center gap-1 transition-all text-center border"
            classList={{
              "bg-[var(--settings-accent-blue)] text-white border-transparent shadow-md font-semibold": position() >= 3,
              "bg-[var(--settings-surface-card)] text-[var(--settings-text-secondary)] border-[var(--settings-border-subtle)] hover:bg-[var(--settings-surface-card-hover)]": position() < 3,
            }}
            onClick={() => props.onChange({ ...presets[presets.length - 1].value })}
          >
            <span class="text-[13px] font-semibold">Detailed</span>
            <span class="text-[10px] opacity-80">Every line edit & stdout</span>
          </button>
        </div>

        <div data-slot="timeline-detail-scale">
          <div
            data-slot="timeline-detail-track"
            aria-hidden="true"
            style={{ "--timeline-detail-progress": `${(position() / (presets.length - 1)) * 100}%` }}
          >
            <For each={presets}>
              {(_, index) => (
                <span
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
            onInput={(event) => props.onChange({ ...presets[event.currentTarget.valueAsNumber].value })}
          />
        </div>

        <div class="flex items-center gap-2 px-1 text-[12px] text-[var(--settings-text-secondary)]">
          <Icon name="info" size="small" class="text-[var(--settings-accent-blue)] shrink-0" />
          <p id={`${id}-preset-description`} aria-live="polite" class="m-0">
            <strong class="font-semibold text-[var(--settings-text-primary)]">
              {label()}:{" "}
            </strong>
            {language.t(`settings.timeline.description.${preset()?.id ?? "custom"}`)}
          </p>
        </div>
      </div>

      <Collapsible variant="ghost" data-slot="timeline-detail-advanced" defaultOpen={!preset()}>
        <Collapsible.Trigger class="w-full flex items-center justify-between p-3 rounded-lg border border-[var(--settings-border-subtle)] bg-[var(--settings-surface-control)] hover:bg-[var(--settings-surface-card-hover)] transition-colors">
          <div class="flex items-center gap-2">
            <Icon name="sliders" size="small" class="text-[var(--settings-text-muted)]" />
            <span class="text-[13px] font-semibold text-[var(--settings-text-primary)]">
              Advanced Checkpoint & Diff Engine Parameters
            </span>
          </div>
          <Collapsible.Arrow />
        </Collapsible.Trigger>
        <Collapsible.Content class="mt-2 p-4 rounded-lg border border-[var(--settings-border-subtle)] bg-[var(--settings-canvas-base)]">
          <div
            data-slot="timeline-detail-categories"
            role="group"
            aria-label={language.t("settings.timeline.advanced.description")}
          >
            <div data-slot="timeline-detail-columns">

              <span aria-hidden="true" />
              <span>{language.t("settings.timeline.group")}</span>
              <span>{language.t("settings.timeline.collapse")}</span>
            </div>
            <div data-slot="timeline-detail-list">
              <For each={timelineCategories}>
                {(category) => (
                  <div
                    data-slot="timeline-detail-category"
                    data-hidden={props.value[category].placement === "hidden" ? "" : undefined}
                    role="group"
                    aria-labelledby={`${id}-${category}`}
                  >
                    <div data-slot="timeline-detail-activity">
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
                          size="small"
                          data-action="timeline-detail-visibility"
                          aria-label={language.t("settings.timeline.visibility.label", {
                            activity: language.t(`settings.timeline.category.${category}`),
                          })}
                          aria-pressed={props.value[category].placement !== "hidden"}
                          onClick={() => {
                            const placement = props.value[category].placement

                            if (placement !== "hidden") setVisiblePlacements(category, placement)
                            props.onChange({
                              ...props.value,
                              [category]: {
                                ...props.value[category],
                                placement:
                                  placement === "hidden" ? (visiblePlacements[category] ?? "grouped") : "hidden",
                              },
                            })
                          }}
                          icon={
                            <Icon
                              name={props.value[category].placement === "hidden" ? "outline-eye-slash" : "outline-eye"}
                            />
                          }
                        />
                      </Tooltip>
                      <label id={`${id}-${category}`} for={`${id}-${category}-visibility`}>
                        {language.t(`settings.timeline.category.${category}`)}
                      </label>
                    </div>
                    <div data-slot="timeline-detail-placement">
                      <span data-slot="timeline-detail-field-label" aria-hidden="true">
                        {language.t("settings.timeline.group")}
                      </span>
                      <Show
                        when={props.value[category].placement !== "hidden"}
                        fallback={<span data-slot="timeline-detail-unavailable" aria-hidden="true" />}
                      >
                        <Switch
                          data-category={category}
                          data-field="placement"
                          hideLabel
                          checked={props.value[category].placement === "grouped"}
                          onChange={(checked) =>
                            props.onChange({
                              ...props.value,
                              [category]: { ...props.value[category], placement: checked ? "grouped" : "separate" },
                            })
                          }
                        >
                          {language.t("settings.timeline.grouped.label", {
                            activity: language.t(`settings.timeline.category.${category}`),
                          })}
                        </Switch>
                      </Show>
                    </div>
                    <div data-slot="timeline-detail-expansion">
                      {category === "shell" || category === "edit" || category === "thinking" ? (
                        <>
                          <span data-slot="timeline-detail-field-label" aria-hidden="true">
                            {language.t("settings.timeline.collapse")}
                          </span>
                          <Show
                            when={props.value[category].placement !== "hidden"}
                            fallback={<span data-slot="timeline-detail-unavailable" aria-hidden="true" />}
                          >
                            <Switch
                              data-category={category}
                              data-field="details"
                              hideLabel
                              checked={props.value[category].details === "collapsed"}
                              onChange={(checked) =>
                                props.onChange({
                                  ...props.value,
                                  [category]: { ...props.value[category], details: checked ? "collapsed" : "expanded" },
                                })
                              }
                            >
                              {language.t("settings.timeline.collapsed.label", {
                                activity: language.t(`settings.timeline.category.${category}`),
                              })}
                            </Switch>
                          </Show>
                        </>
                      ) : null}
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
