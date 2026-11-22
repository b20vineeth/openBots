import { expect, test } from "bun:test"
import {
  authenticationChallenge,
  frameVerificationChallenge,
  verificationChallenge,
} from "./authentication-challenge.js"

test("a documented status is a challenge", () => {
  expect(authenticationChallenge("https://contoso.example/", 401)).toBe(true)
  expect(authenticationChallenge("https://contoso.example/", 407)).toBe(true)
  expect(authenticationChallenge("https://contoso.example/", 200)).toBe(false)
})

test.each([
  ["https://login.microsoftonline.com/common/oauth2/v2.0/authorize?client_id=x", "Entra ID"],
  ["https://accounts.google.com/o/oauth2/v2/auth?client_id=x", "Google"],
  ["https://contoso.okta.com/app/x/sso/saml", "Okta"],
  ["https://contoso.oktapreview.com/oauth2/default/v1/authorize", "Okta preview"],
  ["https://auth.pingone.com/x/as/authorize", "Ping"],
  ["https://contoso.auth0.com/authorize", "Auth0"],
  ["https://adfs.contoso.com/adfs/ls/", "ADFS"],
  ["https://contoso.onelogin.com/login2/", "OneLogin"],
  ["https://idp.contoso.com/saml/SSO", "SAML endpoint"],
  ["https://app.contoso.com/login", "an application's own sign-in"],
  ["https://app.contoso.com/signin?returnTo=%2F", "an application's own sign-in with a query"],
  ["https://app.contoso.com/oauth2/authorize", "an OAuth authorization endpoint"],
  ["https://app.contoso.com/mfa", "a multi-factor step"],
])("host %s is a challenge (%s)", (url) => {
  expect(authenticationChallenge(url)).toBe(true)
})

test.each([
  "https://contoso.example/",
  "https://contoso.example/docs/login-guide",
  "https://contoso.example/blog/signin-flow-explained",
  "https://contoso.example/login-page",
  "about:blank",
  "file:///workspace/index.html",
])("ordinary page %s is not a challenge", (url) => {
  expect(authenticationChallenge(url)).toBe(false)
})

test("a page about authentication is not the challenge itself", () => {
  // The path must be the step, not a word inside another segment.
  expect(authenticationChallenge("https://contoso.example/docs/oauth")).toBe(false)
  expect(authenticationChallenge("https://contoso.example/oauth")).toBe(true)
})

test.each([
  // Google's own check surfaces, which are the pages a signed-in automation actually meets.
  "https://www.google.com/sorry/index?continue=https://www.google.com/search%3Fq%3Dopenbots",
  "https://accounts.google.com/v3/signin/challenge/pwd?TL=abc",
  // A captcha any site may embed under its own origin.
  "https://contoso.example/captcha",
  "https://contoso.example/recaptcha/verify",
  // The vendors' own check documents.
  "https://challenges.cloudflare.com/turnstile/v0/api.js",
])("verification page %s is a security check", (url) => {
  expect(verificationChallenge(url)).toBe(true)
})

test.each([
  "https://www.google.com/search?q=captcha",
  "https://accounts.google.com/signin/v2/identifier",
  "https://contoso.example/challenge",
  "https://contoso.example/docs/captcha-guide",
  "about:blank",
  "file:///workspace/index.html",
])("ordinary page %s is not a security check", (url) => {
  expect(verificationChallenge(url)).toBe(false)
})

test.each([
  "https://www.google.com/sorry-not-found",
  "https://notgoogle.com/sorry/index",
  "https://accounts.google.com/signin/v2/identifier",
  "https://contoso.example/challenge",
  "https://contoso.example/docs/captcha-guide",
  "https://contoso.example/recaptcha-docs",
])("near-miss page %s is not a security check", (url) => {
  expect(verificationChallenge(url)).toBe(false)
})

test("a challenge embedded in a frame pauses automation too", () => {
  expect(
    frameVerificationChallenge(["https://app.contoso.com/dashboard", "https://app.contoso.com/captcha"]),
  ).toBe(true)
  expect(
    frameVerificationChallenge(["https://app.contoso.com/dashboard", "https://www.youtube.com/embed/x"]),
  ).toBe(false)
})

test("a verification challenge is not reported as an ordinary sign-in", () => {
  // The distinction is what lets automation pause instead of trying to fill the form in.
  expect(verificationChallenge("https://www.google.com/sorry/index")).toBe(true)
  expect(authenticationChallenge("https://www.google.com/sorry/index")).toBe(false)
})
