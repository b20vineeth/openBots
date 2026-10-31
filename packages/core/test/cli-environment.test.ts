import { describe, expect, test } from "bun:test"
import { allowlist, audit, environment, environmentNames } from "../src/cli-environment"

const host: NodeJS.ProcessEnv = {
  PATH: "/usr/local/bin:/usr/bin",
  HOME: "/home/tester",
  LANG: "en_US.UTF-8",
  SystemRoot: "C:\\Windows",
  APPDATA: "C:\\Users\\tester\\AppData\\Roaming",
  OPENAI_API_KEY: "sk-test-openai-not-a-real-key",
  ANTHROPIC_API_KEY: "sk-ant-test-not-a-real-key",
  GITHUB_TOKEN: "ghp_testnotarealtoken000000",
  AWS_SECRET_ACCESS_KEY: "aws-test-not-a-real-secret",
  OPENCODE_TEST_TOKEN: "opencode-test-not-a-real-token",
  LD_PRELOAD: "/tmp/evil.so",
  NODE_OPTIONS: "--require /tmp/evil.js",
}

describe("environment", () => {
  test("drops every unrelated credential the server happens to carry", () => {
    const env = environment({ platform: "linux", host })

    expect(env.PATH).toBe("/usr/local/bin:/usr/bin")
    expect(env.HOME).toBe("/home/tester")
    for (const name of ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GITHUB_TOKEN", "AWS_SECRET_ACCESS_KEY"]) {
      expect(env).not.toHaveProperty(name)
    }
    // OpenBots internals are not part of the platform allowlist either.
    expect(env).not.toHaveProperty("OPENCODE_TEST_TOKEN")
    expect(env).not.toHaveProperty("LD_PRELOAD")
    expect(env).not.toHaveProperty("NODE_OPTIONS")
  })

  test("passes a credential only when the provider explicitly declares it", () => {
    const env = environment({ platform: "linux", host, credentials: ["ANTHROPIC_API_KEY"] })

    expect(env.ANTHROPIC_API_KEY).toBe("sk-ant-test-not-a-real-key")
    // The other providers' keys stay out even when one credential is forwarded.
    expect(env).not.toHaveProperty("OPENAI_API_KEY")
    expect(env).not.toHaveProperty("GITHUB_TOKEN")
  })

  test("refuses a loader variable even when a provider declares it", () => {
    const env = environment({
      platform: "linux",
      host,
      credentials: ["LD_PRELOAD", "NODE_OPTIONS", "DYLD_INSERT_LIBRARIES"],
    })

    expect(env).not.toHaveProperty("LD_PRELOAD")
    expect(env).not.toHaveProperty("NODE_OPTIONS")
    expect(env).not.toHaveProperty("DYLD_INSERT_LIBRARIES")
  })

  test("keeps the platform-specific resolution names each operating system needs", () => {
    const windows = environment({ platform: "win32", host })
    expect(windows.SystemRoot).toBe("C:\\Windows")
    expect(windows.APPDATA).toBe("C:\\Users\\tester\\AppData\\Roaming")
    expect(windows).not.toHaveProperty("HOME")

    const posix = environment({ platform: "darwin", host })
    expect(posix.HOME).toBe("/home/tester")
    expect(posix).not.toHaveProperty("SystemRoot")
    expect(allowlist("linux")).not.toContain("APPDATA")
  })

  test("skips unset, empty, and NUL-bearing values", () => {
    const env = environment({ platform: "linux", host: { PATH: "", HOME: "/home/tester", TERM: "a\0b" } })

    expect(env).toEqual({ HOME: "/home/tester" })
  })
})

describe("audit", () => {
  test("names the environment without carrying any value", () => {
    const env = environment({ platform: "linux", host, credentials: ["ANTHROPIC_API_KEY"] })
    const record = audit({
      provider: "claude",
      executable: "/usr/local/bin/claude",
      args: ["--version"],
      cwd: "/data/cli/runtime",
      env,
      custom: false,
      approved: true,
    })

    expect(environmentNames(env)).toEqual(["ANTHROPIC_API_KEY", "HOME", "LANG", "PATH"])
    expect(record.environment).toEqual(["ANTHROPIC_API_KEY", "HOME", "LANG", "PATH"])
    expect(JSON.stringify(record)).not.toContain("sk-ant-test-not-a-real-key")
  })
})
