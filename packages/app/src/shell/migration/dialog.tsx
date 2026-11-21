import { Button } from "@openbots/ui/button"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitle } from "@openbots/ui/dialog"
import { Divider } from "@openbots/ui/divider"
import { For, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import {
  categoryCount,
  detectedCategories,
  type MigrationCategory,
  type MigrationPanel,
  type MigrationStage,
  type MigrationStatus,
} from "./model"

const categoryLabel: Record<MigrationCategory, Parameters<ReturnType<typeof useLanguage>["t"]>[0]> = {
  projects: "migration.category.projects",
  conversations: "migration.category.conversations",
  settings: "migration.category.settings",
  providers: "migration.category.providers",
  skills: "migration.category.skills",
  plans: "migration.category.plans",
}

const stageLabel: Record<MigrationStage, Parameters<ReturnType<typeof useLanguage>["t"]>[0]> = {
  checking: "migration.progress.checking",
  restoring: "migration.progress.restoring",
  verifying: "migration.progress.verifying",
  refreshing: "migration.progress.refreshing",
}

const stages: MigrationStage[] = ["restoring", "verifying", "refreshing"]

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
  const categories = () => detectedCategories(props.status)

  const title = () => {
    if (props.panel === "complete") return language.t("migration.complete.title")

    if (props.panel === "conflict") return language.t("migration.conflict.title")

    if (props.panel === "error") return language.t("migration.error.title")

    if (props.panel === "decline") return language.t("migration.decline.title")

    return language.t("migration.dialog.title")
  }

  return (
    <Dialog>
      <DialogHeader>
        <DialogTitle>{title()}</DialogTitle>
      </DialogHeader>
      <Divider />
      <DialogBody class="flex flex-col gap-5 pt-4">
        <Show when={props.panel === "offer" || props.panel === "details"}>
          <p class="text-14-regular text-text-base">{language.t("migration.dialog.description")}</p>
          <p class="text-14-regular text-text-base">{language.t("migration.dialog.keep")}</p>
          <div class="flex flex-col gap-2" data-slot="migration-categories">
            <For each={categories()}>
              {(category) => (
                <div class="flex items-center justify-between gap-3 text-14-regular text-text-strong">
                  <span>{language.t(categoryLabel[category])}</span>
                  <span class="text-text-weak">{categoryCount(props.status, category)}</span>
                </div>
              )}
            </For>
          </div>
          <p class="text-12-regular text-text-weak">{language.t("migration.dialog.only")}</p>
          <Show when={props.panel === "details"}>
            <div class="flex flex-col gap-2 border border-border-weak rounded-md p-3" data-slot="migration-details">
              <div class="text-12-medium text-text-strong">{language.t("migration.details.legacy")}</div>
              <Show when={props.status.backup}>
                {(backup) => (
                  <div class="flex flex-col gap-1 text-12-regular text-text-base">
                    <span>{backup().config}</span>
                    <span>{backup().data}</span>
                  </div>
                )}
              </Show>
              <div class="text-12-regular text-text-base">
                {language.t("migration.details.copies", { count: props.status.copies.length })}
              </div>
              <Show when={props.status.completedAt}>
                {(completedAt) => (
                  <div class="text-12-regular text-text-base">
                    {language.t("migration.details.completedAt", { at: completedAt() })}
                  </div>
                )}
              </Show>
              <Show when={props.status.conflicts.length > 0}>
                <div class="text-12-regular text-text-base">
                  {language.t("migration.details.conflicts", { count: props.status.conflicts.length })}
                </div>
                <For each={props.status.conflicts}>
                  {(conflict) => <div class="text-12-regular text-text-weak break-all">{conflict.to}</div>}
                </For>
              </Show>
            </div>
          </Show>
        </Show>

        <Show when={props.panel === "decline"}>
          <p class="text-14-regular text-text-base">{language.t("migration.decline.description")}</p>
        </Show>

        <Show when={props.panel === "progress"}>
          <p class="text-14-regular text-text-base">{language.t("migration.progress.keepOpen")}</p>
          <div class="flex flex-col gap-2" aria-live="polite" data-slot="migration-progress">
            <For each={stages}>
              {(item) => (
                <div
                  class="text-13-regular"
                  data-stage={item}
                  data-state={
                    item === props.stage
                      ? "current"
                      : stages.indexOf(item) < stages.indexOf(props.stage ?? "restoring")
                        ? "done"
                        : "pending"
                  }
                >
                  <span aria-hidden="true">
                    {item === props.stage
                      ? "\u2022"
                      : stages.indexOf(item) < stages.indexOf(props.stage ?? "restoring")
                        ? "\u2713"
                        : "\u25cb"}{" "}
                  </span>
                  {language.t(stageLabel[item])}
                </div>
              )}
            </For>
          </div>
        </Show>

        <Show when={props.panel === "conflict"}>
          <p class="text-14-regular text-text-base">{language.t("migration.conflict.description")}</p>
          <div class="flex flex-col gap-1" data-slot="migration-conflicts">
            <For each={props.status.conflicts}>
              {(conflict) => <div class="text-12-regular text-text-weak break-all">{conflict.to}</div>}
            </For>
          </div>
          <p class="text-12-regular text-text-weak">{language.t("migration.conflict.note")}</p>
        </Show>

        <Show when={props.panel === "error"}>
          <p class="text-14-regular text-text-base">{language.t("migration.error.hint")}</p>
          <Show when={props.error}>
            {(error) => (
              <p class="text-12-regular text-text-feedback-error break-all" data-slot="migration-error">
                {error()}
              </p>
            )}
          </Show>
        </Show>

        <Show when={props.panel === "complete"}>
          <p class="text-14-regular text-text-base">{language.t("migration.complete.description")}</p>
          <Show when={props.restartRequired}>
            <p class="text-13-regular text-text-base">{language.t("migration.complete.restart")}</p>
          </Show>
        </Show>
      </DialogBody>
      <DialogFooter>
        <Show when={props.panel === "decline"}>
          <Button variant="neutral" onClick={() => props.onPanel("offer")}>
            {language.t("migration.action.cancel")}
          </Button>
          <Button variant="contrast" onClick={props.onDecline}>
            {language.t("migration.decline.confirm")}
          </Button>
        </Show>

        <Show when={props.panel === "offer" || props.panel === "details"}>
          <Button variant="ghost" onClick={() => props.onPanel(props.panel === "details" ? "offer" : "details")}>
            {language.t(props.panel === "details" ? "migration.action.hideDetails" : "migration.action.details")}
          </Button>
          <Button variant="neutral" onClick={() => props.onPanel("decline")}>
            {language.t("migration.action.continue")}
          </Button>
          <Button variant="contrast" onClick={props.onRestore}>
            {language.t(
              props.status.phase === "conflict" ? "migration.action.restorePartial" : "migration.action.restore",
            )}
          </Button>
        </Show>

        <Show when={props.panel === "progress"}>
          <Button variant="neutral" disabled>
            {language.t("migration.action.restoring")}
          </Button>
        </Show>

        <Show when={props.panel === "conflict"}>
          <Button variant="ghost" onClick={() => props.onPanel("details")}>
            {language.t("migration.action.details")}
          </Button>
          <Button variant="neutral" onClick={props.onClose}>
            {language.t("migration.action.close")}
          </Button>
          <Button variant="contrast" onClick={props.onRestore}>
            {language.t("migration.action.restorePartial")}
          </Button>
        </Show>

        <Show when={props.panel === "error"}>
          <Button variant="neutral" onClick={props.onClose}>
            {language.t("migration.action.close")}
          </Button>
          <Button variant="contrast" onClick={props.onRestore}>
            {language.t("migration.action.retry")}
          </Button>
        </Show>

        <Show when={props.panel === "complete"}>
          <Button variant="contrast" onClick={props.onClose}>
            {language.t("migration.action.close")}
          </Button>
        </Show>
      </DialogFooter>
    </Dialog>
  )
}
