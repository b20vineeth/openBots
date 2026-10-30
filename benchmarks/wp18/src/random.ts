/**
 * Seeded 32-bit LCG. Not cryptographic and not meant to be: fixtures only need
 * the same sequence on every machine and every run.
 */
export function lcg(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state
  }
}

export function hexId(next: () => number, length: number) {
  const alphabet = "0123456789abcdef"
  let value = ""
  for (let index = 0; index < length; index++) value += alphabet[next() % 16]
  return value
}
