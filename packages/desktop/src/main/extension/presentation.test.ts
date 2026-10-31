import { describe, expect, it } from "bun:test"
import { createPresentation, present, release } from "./presentation"

type Layout = { visible: boolean; presenter?: string }

const pane = (visible = true): Layout => ({ visible })
const card = (visible = true): Layout => ({ visible, presenter: "chat" })

describe("embed presentation", () => {
  it("gives the box to the pane that created the embed", () => {
    const state = createPresentation<Layout>()

    expect(present(state, pane())).toEqual({ apply: true, layout: pane() })
    expect(state.presenter).toBeUndefined()
  })

  it("gives the box to a surface that presents the page itself", () => {
    const state = createPresentation<Layout>()

    present(state, pane())
    expect(present(state, card())).toEqual({ apply: true, layout: card() })
    expect(state.presenter).toBe("chat")
  })

  it("ignores the pane while another surface presents the page", () => {
    const state = createPresentation<Layout>()

    present(state, card())

    expect(present(state, pane())).toEqual({ apply: false })
    expect(present(state, pane(false))).toEqual({ apply: false })
  })

  it("keeps the pane's layout so the box can return to it", () => {
    const state = createPresentation<Layout>()
    const last = pane()
    present(state, last)
    present(state, card())

    expect(release(state)).toEqual({ apply: true, layout: last })
    expect(state.presenter).toBeUndefined()
  })

  it("restores the pane's most recent layout, not the first", () => {
    const state = createPresentation<Layout>()
    present(state, pane())
    present(state, card())
    const hidden = pane(false)
    present(state, hidden)

    expect(release(state).layout).toEqual(hidden)
  })

  it("hides the box when the pane had laid nothing out", () => {
    const state = createPresentation<Layout>()
    present(state, card())

    expect(release(state)).toEqual({ apply: true, layout: undefined })
  })

  it("applies a hide from the presenting surface without giving the box back", () => {
    const state = createPresentation<Layout>()
    present(state, card())

    expect(present(state, card(false))).toEqual({ apply: true, layout: card(false) })
    expect(state.presenter).toBe("chat")
  })
})
