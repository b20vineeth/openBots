import { createSignal } from "solid-js"

/**
 * One live page, one card.
 *
 * A browser tab stays in main across card unmounts, and only one native view can occupy one box, so
 * a run of browser actions must not stack cards that each lay that view out. Cards group by the
 * session that owns the browser: browser tools report their tab as output text rather than an ID the
 * card can group on, and a session drives one browser. The newest claim presents the page; the rest
 * render their result without a viewport.
 *
 * This is presentation only. It is separate from AI_CONTROL / USER_CONTROL, which decide who may
 * drive the page rather than where it is drawn.
 */
const [revision, setRevision] = createSignal(0)

/** Live claims in claim order, so the last claim naming a key is the one presenting it. */
const claims = new Map<number, string>()

let next = 0

const changed = () => setRevision((value) => value + 1)

export function claimPresenter(key: string) {
  const token = ++next
  claims.set(token, key)
  changed()

  return token
}

/** A card follows its session, so its claim moves with it. */
export function movePresenter(token: number, key: string) {
  if (!claims.has(token) || claims.get(token) === key) return
  claims.set(token, key)
  changed()
}

export function releasePresenter(token: number) {
  if (!claims.delete(token)) return
  changed()
}

/** The token of the newest claim on `key`, or undefined when no card claims it. */
export function presenterToken(key: string) {
  revision()

  let winner: number | undefined

  claims.forEach((claim, token) => {
    if (claim === key) winner = token
  })

  return winner
}

/** How many cards still claim `key`; the last one to stop presenting hands the box back. */
export function presenterCount(key: string) {
  revision()

  let count = 0

  claims.forEach((claim) => {
    if (claim === key) count++
  })

  return count
}
