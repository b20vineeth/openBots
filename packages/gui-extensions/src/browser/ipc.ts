import { Browser } from "@openbots/plugin-browser/rpc"
import { Schema } from "effect"
import { Ipc } from "../sdk"

const text = (maximum: number) => Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(maximum))

const detail = (maximum: number) => Schema.String.check(Schema.isMaxLength(maximum))

const binding = text(128)

/** The longest page icon data URL main reports: a 32px PNG is a few kilobytes; larger icons are dropped. */
export const MAX_ICON_URL = 24_576

/** An element the user picked in the page. The ref stays valid for browser tools until the page navigates. */
export const PaneElement = Schema.Struct({
  ref: Browser.Ref,
  selector: detail(2_048),
  label: detail(512),
  role: Schema.optionalKey(detail(128)),
  name: Schema.optionalKey(detail(512)),
  text: Schema.optionalKey(detail(512)),
  /** Border box in the native view's DIPs. */
  rect: Schema.Struct({ x: Schema.Finite, y: Schema.Finite, width: Schema.Finite, height: Schema.Finite }),
})

export type PaneElement = typeof PaneElement.Type

export const PaneEvent = Schema.Union([
  Schema.Struct({ type: Schema.Literal("focus"), tabID: Browser.TabID }),
  Schema.Struct({ type: Schema.Literal("preview"), path: text(2_048) }),
  Schema.Struct({
    type: Schema.Literal("state"),
    state: Schema.NullOr(Browser.State),
    error: Schema.optionalKey(Schema.String),
  }),
  // A tab's page exists; the renderer lays it out through this host embed.
  Schema.Struct({ type: Schema.Literal("embed"), tabID: Browser.TabID, embed: text(256) }),
  // The page's element picker started, stopped, or picked an element.
  Schema.Struct({
    type: Schema.Literal("inspect"),
    tabID: Browser.TabID,
    active: Schema.Boolean,
    element: Schema.optionalKey(PaneElement),
  }),
  // Details only this desktop shows, kept out of the server's tab state: the page's icon as a data URL, and its zoom
  // factor, 1 at 100%.
  Schema.Struct({
    type: Schema.Literal("page"),
    tabID: Browser.TabID,
    icon: Schema.optionalKey(detail(MAX_ICON_URL).check(Schema.isStartingWith("data:image/"))),
    zoom: Schema.Finite.check(Schema.isBetween({ minimum: 0.25, maximum: 5 })),
  }),
  // The page asked for the address field, with the platform's address shortcut.
  Schema.Struct({ type: Schema.Literal("address"), tabID: Browser.TabID }),
])

export type PaneEvent = typeof PaneEvent.Type

/**
 * The native browser pane in the main process. A binding is one registration of a session's pane
 * by a window; its events go to that window only.
 */
