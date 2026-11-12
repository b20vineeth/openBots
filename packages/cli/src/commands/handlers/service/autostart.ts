import { EOL } from "os"
import { Effect, Option } from "effect"
import { Global } from "@openbots/util/global"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { Autostart } from "../../../services/autostart"
import { ServiceConfig } from "../../../services/service-config"

export default Runtime.handler(
  Commands.commands.service.commands.autostart,
  Effect.fn("cli.service.autostart")(function* (input) {
    const state = Option.getOrUndefined(input.state)?.toLowerCase() ?? "status"
    if (state !== "on" && state !== "off" && state !== "status")
      return yield* Effect.fail(new Error("Usage: openbots service autostart [on|off|status]"))
    const global = yield* Global.Service
    const options = yield* ServiceConfig.options()
    const registration = {
      platform: Autostart.currentPlatform(),
      command: options.command,
      channel: Autostart.currentChannel(),
      home: global.home,
      user: Autostart.loginUser(),
    }
    if (state === "on") {
      const file = yield* Autostart.install(registration)
      yield* ServiceConfig.autostart(true)
      process.stdout.write(`enabled ${file}${EOL}`)
      return
    }
    if (state === "off") {
      yield* Autostart.uninstall(registration)
      yield* ServiceConfig.autostart(false)
      process.stdout.write("disabled" + EOL)
      return
    }
    const enabled = (yield* ServiceConfig.read()).autostart === true
    const found = yield* Autostart.status(registration)
    process.stdout.write(`${enabled ? "enabled" : "disabled"} ${found.registered ? "registered" : "not registered"} ${found.file}${EOL}`)
  }),
)
