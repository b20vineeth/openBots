import { isFileNotFoundError } from "@openbots/client/promise"
import type { FolderAvailability } from "./project-folders"

/**
 * Folder availability comes from the server, which is the only side of the app that can look at a
 * path. Listing is the cheapest existing call that answers "is this directory reachable": the entries
 * are thrown away, so a folder's contents never enter the editor UI.
 *
 * Only the server's typed 404 proves absence. Everything else — a denied permission, an offline
 * share, an unplugged drive — leaves the folder unusable without claiming it is gone, because the
 * difference decides whether the user should reconnect or just look again later.
 */
export const listingProbe =
  (list: (directory: string) => Promise<unknown>) =>
  async (directory: string): Promise<FolderAvailability> => {
    try {
      await list(directory)

      return "available"
    } catch (cause) {
      return isFileNotFoundError(cause) ? "missing" : "unavailable"
    }
  }
