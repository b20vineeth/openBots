/**
 * The captcha vendors' own check documents, which are the check wherever they are served from. A
 * person has to answer these; no agent may drive them.
 */
const VERIFICATION_HOSTS = [/^challenges\.cloudflare\.com$/, /^www\.recaptcha\.net$/]

/** Google's "unusual traffic" page, on a search host rather than on the whole host. */
const GOOGLE_TRAFFIC = /^www\.google\.[a-z.]+$/

/** The account challenge, a step inside the sign-in path rather than the whole host. */
const GOOGLE_SIGN_IN = /^accounts\.google\.[a-z.]+$/

/** Captcha endpoints, which any site may embed under its own origin. */
const CAPTCHA_PATHS = ["captcha", "recaptcha", "hcaptcha"]

/**
 * Whether a page is an authentication surface the user, not an agent, must complete.
 *
 * Identity providers render sign-in, consent, and multi-factor steps as ordinary documents, so
 * nothing in the response tells a login page apart from a page about logging in except where it
 * went. A challenge is recognised from the document's own URL and status; callers decide what to do
 * about it, which is why this stays a pure function over the navigation's inputs.
 *
 * The match is deliberately narrow about providers (exact host or a subdomain of it) and broad about
 * paths, because a false positive only hands control to the user, while a false negative lets an
 * agent drive a sign-in form it must not touch.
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
 * @param url - The document's own URL, as the browser reported it.
 * @param status - Its main-frame HTTP status, when the browser reported one.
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

/**
 * Whether a page is a security check that only the person can complete.
 *
 * Kept separate from {@link authenticationChallenge}: a sign-in page is a form an agent may fill in
 * with the user's own credentials, while a verification challenge is a control the site is using to
 * tell a person from a program. Automation must stop on one of these and wait, never retry it.
 *
 * The match stays on the navigation's own evidence - where it went - because the page's contents are
 * the site's to change.
 */
export function verificationChallenge(url: string) {
  if (!URL.canParse(url)) return false
  const parsed = new URL(url)

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false
  const host = parsed.hostname.toLowerCase()
  const path = parsed.pathname.toLowerCase()

  if (VERIFICATION_HOSTS.some((pattern) => pattern.test(host))) return true
  const parts = segments(path)

  // `www.google.com/sorry/index` is the unusual-traffic checkpoint. The word has to be the step,
  // not the beginning of an unrelated page such as `/sorry-not-found`.
  if (GOOGLE_TRAFFIC.test(host) && parts.includes("sorry")) return true
  // The account challenge is a step on the sign-in host: its ordinary pages are a sign-in, which the
  // agent may complete with the user's own credentials.
  if (GOOGLE_SIGN_IN.test(host) && (parts.includes("challenge") || parts.includes("speedbump"))) return true

  return CAPTCHA_PATHS.some((segment) => parts.includes(segment))
}

/**
 * Whether one of a page's frames is a verification challenge. A captcha is normally embedded under
 * the site's own origin, so the top-level URL alone cannot see it; callers pass the URLs Chromium
 * reports for the page's frames. The same narrow match applies, and an ordinary third-party frame
 * (an advertisement, a video) is not a challenge.
 */
export function frameVerificationChallenge(urls: readonly string[]) {
  return urls.some((url) => verificationChallenge(url))
}

/** Path segments, so a word inside a longer segment (`/docs/captcha-guide`) is not a step of its own. */
function segments(path: string) {
  return path.split("/").filter((segment) => segment !== "")
}
