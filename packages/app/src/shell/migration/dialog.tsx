import { Button } from "@openbots/ui/button"
import { Collapsible } from "@openbots/ui/collapsible"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@openbots/ui/dialog"
import { Icon, type IconProps } from "@openbots/ui/icon"
import { Loader } from "@openbots/ui/loader"
import { createSignal, For, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import {
  categoryCount,
  detectedCategories,
  type MigrationCategory,
  type MigrationPanel,
  type MigrationStage,
  type MigrationStatus,
} from "./model"
import "./dialog.css"

const categoryLabel: Record<MigrationCategory, Parameters<ReturnType<typeof useLanguage>["t"]>[0]> = {
  projects: "migration.category.projects",
  conversations: "migration.category.conversations",
  settings: "migration.category.settings",
  providers: "migration.category.providers",
  skills: "migration.category.skills",
  plans: "migration.category.plans",
}

const categoryIcon: Record<MigrationCategory, IconProps["name"]> = {
  projects: "folder",
  conversations: "comment",
  settings: "sliders",
  providers: "plug",
  skills: "brain",
  plans: "checklist",
}

const stageLabel: Record<MigrationStage, Parameters<ReturnType<typeof useLanguage>["t"]>[0]> = {
  checking: "migration.progress.checking",
  restoring: "migration.progress.restoring",
  verifying: "migration.progress.verifying",
  refreshing: "migration.progress.refreshing",
}

const stages: MigrationStage[] = ["restoring", "verifying", "refreshing"]

/**
 * A summary longer than this folds the remainder into one expandable section, so a large detected set
 * keeps the dialog inside its height budget instead of pushing the footer off screen.
 */
const VISIBLE_CATEGORIES = 5

export function MigrationDialog(props: {
  status: MigrationStatus
  panel: MigrationPanel
  stage?: MigrationStage
  error?: string
  restartRequired?: boolean
  onPanel: (panel: MigrationPanel) => void
  onRestore: () => void
  onDecline: () => void
  onClose: () => void
}) {
  const language = useLanguage()
  const [expanded, setExpanded] = createSignal(false)
  const categories = () => detectedCategories(props.status)
  const visible = () => categories().slice(0, VISIBLE_CATEGORIES)
  const hidden = () => categories().slice(VISIBLE_CATEGORIES)

  const title = () => {
    if (props.panel === "complete") return language.t("migration.complete.title")

    if (props.panel === "conflict") return language.t("migration.conflict.title")

    if (props.panel === "error") return language.t("migration.error.title")

    if (props.panel === "decline") return language.t("migration.decline.title")

    return language.t("migration.dialog.title")
  }

  const description = () => {
    if (props.panel === "complete") return language.t("migration.complete.description")

    if (props.panel === "conflict") return language.t("migration.conflict.description")

    if (props.panel === "error") return language.t("migration.error.hint")

    if (props.panel === "decline") return language.t("migration.decline.description")

    if (props.panel === "progress") return language.t("migration.progress.keepOpen")

    return language.t("migration.dialog.description")
  }

  const stageState = (item: MigrationStage) => {
    const current = props.stage ?? "restoring"

    if (item === current) return "current"

    return stages.indexOf(item) < stages.indexOf(current) ? "done" : "pending"
  }

  const categoryRow = (category: MigrationCategory) => (
    <div data-slot="migration-category">
      <Icon name={categoryIcon[category]} size="small" />
      <span data-slot="migration-category-name">{language.t(categoryLabel[category])}</span>
      <span data-slot="migration-category-count">{categoryCount(props.status, category)}</span>
    </div>
  )

  return (
    <Dialog fit>
      <DialogHeader>
        <div data-slot="migration-heading">
          <div data-slot="migration-icon">
            <Icon name="layers" size="large" />
          </div>
          <DialogTitleGroup title={title()} description={description()} />
        </div>
      </DialogHeader>
      <DialogBody class="flex flex-col gap-5 px-5 pt-4 pb-1">
        <Show when={props.panel === "offer"}>
          <Show when={categories().length > 0}>
            <div data-slot="migration-categories">
              <For each={visible()}>{(category) => categoryRow(category)}</For>
              <Show when={hidden().length > 0}>
                <Collapsible variant="ghost" open={expanded()} onOpenChange={setExpanded}>
                  <Collapsible.Trigger class="migration-more">
                    {expanded()
                      ? language.t("migration.category.showLess")
                      : language.t("migration.category.showMore", { count: hidden().length })}
                    <Collapsible.Arrow />
                  </Collapsible.Trigger>
                  <Collapsible.Content>
                    <For each={hidden()}>{(category) => categoryRow(category)}</For>
                  </Collapsible.Content>
                </Collapsible>
              </Show>
            </div>
          </Show>
          <p data-slot="migration-note">
            <Icon name="shield" size="small" />
            <span>{language.t("migration.dialog.keep")}</span>
          </p>
        </Show>

        <Show when={props.panel === "progress"}>
          <div class="migration-stages" aria-live="polite" data-slot="migration-progress">
            <For each={stages}>
              {(item) => (
                <div class="migration-stage" data-stage={item} data-state={stageState(item)}>
                  <span class="migration-stage-icon" aria-hidden="true">
                    <Show when={stageState(item) === "current"}>
                      <Loader />
                    </Show>
                    <Show when={stageState(item) === "done"}>
                      <Icon name="check" size="small" />
                    </Show>
                    <Show when={stageState(item) === "pending"}>
                      <span class="migration-stage-dot" />
                    </Show>
                  </span>
                  <span>{language.t(stageLabel[item])}</span>
                </div>
              )}
            </For>
          </div>
        </Show>

        <Show when={props.panel === "conflict"}>
          <div class="migration-conflicts" data-slot="migration-conflicts">
            <For each={props.status.conflicts}>
              {(conflict) => <div class="migration-conflict">{conflict.to}</div>}
            </For>
          </div>
          <p class="text-12-regular text-text-weak">{language.t("migration.conflict.note")}</p>
        </Show>

        <Show when={props.panel === "error"}>
          <Show when={props.error}>
            {(error) => (
              <p class="migration-error" data-slot="migration-error">
                {error()}
              </p>
            )}
          </Show>
        </Show>

        <Show when={props.panel === "complete"}>
          <Show when={props.restartRequired}>
            <p class="text-13-regular text-text-base">{language.t("migration.complete.restart")}</p>
          </Show>
        </Show>
      </DialogBody>
      <DialogFooter>
        <Show when={props.panel === "decline"}>
          <Button variant="secondary" onClick={() => props.onPanel("offer")}>
            {language.t("migration.action.cancel")}
          </Button>
          <Button variant="primary" onClick={props.onDecline}>
            {language.t("migration.decline.confirm")}
          </Button>
        </Show>

        <Show when={props.panel === "offer"}>
          <div class="migration-actions">
            <Button variant="secondary" onClick={() => props.onPanel("decline")}>
              {language.t("migration.action.continue")}
            </Button>
            <Button variant="primary" onClick={props.onRestore}>
              {language.t(
                props.status.phase === "conflict" ? "migration.action.restorePartial" : "migration.action.restore",
              )}
            </Button>
          </div>
        </Show>

        <Show when={props.panel === "progress"}>
          <Button variant="neutral" disabled>
            {language.t("migration.action.restoring")}
          </Button>
        </Show>

        <Show when={props.panel === "conflict"}>
          <Button variant="secondary" onClick={props.onClose}>
            {language.t("migration.action.close")}
          </Button>
          <Button variant="primary" onClick={props.onRestore}>
            {language.t("migration.action.restorePartial")}
          </Button>
        </Show>

        <Show when={props.panel === "error"}>
          <Button variant="secondary" onClick={props.onClose}>
            {language.t("migration.action.close")}
          </Button>
          <Button variant="primary" onClick={props.onRestore}>
            {language.t("migration.action.retry")}
          </Button>
        </Show>

        <Show when={props.panel === "complete"}>
          <Button variant="primary" onClick={props.onClose}>
            {language.t("migration.action.close")}
          </Button>
        </Show>
      </DialogFooter>
    </Dialog>
  )
}
