import { createSignal } from "solid-js"
import { createSimpleContext } from "@openbots/ui/context"
import { readSidebarCollapsed, writeSidebarCollapsed } from "./sidebar-state"

export const { use: useSidebarCollapse, provider: SidebarCollapseProvider } = createSimpleContext({
  name: "SidebarCollapse",
  gate: false,
  init: () => {
    const [collapsed, setCollapsed] = createSignal<boolean>(readSidebarCollapsed())

    const toggle = () => {
      setCollapsed((prev) => {
        const next = !prev
        writeSidebarCollapsed(next)
        return next
      })
    }

    const set = (value: boolean) => {
      setCollapsed(value)
      writeSidebarCollapsed(value)
    }

    return {
      collapsed,
      toggle,
      set,
    }
  },
})
