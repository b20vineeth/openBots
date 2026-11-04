import { Show } from "solid-js"
import { createStore } from "solid-js/store"
import { useMutation } from "@tanstack/solid-query"
import { Button } from "@openbots/ui/button"
import { TextInput } from "@openbots/ui/text-input"
import { BrandLockup } from "@openbots/ui/brand"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useCheckServerHealth } from "@/runtime/server/health"
import { normalizeServerUrl, ServerConnection, useServers } from "@/runtime/server/registry"
import { isMixedContent } from "./browser"
import "./screen.css"

export function ConnectServerScreen(props: { url?: string } = {}) {
  const language = useLanguage()
  const platform = usePlatform()
  const servers = useServers()
  const check = useCheckServerHealth()

  const [state, setState] = createStore({ url: props.url ?? "", password: "", error: "" })

  const connect = async (http: ServerConnection.HttpBase) => {
    const result = await check(http)

    if (!result.healthy) {
      setState("error", connectionError(http.url))

      return
    }

    // Signing in again keeps the name the user gave this server.
    const existing = servers.list.find(
      (server): server is ServerConnection.Http => server.type === "http" && server.http.url === http.url,
    )

    servers.add(existing ? { ...existing, http } : { type: "http", http })
  }

  const connectionError = (url: string) =>
    language.t(
      platform.platform === "web" && isMixedContent(location.href, url)
        ? "server.connect.mixedContent"
        : "server.connect.failed",
    )

  const request = useMutation(() => ({
    mutationFn: async () => {
      const url = normalizeServerUrl(state.url)

      if (!url) return void setState("error", language.t("server.connect.address.invalid"))

      await connect({ url, password: state.password || undefined })
    },
    onError: () => setState("error", connectionError(state.url)),
  }))

  const submit = () => {
    if (request.isPending) return
    setState("error", "")
    request.mutate()
  }

  return (
    <main data-component="connect-server" aria-labelledby="server-connect-title">
      <div class="server-connect-content">
        <div class="server-connect-brand">
          <BrandLockup variant="lockup" />
        </div>
        <header>
          <h1 id="server-connect-title">{language.t("server.connect.title")}</h1>
          <p>{language.t("server.connect.description")}</p>
        </header>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          <div class="server-connect-field">
            <label for="server-connect-url">{language.t("dialog.server.add.url")}</label>
            <TextInput
              id="server-connect-url"
              name="server"
              dir="ltr"
              type="text"
              inputMode="url"
              autocomplete="url"
              autocapitalize="off"
              spellcheck={false}
              required
              appearance="large"
              placeholder={language.t("dialog.server.add.placeholder")}
              value={state.url}
              disabled={request.isPending}
              aria-describedby={state.error ? "server-connect-error" : undefined}
              onInput={(event) => setState({ url: event.currentTarget.value, error: "" })}
            />
          </div>
          <div class="server-connect-field">
            <label for="server-connect-password">{language.t("dialog.server.add.password")}</label>
            <TextInput
              id="server-connect-password"
              name="password"
              type="password"
              autocomplete="current-password"
              appearance="large"
              value={state.password}
              disabled={request.isPending}
              aria-describedby="server-connect-password-hint"
              onInput={(event) => setState({ password: event.currentTarget.value, error: "" })}
            />
            <p id="server-connect-password-hint" class="server-connect-hint">
              {language.t("server.connect.password.hint")}
            </p>
          </div>
          <Show when={state.error}>
            <p id="server-connect-error" class="server-connect-error" role="alert">
              {state.error}
            </p>
          </Show>
          <Button
            type="submit"
            variant="contrast"
            size="large"
            disabled={request.isPending || !state.url.trim()}
          >
            {language.t(request.isPending ? "dialog.server.add.checking" : "server.connect.button")}
          </Button>
        </form>
      </div>
    </main>
  )
}
