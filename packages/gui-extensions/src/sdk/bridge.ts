/**
 * Host-internal contract between the renderer host (packages/app) and the main host (packages/desktop).
 * Extensions never use this directly; they use Ipc tokens.
 * Payloads are structured-clone values already encoded with the Ipc's schemas. The `ipc` fields name an Ipc by id.
 */

import type { Definition } from "./core"

/** One explicit desktop enable-state row. An absent row means there is no setting under that id. */
export interface EnableState {
  /** The extension id the user saved a setting under, including ids from before a rename. */
  readonly id: string
  /** The saved setting: true enables the extension; false disables it. */
  readonly enabled: boolean
}

/**
 * Resolves desktop enable state without changing stored rows. The current id wins, then legacy ids newest first;
 * no matching row means enabled. Both hosts use this rule, including a window's preload snapshot.
 *
 * @param definition - The current id and its optional earlier ids.
 * @param state - Explicit saved rows, or the manager's resolved list.
 * @returns Whether the extension is enabled.
 */
export function extensionEnabled(definition: Pick<Definition, "id" | "legacy">, state: readonly EnableState[]) {
  const row = [definition.id, ...(definition.legacy ?? [])]
    .map((id) => state.find((item) => item.id === id))
    .find((item) => item !== undefined)

  return row?.enabled ?? true
}

/** Where an embed sits in its window, as the renderer measured it. */
export interface BridgeLayout {
  /** The embed should be on screen. */
  readonly visible: boolean
  /** Its box in window pixels; absent while it is not laid out. */
  readonly bounds?: {
    /** Left edge. */
    readonly x: number
    /** Top edge. */
    readonly y: number
    /** Width. */
    readonly width: number
    /** Height. */
    readonly height: number
  }
  /** The visible part of the box after renderer overflow clipping, in window pixels. */
  readonly clip?: {
    /** Left edge. */
    readonly x: number
    /** Top edge. */
    readonly y: number
    /** Width. */
    readonly width: number
    /** Height. */
    readonly height: number
  }
  /** The window's content size the bounds were measured against. */
  readonly viewport?: {
    /** Content width in window pixels. */
    readonly width: number
    /** Content height in window pixels. */
    readonly height: number
  }
  /** RGBA of the backdrop the rounded corners show. */
  readonly background?: readonly [number, number, number, number]
  /** Radius of the bottom corners. */
  readonly radius?: number
  /** The rounded card's hairline ring, which the corner masks would otherwise paint over. */
  readonly border?: {
    /** RGBA of the ring. */
    readonly color: readonly [number, number, number, number]
    /** Ring width in window pixels. */
    readonly width: number
  }
  /**
   * The surface presenting the page, such as the chat card that took the box from the extension pane.
   * While it is set, layouts without it are ignored, so the pane cannot pull the view back mid-frame.
   */
  readonly presenter?: string
}

/** An extension as the extension manager lists it. */
export interface Installed {
  /** The extension's id. */
  readonly id: string
  /** Its display name. */
  readonly name: string
  /** Its version; the app's version for built-ins. */
  readonly version: string
  /** The installed version project approvals are bound to. */
  readonly installation?: string
  /** Ships with the app. */
  readonly builtin: boolean
  /** The user has it enabled. */
  readonly enabled: boolean
  /** Changes when an installed archive is replaced or reloaded. */
  readonly revision?: string
  /** Why its main entry failed, if it did. */
  readonly error?: string
  /** What the extension declared it needs; the host decides whether each is granted. */
  readonly permissions?: readonly string[]
  /** The declared permissions a person has approved at application level. */
  readonly grants?: readonly string[]
  /** Application-level permissions a person explicitly refused. */
  readonly denials?: readonly string[]
  /** Approved permissions by trusted project id. */
  readonly projectGrants?: Readonly<Record<string, readonly string[]>>
  /** Explicitly refused permissions by trusted project id. */
  readonly projectDenials?: Readonly<Record<string, readonly string[]>>
  /** Whether an installed archive may execute; blocked means no process boundary is available. */
  readonly isolation?: "isolated" | "blocked"
  /** Why execution is blocked, when it is; the text a person sees in Settings. */
  readonly isolationReason?: string
}

