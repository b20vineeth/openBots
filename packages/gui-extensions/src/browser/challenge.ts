/**
 * Whether a page is an authentication surface the user, not the agent, must complete.
 *
 * Identity providers render sign-in, consent, and multi-factor steps as ordinary documents, so the
 * browser cannot tell a login page from a page about logging in without looking at where it went. A
 * challenge is recognised from the document's own URL and status; the caller decides what to do with
 * it, which is why this stays a pure function over the navigation's inputs.
 *
 * The match is deliberately conservative about providers (exact host or a subdomain of it) and broad
 * about paths, because a false positive only hands control to the user, while a false negative lets
 * the agent drive a sign-in form it must not touch.
 */
const PROVIDERS = [
  "accounts.google.com",
  "login.microsoftonline.com",
  "login.microsoft.com",
  "login.live.com",
  "login.salesforce.com",
  "okta.com",
  "oktapreview.com",
  "pingidentity.com",
  "pingone.com",
  "auth0.com",
  "onelogin.com",
  "duosecurity.com",
]

/** Labels a corporate identity provider typically lives on, such as `adfs.contoso.com`. */
const LABELS = ["adfs", "sso", "idp", "auth", "login", "signin"]

/** Path segments a sign-in, consent, or multi-factor step is served from. */
const PATHS = [
  "/login",
  "/signin",
  "/sign-in",
  "/logon",
  "/auth",
  "/oauth",
  "/oauth2",
  "/openid",
  "/saml",
  "/sso",
  "/mfa",
  "/2fa",
  "/verify",
  "/consent",
  "/idp",
  "/adfs",
]

/**
 * The challenge a navigation ended on, or undefined for an ordinary page.
 *
 * @param url - The document's own URL, as Chromium reported it.
 * @param status - Its main-frame HTTP status, when Chromium reported one.
 */
export function authenticationChallenge(url: string, status?: number) {
  // A rejected request is a challenge, and a proxy asking for credentials is one too.
  if (status === 401 || status === 407) return true
  // Only a document has an address to inspect; `about:blank`, `data:` and `file:` are not sign-ins.
  if (!URL.canParse(url)) return false
  const parsed = new URL(url)

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false
  const host = parsed.hostname.toLowerCase()

  if (
    PROVIDERS.some((provider) => host === provider || host.endsWith(`.${provider}`)) ||
    LABELS.some((label) => host.split(".").includes(label))
  )
    return true
  const path = parsed.pathname.toLowerCase()

  return PATHS.some((segment) => path === segment || path.startsWith(`${segment}/`) || path.includes(`${segment}?`))
}
