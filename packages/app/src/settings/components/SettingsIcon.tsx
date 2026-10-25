import { onMount, type ComponentProps, splitProps, Show } from "solid-js"
import { iconNames, isIconName, getIcon, type IconName } from "@opencode/ui/icons/catalog"

const spriteID = "opencode-v2-icon-sprite"
const symbol = (name: IconName) => `opencode-v2-icon-${name}`

let spriteInserted = false

function spriteContent() {
  return iconNames()
    .map((name) => `<symbol id="${symbol(name)}" viewBox="${getIcon(name).viewBox}">${getIcon(name).body}</symbol>`)
    .join("")
}

function ensureSprite() {
  if (spriteInserted) return
  if (typeof document === "undefined") return

  const existing = document.getElementById(spriteID)
  if (existing) {
    existing.innerHTML = spriteContent()
    spriteInserted = true
    return
  }

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
  svg.id = spriteID
  svg.setAttribute("aria-hidden", "true")
  svg.setAttribute("width", "0")
  svg.setAttribute("height", "0")
  svg.style.position = "absolute"
  svg.style.overflow = "hidden"
  svg.innerHTML = spriteContent()
  document.body.insertBefore(svg, document.body.firstChild)
  spriteInserted = true
}

export interface SettingsIconProps extends ComponentProps<"svg"> {
  name: IconName | (string & {})
  size?: "small" | "normal" | "large"
}

export function SettingsIcon(props: SettingsIconProps) {
  const [split, rest] = splitProps(props, ["name", "size"])

  onMount(() => {
    ensureSprite()
  })

  const isNamed = () => isIconName(split.name)
  const sizeClass = () => {
    switch (split.size) {
      case "small":
        return "w-3.5 h-3.5"
      case "large":
        return "w-5 h-5"
      case "normal":
      default:
        return "w-4 h-4"
    }
  }

  return (
    <svg
      role="img"
      aria-hidden="true"
      fill="currentColor"
      class={`inline-block shrink-0 align-middle ${sizeClass()} ${rest.class ?? ""}`}
      {...rest}
    >
      <Show when={isNamed()} fallback={<title>{split.name}</title>}>
        <use href={`#${symbol(split.name as IconName)}`} />
      </Show>
    </svg>
  )
}