/** A project a server's backend confirms. Approval UI offers these; an unknown id is refused. */
export interface ProjectChoice {
  /** The backend's project id. */
  readonly id: string
  /** The project root the backend reported. */
  readonly root: string
  /** The project's display name, when it has one. */
  readonly name?: string
}

/** How an approval is scoped. */
export interface GrantScope {
  /** The backend server whose project list confirms `project`; the desktop's own by default. */
  readonly server?: string
  /** A confirmed project id. Omit it for an application-level approval. */
  readonly project?: string
}

/**
 * A message main pushes to a window.
 * - `state`: an Ipc's new state for this window.
 * - `event`: an Ipc event.
 * - `available`: an Ipc's provider came or went.
 * - `extensions`: the installed list changed.
 * - `menubarItems`: the native menu's extension items changed.
 */
export type BridgeMessage =
  | {
      /** An Ipc's new state. */
      readonly type: "state"
      /** The Ipc's id. */
      readonly ipc: string
      /** The encoded state. */
      readonly state: unknown
    }
  | {
      /** An Ipc event. */
      readonly type: "event"
      /** The Ipc's id. */
      readonly ipc: string
      /** The event's name. */
      readonly name: string
      /** The encoded data. */
      readonly data: unknown
    }
  | {
      /** An Ipc's provider came or went. */
      readonly type: "available"
      /** The Ipc's id. */
      readonly ipc: string
      /** It is provided now. */
      readonly available: boolean
    }
  | {
      /** The installed list changed. */
      readonly type: "extensions"
      /** The new list. */
      readonly list: readonly Installed[]
    }
  | {
      /** The native menu's extension items changed. */
      readonly type: "menubarItems"
      /** The new items. */
      readonly items: readonly BridgeMenubarItem[]
    }

/** A `MenubarItem` as main publishes it to windows that draw their own menu. */
export interface BridgeMenubarItem {
  /** The menu it goes in. */
  readonly menu: string
  /** `${extension}.${id}`. */
  readonly id: string
  /** The label. */
  readonly label: string
  /** The item it follows. */
  readonly after?: string
  /** The item is enabled now. */
  readonly enabled: boolean
}

/** A project the backend confirmed and a window is authorized for. */
export interface BoundProject {
  /** The backend's project id. */
  readonly id: string
  /** The project root the backend reported. */
  readonly root: string
}

