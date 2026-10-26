import { Root, Link, Separator } from "@kobalte/core/breadcrumbs"
import { For, Show, splitProps, type ComponentProps, type JSX } from "solid-js"

export interface BreadcrumbItemData {
  label: string
  href?: string
  current?: boolean
}

export interface BreadcrumbsProps extends ComponentProps<typeof Root> {
  items: BreadcrumbItemData[]
  separator?: JSX.Element
}

export function Breadcrumbs(props: BreadcrumbsProps) {
  const [local, rest] = splitProps(props, [
    "items",
    "separator",
    "class",
    "classList",
  ])

  return (
    <Root
      data-component="breadcrumbs"
      class="flex items-center gap-1.5 text-xs text-[var(--ob-text-muted,#8e9bae)] font-sans"
      classList={{
        ...(local.classList ?? {}),
        [local.class ?? ""]: !!local.class,
      }}
      {...rest}
    >
      <ol class="flex items-center gap-1.5 list-none p-0 m-0">
        <For each={local.items}>
          {(item, index) => (
            <>
              <Show when={index() > 0}>
                <Separator class="text-[var(--ob-text-muted,#8e9bae)] flex items-center">
                  {local.separator ?? (
                    <svg
                      class="w-3 h-3 text-[var(--ob-text-muted,#8e9bae)]"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      viewBox="0 0 24 24"
                    >
                      <polyline points="9 18 15 12 9 6" />
                    </svg>
                  )}
                </Separator>
              </Show>
              <li class="inline-flex items-center">
                <Show
                  when={!item.current && item.href}
                  fallback={
                    <span
                      class={`${
                        item.current
                          ? "font-semibold text-[var(--ob-text-primary,#131b2e)]"
                          : "text-[var(--ob-text-secondary,#52617a)]"
                      }`}
                    >
                      {item.label}
                    </span>
                  }
                >
                  <Link
                    href={item.href}
                    current={item.current}
                    class="hover:text-[var(--ob-text-primary,#131b2e)] hover:underline transition-colors"
                  >
                    {item.label}
                  </Link>
                </Show>
              </li>
            </>
          )}
        </For>
      </ol>
    </Root>
  )
}
