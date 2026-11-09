const archives = [
  {
    artifact: "../vendor/ghostty-web/ghostty-web-0.3.0-83c0a07.tgz",
    dependency: "file:../../vendor/ghostty-web/ghostty-web-0.3.0-83c0a07.tgz",
    resolved: "../../vendor/ghostty-web/ghostty-web-0.3.0-83c0a07.tgz",
    expected: "sha512-Lf2v1agHkVUpMpHBWWuCZrhOEmcwwin5/Hboc9rZwQ7/CKkIh5rU1r1CvfLlhkMoFv+ed8z52RZ8hkzGZZj3MQ==",
  },
  {
    artifact: "../vendor/solidjs-start/solidjs-start-2.0.0-devinxi.0.tgz",
    dependency: "file:./vendor/solidjs-start/solidjs-start-2.0.0-devinxi.0.tgz",
    resolved: "./vendor/solidjs-start/solidjs-start-2.0.0-devinxi.0.tgz",
    expected: "sha512-7JjjA49VGNOsMRI8QRUhVudZmv0CnJ18SliSgK1ojszs/c3ijftgVkzvXdkSLN4miDTzbkXewf65D6ZBo6W+GQ==",
  },
]

const lock = await Bun.file(new URL("../bun.lock", import.meta.url)).text()

for (const archive of archives) {
  const actual = `sha512-${new Bun.CryptoHasher("sha512").update(await Bun.file(new URL(archive.artifact, import.meta.url)).arrayBuffer()).digest("base64")}`

  if (actual !== archive.expected) {
    throw new Error(`${archive.artifact} changed: expected ${archive.expected}, got ${actual}`)
  }

  if (!lock.includes(`"${archive.dependency}"`) || !lock.includes(`"${archive.expected}"`)) {
    throw new Error(`bun.lock does not resolve ${archive.dependency} with ${archive.expected}`)
  }

  if (!lock.includes(`@${archive.resolved}`)) {
    throw new Error(`bun.lock does not contain the resolved package @${archive.resolved}`)
  }
}

if (lock.includes("pkg.pr.new")) {
  throw new Error("bun.lock still references pkg.pr.new")
}

if (lock.includes("github:anomalyco/ghostty-web")) {
  throw new Error("bun.lock still references the ghostty-web GitHub dependency")
}

console.log(`verified ${archives.length} vendored archives`)
