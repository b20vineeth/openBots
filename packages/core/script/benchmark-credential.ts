#!/usr/bin/env bun

import { CredentialEnvelope } from "../src/credential/envelope.js"

const iterations = Number(process.env.ITERATIONS ?? 10_000)
const key = new Uint8Array(32).fill(7)
const keyId = CredentialEnvelope.identify(key)
const aad = CredentialEnvelope.aad({ id: "cred_bench", integrationID: "openai" })

const samples = {
  "api key (60 B)": JSON.stringify({ type: "key", key: "sk-" + "a".repeat(48) }),
  "oauth (300 B)": JSON.stringify({
    type: "oauth",
    methodID: "oauth",
    access: "b".repeat(120),
    refresh: "c".repeat(120),
    expires: Date.now(),
    metadata: { accountID: "acct_123", tokenType: "Bearer" },
  }),
  "key with metadata (4 KiB)": JSON.stringify({
    type: "key",
    key: "d".repeat(64),
    metadata: Object.fromEntries(Array.from({ length: 60 }, (_, index) => [`field${index}`, "e".repeat(50)])),
  }),
}

for (const [name, plaintext] of Object.entries(samples)) {
  const sealed = CredentialEnvelope.seal({ key, keyId, plaintext, aad })
  const encodeStarted = Bun.nanoseconds()
  for (let index = 0; index < iterations; index++) CredentialEnvelope.seal({ key, keyId, plaintext, aad })
  const encode = Bun.nanoseconds() - encodeStarted

  const decodeStarted = Bun.nanoseconds()
  for (let index = 0; index < iterations; index++)
    CredentialEnvelope.open({ key, keyId, envelope: sealed, aad })
  const decode = Bun.nanoseconds() - decodeStarted

  console.log(
    `${name.padEnd(26)} seal ${(encode / iterations).toFixed(0)} ns/op   open ${(decode / iterations).toFixed(0)} ns/op   envelope ${JSON.stringify(sealed).length} B`,
  )
}

console.log(`iterations ${iterations}`)
