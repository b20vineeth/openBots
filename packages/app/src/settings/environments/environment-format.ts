import type { Environment } from "@openbots/schema/environment"

export const typeLabelKeys = {
  text: "settings.environments.type.text",
  password: "settings.environments.type.password",
  api_key: "settings.environments.type.api_key",
  token: "settings.environments.type.token",
  secret: "settings.environments.type.secret",
  json: "settings.environments.type.json",
  boolean: "settings.environments.type.boolean",
  number: "settings.environments.type.number",
} as const satisfies Record<Environment.VariableType, string>

const secretTypes = new Set<Environment.VariableType>(["password", "api_key", "token", "secret"])

export function secret(type: Environment.VariableType) {
  return secretTypes.has(type)
}

export const mask = "••••••••••••••••"
