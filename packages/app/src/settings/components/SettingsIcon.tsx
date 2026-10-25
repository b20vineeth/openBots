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
  const pixelSize = () => (split.size === "small" ? 14 : split.size === "large" ? 20 : 16)
  const icon = () => (isNamed() ? getIcon(split.name as IconName) : { viewBox: "0 0 16 16", body: "" })

  return (
    <svg
      role="img"
      aria-hidden="true"
      fill="none"
      width={pixelSize()}
      height={pixelSize()}
      viewBox={icon().viewBox}
      style={{
        display: "inline-block",
        width: `${pixelSize()}px`,
        height: `${pixelSize()}px`,
        "min-width": `${pixelSize()}px`,
        "min-height": `${pixelSize()}px`,
        "flex-shrink": 0,
      }}
      class={`shrink-0 align-middle ${rest.class ?? ""}`}
      {...rest}
    >
      <Show when={isNamed()} fallback={<title>{split.name}</title>}>
        <use href={`#${symbol(split.name as IconName)}`} />
      </Show>
    </svg>
  )
}
