import { expect, test } from "bun:test"
import { LoadingSpinner } from "@openbots/ui/loading-spinner"
import { render } from "solid-js/web"
import type { JSX } from "solid-js"

/** Renders the symbol on its own and returns the element the design system styles. */
const symbol = (component: () => JSX.Element) => {
  const root = document.createElement("div")
  document.body.append(root)
  const dispose = render(component, root)
  const element = root.querySelector<HTMLElement>('[data-component="loading-spinner"]')
  dispose()
  root.remove()

  return element
}

test("the loading symbol is large enough to see on any screen", () => {
  const element = symbol(() => <LoadingSpinner />)

  expect(element).not.toBeNull()
  expect(element?.style.width).toBe("40px")
  expect(element?.style.height).toBe("40px")
})

test("the symbol carries no text, only the accessible status around it", () => {
  const element = symbol(() => <LoadingSpinner />)

  // The caller owns the wording, so the symbol itself stays decoration beside it.
  expect(element?.textContent).toBe("")
  expect(element?.getAttribute("aria-hidden")).toBe("true")
})

test("a caller can size the same symbol down for an inline wait", () => {
  const element = symbol(() => <LoadingSpinner size={20} />)

  expect(element?.style.width).toBe("20px")
  expect(element?.style.height).toBe("20px")
})
