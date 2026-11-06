/**
 * One first-launch completion at a time per application process. Several windows can hold a pending flag from their
 * own bootstrap, so without this claim each of them could create the default project and set the completion flag
 * independently. The claim is in memory only: the authoritative completion state stays the Electron store flag.
 */
export function createFirstLaunchClaim() {
  let claimed = false

  return {
    claim() {
      if (claimed) return false
      claimed = true

      return true
    },
    release() {
      claimed = false
    },
  }
}
