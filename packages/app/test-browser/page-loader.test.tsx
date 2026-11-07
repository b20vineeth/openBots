import { expect, test } from "bun:test"
import { LoadingSpinner, SPINNER_BORDER_WIDTH, SPINNER_SIZE } from "@openbots/ui/loading-spinner"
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

test("every circular wait uses the shared 20px box and 2px stroke", () => {
  const element = symbol(() => <LoadingSpinner />)

  expect(element).not.toBeNull()
  expect(element?.style.width).toBe(`${SPINNER_SIZE}px`)
  expect(element?.style.height).toBe(`${SPINNER_SIZE}px`)
  expect(element?.style.borderWidth).toBe(`${SPINNER_BORDER_WIDTH}px`)
  expect(SPINNER_SIZE).toBe(20)
  expect(SPINNER_BORDER_WIDTH).toBe(2)
})

test("the symbol carries no text, only the accessible status around it", () => {
  const element = symbol(() => <LoadingSpinner />)

  // The caller owns the wording, so the symbol itself stays decoration beside it.
  expect(element?.textContent).toBe("")
  expect(element?.getAttribute("aria-hidden")).toBe("true")
})
