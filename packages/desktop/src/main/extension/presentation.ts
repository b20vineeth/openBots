/**
 * Who holds an embed's box. The extension pane that created the page owns it by default; a surface
 * that presents the page itself, such as the chat card, takes the box until it gives it back.
 *
 * This is separate from browser control (AI_CONTROL / USER_CONTROL): a user can be driving the page
 * while the pane shows it, and the AI can be driving it while the chat card shows it.
 */
export type Presentation<Layout> = {
  /** The surface presenting the page. Absent means the extension pane. */
  presenter?: string
  /** The pane's most recent layout, restored when a presenting surface gives the box back. */
  pane: { laidOut: boolean; layout?: Layout }
}

export type Placement<Layout> = { apply: boolean; layout?: Layout }

export function createPresentation<Layout>(): Presentation<Layout> {
  return { pane: { laidOut: false } }
}

/**
 * Where the box goes when a layout arrives.
 *
 * A layout naming a presenter takes the box. Layouts without one are the pane's: they are recorded,
 * so the box can return to them, and ignored while another surface presents the page.
 */
export function present<Layout extends { presenter?: string }>(
  state: Presentation<Layout>,
  layout?: Layout,
): Placement<Layout> {
  if (layout?.presenter) {
    state.presenter = layout.presenter

    return { apply: true, layout }
  }

  state.pane = { laidOut: true, layout }

  return state.presenter ? { apply: false } : { apply: true, layout }
}

/** The layout the box returns to when the presenter gives it back. */
export function release<Layout>(state: Presentation<Layout>): Placement<Layout> {
  state.presenter = undefined

  return { apply: true, layout: state.pane.laidOut ? state.pane.layout : undefined }
}