export const BrowserPane = Ipc.define({
  id: "browser.pane",
  methods: {
    register: {
      input: Schema.Struct({
        binding,
        server: text(16_384),
        session: text(256).check(Schema.isStartingWith("ses")),
        authentication: Schema.Struct({ persistent: Schema.Boolean, profile: Schema.String.check(Schema.isUUID()) }),
        restore: Schema.optionalKey(Browser.State),
      }),
    },
    // Creates the page of a restored tab the first time the pane shows it.
    load: { input: Schema.Struct({ binding, tabID: Browser.TabID }) },
    command: { input: Schema.Struct({ binding, command: Browser.Action }) },
    // Starts or stops the page's element picker; the page reports picks and exits as inspect events.
    inspect: { input: Schema.Struct({ binding, tabID: Browser.TabID, enabled: Schema.Boolean }) },
    // Highlights a picked element briefly, or clears any highlight when ref is omitted.
    highlight: { input: Schema.Struct({ binding, tabID: Browser.TabID, ref: Schema.optionalKey(Browser.Ref) }) },
    // Zooms the page one step in or out, or back to 100%; the page reports its new zoom as a page event.
    zoom: {
      input: Schema.Struct({ binding, tabID: Browser.TabID, zoom: Schema.Literals(["in", "out", "reset"]) }),
    },
    // Zooms one of a session's pages for the chat card, or hands it back to the automatic fit. Addressed
    // by session like `history`: the card presents a page the pane already owns and holds no binding.
    zoomTab: {
      input: Schema.Struct({
        session: text(256).check(Schema.isStartingWith("ses")),
        // Omitted means the tab the pane has focused, as for `embed`.
        tabID: Schema.optionalKey(Browser.TabID),
        action: Schema.Literals(["in", "out", "reset", "auto"]),
      }),
      output: Schema.Struct({
        tabID: binding,
        /** The factor the page now uses, 1 at 100%. */
        zoom: Schema.Finite.check(Schema.isBetween({ minimum: 0.5, maximum: 1.5 })),
        /** Whether the automatic fit owns the page, rather than a zoom the user chose. */
        auto: Schema.Boolean,
      }),
    },
    // The site data the page's address can read in this desktop's browser: its cookie count. Zero for a page that is
    // not a web page.
    site: {
      input: Schema.Struct({ binding, tabID: Browser.TabID }),
      output: Schema.Struct({ cookies: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)) }),
    },
    // Deletes the cookies the page's address can read and its origin's stored data, then reloads the page.
    clearSite: { input: Schema.Struct({ binding, tabID: Browser.TabID }) },
    // Deletes every storage class in this browser profile. Used when the user disables persistent authentication.
    clearAuthentication: { input: Schema.Struct({ binding }) },
    close: { input: Schema.Struct({ binding, preserveAuthentication: Schema.optionalKey(Schema.Boolean) }) },
    // The host embed of one of this session's tabs, so the chat card can present the page the pane already owns.
    // Addressed by session for the same reason as `ownership`: the card has no binding of its own. The tab comes
    // back with the embed so a card leases presentation for that tab, not for the whole chat.
    embed: {
      input: Schema.Struct({
        session: text(256).check(Schema.isStartingWith("ses")),
        // Omitted means the tab the pane has focused, such as the one `browser.tabs.open` just opened.
        tabID: Schema.optionalKey(Browser.TabID),
        // Creates the page of a tab the pane has not shown, as every restored tab is until a card shows it.
        load: Schema.optionalKey(Schema.Boolean),
      }),
      output: Schema.Struct({ tabID: binding, embed: Schema.NullOr(text(128)) }),
    },
    // Moves through the history of one of this session's pages, or reloads it, for the user. Addressed by session
    // like `embed`: the chat card drives the page the user is looking at without holding a binding of its own.
    history: {
      input: Schema.Struct({
        session: text(256).check(Schema.isStartingWith("ses")),
        // Omitted means the tab the pane has focused, as for `embed`.
        tabID: Schema.optionalKey(Browser.TabID),
        action: Schema.Literals(["back", "forward", "reload"]),
      }),
      // The tab that moved, where it now is, and where its history stands, so the card can show the page the
      // user moved to and enable exactly those controls.
      output: Schema.Struct({
        tabID: binding,
        url: text(16_384),
        canGoBack: Schema.Boolean,
        canGoForward: Schema.Boolean,
      }),
    },
    // Hands a session's browser between the user and the AI. Addressed by session, not by binding: the chat card
    // that offers the handoff never registers a pane of its own. A tab names the page being handed over, so taking
    // control of one page does not hand over the others; omitted means the session's own record.
    ownership: {
      input: Schema.Struct({
        session: text(256).check(Schema.isStartingWith("ses")),
        state: Browser.OwnershipState,
        tabID: Schema.optionalKey(Browser.TabID),
      }),
      output: Browser.ControlState,
    },
  },
  events: {
    event: Schema.Struct({ binding: Schema.String, event: PaneEvent }),
  },
})
