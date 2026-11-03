import { describe, expect, test } from "bun:test"
import { OauthCallbackPage } from "../src/oauth/page"

describe("OauthCallbackPage", () => {
  test("escapes bootstrap options embedded in the inline script", () => {
    const html = OauthCallbackPage.bootstrap({
      provider: `xAI</script><script>alert("provider")</script>`,
      tokenPath: `/token</script><script>alert("path")</script>`,
    })

    expect(html.match(/<\/script>/g)).toHaveLength(1)
    expect(html).toContain(`xAI\\u003c/script>\\u003cscript>alert(\\\"provider\\\")\\u003c/script>`)
    expect(html).toContain(`/token\\u003c/script>\\u003cscript>alert(\\\"path\\\")\\u003c/script>`)
  })

  test("renders OpenBots branding, favicon, and wordmark on success page", () => {
    const html = OauthCallbackPage.success({ provider: "ChatGPT" })

    expect(html).toContain("<title>Authorization successful · OpenBots</title>")
    expect(html).toContain('<link rel="icon" type="image/png" href="data:image/png;base64,')
    expect(html).toContain('aria-label="OpenBots"')
    expect(html).toContain("OpenBots is now connected to ChatGPT.")
    expect(html).not.toContain("openbots")
  })
})
