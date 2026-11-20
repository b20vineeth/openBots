import { describe, expect, test } from "bun:test"
import { BuildQuote } from "../src/build/quote.js"

describe("posix quoting", () => {
  test("quotes every word so a program path stays one word", () => {
    expect(BuildQuote.join("/bin/sh", ["/usr/bin/mvn", "-B", "verify"])).toEqual({
      ok: true,
      command: "'/usr/bin/mvn' '-B' 'verify'",
    })
  })

  test("keeps a space inside one word", () => {
    expect(BuildQuote.join("/bin/bash", ["/home/dev/my project/mvnw"])).toEqual({
      ok: true,
      command: "'/home/dev/my project/mvnw'",
    })
  })

  test("neutralises an injected separator", () => {
    expect(BuildQuote.join("/bin/sh", ["/tmp/x; rm -rf /"])).toEqual({
      ok: true,
      command: "'/tmp/x; rm -rf /'",
    })
    expect(BuildQuote.join("/bin/sh", ["a && b"])).toEqual({ ok: true, command: "'a && b'" })
    expect(BuildQuote.join("/bin/sh", ["$(id)"])).toEqual({ ok: true, command: "'$(id)'" })
  })

  test("escapes an embedded single quote", () => {
    expect(BuildQuote.join("/bin/sh", ["a'b"])).toEqual({ ok: true, command: "'a'\\''b'" })
  })

  test("treats a windows path as one literal word", () => {
    expect(BuildQuote.join("/bin/sh", ["/mnt/c/Program Files/mvnw"])).toEqual({
      ok: true,
      command: "'/mnt/c/Program Files/mvnw'",
    })
  })
})

describe("cmd quoting", () => {
  const cmd = "C:\\Windows\\System32\\cmd.exe"

  test("leaves a word with no separator unquoted", () => {
    expect(BuildQuote.join(cmd, ["C:\\proj\\mvnw.cmd", "-B", "verify"])).toEqual({
      ok: true,
      command: "C:\\proj\\mvnw.cmd -B verify",
    })
  })

  test("quotes a program path containing a space and adds the /c quote pair", () => {
    expect(BuildQuote.join(cmd, ["C:\\my proj\\mvnw.cmd", "-B", "verify"])).toEqual({
      ok: true,
      command: '""C:\\my proj\\mvnw.cmd" -B verify"',
    })
  })

  test("quotes a word containing an injected separator", () => {
    // A quoted program also gets the extra `/c` pair, so cmd strips only that pair.
    expect(BuildQuote.join(cmd, ["C:\\proj\\a&b.cmd"])).toEqual({
      ok: true,
      command: '""C:\\proj\\a&b.cmd""',
    })
  })

  test("escapes an embedded double quote", () => {
    expect(BuildQuote.join(cmd, ["C:\\a b\\x.cmd"])).toEqual({
      ok: true,
      command: '""C:\\a b\\x.cmd""',
    })
  })

  test("refuses a word cmd.exe would expand", () => {
    const joined = BuildQuote.join(cmd, ["C:\\proj\\%TEMP%\\mvnw.cmd"])
    expect(joined.ok).toBe(false)
    if (joined.ok) return
    expect(joined.reason).toContain("%")
  })
})

describe("powershell quoting", () => {
  test("single-quotes every word literally under the call operator", () => {
    // Without `&`, PowerShell reads adjacent quoted strings as separate expressions and refuses to run.
    expect(BuildQuote.join("pwsh.exe", ["C:\\my proj\\mvnw.cmd", "-B"])).toEqual({
      ok: true,
      command: "& 'C:\\my proj\\mvnw.cmd' '-B'",
    })
  })

  test("doubles an embedded single quote", () => {
    expect(BuildQuote.join("powershell.exe", ["a'b"])).toEqual({ ok: true, command: "& 'a''b'" })
  })
})

describe("refusals", () => {
  test("refuses an empty command", () => {
    expect(BuildQuote.join("/bin/sh", []).ok).toBe(false)
  })

  test("refuses a word no shell can carry", () => {
    expect(BuildQuote.join("/bin/sh", ["a\nb"]).ok).toBe(false)
    expect(BuildQuote.join(cmdShell(), ["a\rb"]).ok).toBe(false)
    expect(BuildQuote.join("/bin/sh", ["a\0b"]).ok).toBe(false)
  })

  test("classifies the shell by name on any host", () => {
    // The same shell string must quote the same way regardless of where the plan was computed.
    expect(BuildQuote.join("cmd.exe", ["a b"])).toEqual(BuildQuote.join("C:\\x\\cmd.exe", ["a b"]))
    expect(BuildQuote.join("bash", ["a b"])).toEqual({ ok: true, command: "'a b'" })
    expect(BuildQuote.join("C:\\Program Files\\Git\\bin\\bash.exe", ["a b"])).toEqual({
      ok: true,
      command: "'a b'",
    })
  })
})

const cmdShell = () => "cmd.exe"
