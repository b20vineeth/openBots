import { useNavigate, useParams, useSearchParams } from "@solidjs/router"
import { For, Show } from "solid-js"
import { Icon } from "@openbots/ui/icon"
import { knowledgeHref, requireServerKey, schedulerHref } from "@/shell/routes/session"
import { useSidebarCollapse } from "./collapse-context"
import { useAppNavigation } from "./nav-state"
import { ProjectFirstSidebar } from "./sidebar"

/**
 * The second column for a section whose details live in the main area.
 *
 * Home keeps the project and conversation list, which is also where Projects and Chats live now.
 * Scheduler and Knowledge list their own items so the rail never shows unrelated conversations.
 */
export function ContextualSidebar() {
  const navigation = useAppNavigation()

  return (
    <Show when={navigation.section() === "home"} fallback={<SectionSidebar />}>
      <ProjectFirstSidebar />
    </Show>
  )
}

function SectionSidebar() {
  const navigation = useAppNavigation()
  const collapse = useSidebarCollapse()

  return (
    <Show when={!collapse.collapsed() && navigation.section() !== "settings"}>
      <Show
        when={navigation.section() === "scheduler" || navigation.section() === "knowledge"}
        fallback={<span />}
      >
        <aside
          data-slot="section-sidebar"
          class="flex h-full w-[var(--ob-sidebar-panel-width)] min-w-[220px] shrink-0 flex-col border-r border-[var(--ob-nav-divider)] bg-[var(--ob-sidebar-panel)] px-3 pb-2 pt-3 text-text-base"
        >
          <Show
            when={navigation.section() === "scheduler"}
            fallback={<KnowledgeNav />}
          >
            <SchedulerNav />
          </Show>
          <div class="mt-auto flex shrink-0 items-center gap-1 border-t border-[var(--ob-nav-divider)] pt-2">
            <button
              type="button"
              class="flex h-7 flex-1 items-center gap-2 rounded-[6px] px-2 text-left text-[12.5px] text-[var(--ob-nav-text-secondary)] transition-colors hover:bg-[var(--ob-nav-hover)] hover:text-[var(--ob-nav-text)]"
              onClick={() => collapse.set(true)}
            >
              <Icon name="sidebar-right" size="small" class="rotate-180" />
              Collapse sidebar
            </button>
          </div>
        </aside>
      </Show>
    </Show>
  )
}

const navRow =
  "flex h-8 items-center gap-2 rounded-[6px] px-2.5 text-left text-[13px] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-border-focus"

const schedulerViews = [
  { value: "dashboard", label: "Dashboard" },
  { value: "all", label: "All schedules" },
  { value: "active", label: "Active" },
  { value: "paused", label: "Paused" },
  { value: "upcoming", label: "Upcoming" },
  { value: "history", label: "Run history" },
] as const

function SchedulerNav() {
  const params = useParams<{ serverKey: string }>()
  const navigate = useNavigate()
  const [search] = useSearchParams<{ view?: string }>()
  const view = () => search.view ?? "dashboard"

  const open = (value: string) => {
    if (!params.serverKey) return
    const href = schedulerHref(requireServerKey(params.serverKey))
    navigate(value === "dashboard" ? href : `${href}?view=${value}`)
  }

  return (
    <>
      <div class="mb-1 flex h-7 shrink-0 items-center px-1 text-[13px] font-semibold text-[var(--ob-nav-text)]">
        Scheduler
      </div>
      <nav class="min-h-0 flex-1 overflow-y-auto" aria-label="Schedule views">
        <For each={schedulerViews}>
          {(item) => {
            const active = () => view() === item.value
            return (
              <button
                type="button"
                class={`${navRow} w-full ${active() ? "bg-[var(--ob-nav-active)] font-medium text-[var(--ob-nav-active-text)]" : "text-[var(--ob-nav-text-secondary)] hover:bg-[var(--ob-nav-hover)] hover:text-[var(--ob-nav-text)]"}`}
                aria-current={active() ? "page" : undefined}
                onClick={() => open(item.value)}
              >
                {item.value === "dashboard" ? (
                  <Icon name="calendar-clock" size="small" class="shrink-0" />
                ) : item.value === "all" ? (
                  <Icon name="status" size="small" class="shrink-0" />
                ) : item.value === "history" ? (
                  <Icon name="clock" size="small" class="shrink-0" />
                ) : (
                  <span
                    class="size-1.5 shrink-0 rounded-full"
                    classList={{
                      "bg-[var(--v2-state-fg-success)]": item.value === "active",
                      "bg-[var(--v2-state-fg-warning)]": item.value === "paused",
                      "bg-[var(--v2-state-fg-danger)]": item.value === "upcoming",
                    }}
                    aria-hidden="true"
                  />
                )}
                {item.label}
              </button>
            )
          }}
        </For>
      </nav>
    </>
  )
}

const knowledgeViews = [
  { value: "all", label: "All knowledge" },
  { value: "notes", label: "Notes" },
  { value: "documents", label: "Documents" },
  { value: "failed", label: "Failed indexing" },
] as const

function KnowledgeNav() {
  const params = useParams<{ serverKey: string }>()
  const navigate = useNavigate()
  const [search] = useSearchParams<{ view?: string }>()
  const view = () => search.view ?? "all"

  const open = (value: string) => {
    if (!params.serverKey) return
    const href = knowledgeHref(requireServerKey(params.serverKey))
    navigate(value === "all" ? href : `${href}?view=${value}`)
  }

  return (
    <>
      <div class="mb-1 flex h-7 shrink-0 items-center px-1 text-[13px] font-semibold text-[var(--ob-nav-text)]">
        Knowledge Base
      </div>
      <nav class="min-h-0 flex-1 overflow-y-auto" aria-label="Knowledge views">
        <For each={knowledgeViews}>
          {(item) => {
            const active = () => view() === item.value
            return (
              <button
                type="button"
                class={`${navRow} w-full ${active() ? "bg-[var(--ob-nav-active)] font-medium text-[var(--ob-nav-active-text)]" : "text-[var(--ob-nav-text-secondary)] hover:bg-[var(--ob-nav-hover)] hover:text-[var(--ob-nav-text)]"}`}
                aria-current={active() ? "page" : undefined}
                onClick={() => open(item.value)}
              >
                {item.label}
              </button>
            )
          }}
        </For>
      </nav>
    </>
  )
}
