import { expect, test } from "bun:test"
import { Env } from "../src/env"

test("session environment omits server credentials", () => {
  const previousPassword = process.env.openbots_PASSWORD
  const previousLegacyPassword = process.env.openbots_SERVER_PASSWORD
  const previousValue = process.env.openbots_SESSION_ENV_TEST
  process.env.openbots_PASSWORD = "password"
  process.env.openbots_SERVER_PASSWORD = "legacy"
  process.env.openbots_SESSION_ENV_TEST = "included"

  const environment = Env.session()

  if (previousPassword === undefined) delete process.env.openbots_PASSWORD
  else process.env.openbots_PASSWORD = previousPassword
  if (previousLegacyPassword === undefined) delete process.env.openbots_SERVER_PASSWORD
  else process.env.openbots_SERVER_PASSWORD = previousLegacyPassword
  if (previousValue === undefined) delete process.env.openbots_SESSION_ENV_TEST
  else process.env.openbots_SESSION_ENV_TEST = previousValue

  expect(environment.openbots_PASSWORD).toBeUndefined()
  expect(environment.openbots_SERVER_PASSWORD).toBeUndefined()
  expect(environment.openbots_SESSION_ENV_TEST).toBe("included")
})