/** What the desktop preload exposes to the renderer host; undefined on the web. */
export interface Bridge {
  /** The app runs packaged, as main's `Build.packaged` says; the window's `Build` reports the same. */
  readonly packaged: boolean
  /**
   * Calls an Ipc method.
   *
   * @param input - The Ipc, the method and the encoded input.
   * @param signal - Aborts the call.
   * @returns The encoded output.
   */
  // SAFETY: the reply is the method's output as its schema encoded it; the renderer host decodes it with that schema.
  /* oxlint-disable anti-slop/no-unknown-returns -- see SAFETY above */
  call(
    input: {
      /** The Ipc's id. */
      readonly ipc: string
      /** The method's name. */
      readonly method: string
      /** The encoded input. */
      readonly input: unknown
    },
    signal?: AbortSignal,
  ): Promise<unknown>
  /* oxlint-enable anti-slop/no-unknown-returns */
  /**
   * Starts state sync for this window. Resolves with the current availability and state.
   *
   * @param ipc - The Ipc's id.
   */
  subscribe(ipc: string): Promise<{
    /** The Ipc is provided. */
    readonly available: boolean
    /** Its encoded state for this window. */
    readonly state?: unknown
  }>
  /**
   * Listens to every message main pushes.
   *
   * @param listener - Receives each message.
   * @returns Removes the listener.
   */
  on(listener: (message: BridgeMessage) => void): () => void
  /**
   * Lays out an embed, or hides it without a layout.
   *
   * @param id - The embed's id.
   * @param layout - Where it goes.
   */
  embed(id: string, layout?: BridgeLayout): void
  /**
   * Gives the box back to the extension pane that created the embed, restoring its last layout.
   *
   * @param id - The embed's id.
   */
  release(id: string): void
  /**
   * A JPEG still of an embed.
   *
   * @param id - The embed's id.
   */
  capture(id: string): Promise<Uint8Array | undefined>
  /**
   * Runs a native menubar item from the in-app (Windows) menu.
   *
   * @param id - `${extension}.${id}`.
   */
  runMenubarItem(id: string): void
  /**
   * Binds this window to a project the backend confirms. Privileged main invocations are then
   * authorized for that project alone; an unknown project clears the binding.
   *
   * @param input - The server, the project id and, when one is routed, the session id.
   */
  bindProject(input: {
    /** A listed server id. */
    readonly server: string
    /** The project id the renderer believes is routed. */
    readonly projectID: string
    /** The routed session id, when one is open. */
    readonly sessionID?: string
  }): Promise<BoundProject | undefined>
  /** The project this window is currently authorized for, if any. */
  boundProject(): Promise<BoundProject | undefined>
  /**
   * Tells main the current server endpoints so `ServerEndpoints.get(id)` can resolve them.
   *
   * @param servers - The window's servers.
   */
  configure(
    servers: readonly {
      /** The server's id. */
      readonly id: string
      /** Its base URL. */
      readonly url: string
      /** The HTTP basic user name. */
      readonly username?: string
      /** The HTTP basic password. */
      readonly password?: string
    }[],
  ): void
  /** The extension manager. */
  readonly manager: {
    /**
     * Explicit enable-state rows from the existing preload startup reply, including earlier ids. Undefined (or an
     * omitted promise) means unknown: activation waits for `list()` or a live list, never assumes all are enabled.
     * An empty list is authoritative: no saved settings. A rejected promise also falls back to the manager list.
     */
    readonly initial?: Promise<readonly EnableState[] | undefined>
    /** The installed extensions, built-ins included. */
    list(): Promise<readonly Installed[]>
    /**
     * Enables an extension.
     *
     * @param id - The extension's id.
     */
    enable(id: string): Promise<void>
    /**
     * Disables an extension.
     *
     * @param id - The extension's id.
     */
    disable(id: string): Promise<void>
    /**
     * Reloads an extension's main entry; a failed reload keeps the last good revision.
     *
     * @param id - The extension's id.
     */
    reload(id: string): Promise<void>
    /**
     * Approves declared capabilities for the application or one confirmed project. An approval is
     * additive and effective at once; an extension never receives a capability its manifest did not
     * declare. A project approval covers that project only and never another.
     *
     * @param id - The extension's id.
     * @param permissions - The declared permissions to approve.
     * @param scope - The application, or one confirmed project.
     */
    grant(id: string, permissions: readonly string[], scope?: GrantScope): Promise<void>
    /**
     * Explicitly refuses declared capabilities for the application or one confirmed project. A refusal
     * outranks an older approval and is audited.
     *
     * @param id - The extension's id.
     * @param permissions - The declared permissions to refuse.
     * @param scope - The application, or one confirmed project.
     */
    deny(id: string, permissions: readonly string[], scope?: GrantScope): Promise<void>
    /**
     * Withdraws one approved capability. The next privileged access is denied immediately.
     *
     * @param id - The extension's id.
     * @param permission - The declared permission to withdraw.
     * @param scope - The application, or one confirmed project.
     */
    revoke(id: string, permission: string, scope?: GrantScope): Promise<void>
    /**
     * The projects a server's backend confirms, for scoping an approval.
     *
     * @param server - A listed server id; the desktop's own is `sidecar`.
     */
    projects(server: string): Promise<readonly ProjectChoice[]>
    /**
     * Installs an archive.
     *
     * @param source - The archive's bytes, or a URL to download it from.
     */
    install(source: Uint8Array | string): Promise<void>
    /**
     * Removes an installed extension and its stored state. Built-ins refuse.
     *
     * @param id - The extension's id.
     */
    remove(id: string): Promise<void>
    /**
     * CommonJS renderer bundle of an installed extension.
     *
     * @param id - The extension's id.
     */
    source(id: string): Promise<string>
    /**
     * The URL of an installed extension's asset.
     *
     * @param id - The extension's id.
     * @param path - The asset's path in the archive.
     */
    asset(id: string, path: string): string
  }
}
