const artifact = new URL("../vendor/ghostty-web/ghostty-web-0.3.0-83c0a07.tgz", import.meta.url)
const dependency = "file:../../vendor/ghostty-web/ghostty-web-0.3.0-83c0a07.tgz"
const resolved = "../../vendor/ghostty-web/ghostty-web-0.3.0-83c0a07.tgz"
const expected = "sha512-Lf2v1agHkVUpMpHBWWuCZrhOEmcwwin5/Hboc9rZwQ7/CKkIh5rU1r1CvfLlhkMoFv+ed8z52RZ8hkzGZZj3MQ=="

const actual = `sha512-${new Bun.CryptoHasher("sha512").update(await Bun.file(artifact).arrayBuffer()).digest("base64")}`

if (actual !== expected) {
  throw new Error(`vendored ghostty-web archive changed: expected ${expected}, got ${actual}`)
}

const lock = await Bun.file(new URL("../bun.lock", import.meta.url)).text()
const dependents = lock.split("\n").filter((line) => line.trim() === `"ghostty-web": "${dependency}",`)
const entry = lock.split("\n").find((line) => line.trimStart().startsWith('"ghostty-web": ['))

if (dependents.length !== 2) {
  throw new Error(`expected app and gui-extensions to depend on ${dependency}, found ${dependents.length}`)
}

if (!entry?.includes(`ghostty-web@${resolved}`) || !entry.includes(`"${expected}"`)) {
  throw new Error(`bun.lock does not resolve ghostty-web from ${dependency} with ${expected}`)
}

if (lock.includes("github:anomalyco/ghostty-web")) {
  throw new Error("bun.lock still references the ghostty-web GitHub dependency")
}

console.log(`verified ${dependency} (${expected})`)
