// Branded HTML pages for local OAuth callback servers.
//
// These are served by the loopback HTTP servers that finish an OAuth exchange
// (MCP, Codex/ChatGPT, xAI, Snowflake, DigitalOcean, ...). The functions return
// a fully self-contained HTML string with no external assets, so they work
// offline and drop into any transport (`res.end(...)`, Effect `response.end`,
// etc.).
//
// The visual language mirrors the OpenCode app: the design tokens are a curated
// subset of the OC-2 semantic tokens in `packages/openbots/ui/src/styles/theme.css`, and
// the wordmark is the same geometry as `packages/openbots/ui/src/components/logo.tsx`.
// Keep this file in sync with those sources when the brand changes.

export interface CallbackPageOptions {
  /** Friendly integration name shown as a subtitle, e.g. "xAI", "Snowflake", "MCP". */
  provider?: string
  /** Attempt to close the window shortly after success. Defaults to true. */
  autoClose?: boolean
}

export function success(options?: CallbackPageOptions) {
  const provider = options?.provider
  return renderDocument({
    title: "Authorization successful",
    body: renderCard({
      status: "success",
      headline: "Authorization successful",
      message: provider ? `OpenBots is now connected to ${escapeHtml(provider)}.` : "OpenBots is now authorized.",
      footnote: "You can close this window.",
    }),
    script: options?.autoClose === false ? undefined : AUTO_CLOSE_SCRIPT,
  })
}

export function error(detail: string, options?: CallbackPageOptions) {
  const provider = options?.provider
  return renderDocument({
    title: "Authorization failed",
    body: renderCard({
      status: "error",
      headline: "Authorization failed",
      message: provider
        ? `OpenBots couldn't finish connecting to ${escapeHtml(provider)}.`
        : "OpenBots couldn't complete authorization.",
      detail,
      footnote: "Close this window and try again from OpenBots.",
    }),
  })
}

export interface BootstrapOptions {
  /** Same-origin path the in-browser script POSTs the parsed callback to. */
  tokenPath: string
  provider?: string
}

// For flows where the credential arrives in the URL fragment (implicit grant),
// the browser must relay it back to the loopback server. This renders a pending
// page whose script reads the fragment, POSTs it to `tokenPath`, then resolves
// to the success or error state in place.
export function bootstrap(options: BootstrapOptions) {
  return renderDocument({
    title: "Finishing sign-in",
    body: renderCard({
      status: "pending",
      headline: "Finishing sign-in",
      message: options.provider
        ? `Completing your ${escapeHtml(options.provider)} authorization.`
        : "Completing authorization.",
      footnote: "You can close this window once sign-in finishes.",
    }),
    script: bootstrapScript(options),
  })
}

export * as OauthCallbackPage from "./page.js"

type Status = "pending" | "success" | "error"

function renderCard(input: { status: Status; headline: string; message: string; detail?: string; footnote: string }) {
  const detail = input.detail?.trim()
  return `<main class="card" id="oc-card" data-status="${input.status}" role="status" aria-live="polite">
      <div class="brand">${WORDMARK}</div>
      <div class="status" aria-hidden="true">
        <span class="icon icon-pending">${ICON_SPINNER}</span>
        <span class="icon icon-success">${ICON_CHECK}</span>
        <span class="icon icon-error">${ICON_CROSS}</span>
      </div>
      <h1 class="headline" id="oc-headline">${escapeHtml(input.headline)}</h1>
      <p class="message" id="oc-message">${input.message}</p>
      <pre class="detail" id="oc-detail"${detail ? "" : " hidden"}>${detail ? escapeHtml(detail) : ""}</pre>
      <p class="footnote" id="oc-footnote">${escapeHtml(input.footnote)}</p>
    </main>`
}

function renderDocument(input: { title: string; body: string; script?: string }) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <title>${escapeHtml(input.title)} · OpenBots</title>
    <link rel="icon" type="image/png" href="${FAVICON_DATA_URI}" />
    <style>${STYLES}</style>
  </head>
  <body>
    ${input.body}${input.script ? `\n    <script>${input.script}</script>` : ""}
  </body>
</html>`
}

const FAVICON_DATA_URI =
  "data:image/png;base64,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"

const AUTO_CLOSE_SCRIPT = `setTimeout(function(){try{window.close()}catch(e){}},2500)`

function bootstrapScript(options: BootstrapOptions) {
  return `var PROVIDER=${scriptString(options.provider ?? "")};
var TOKEN_URL=new URL(${scriptString(options.tokenPath)},window.location.origin).href;
(function(){
  var card=document.getElementById("oc-card"),headline=document.getElementById("oc-headline"),message=document.getElementById("oc-message"),detail=document.getElementById("oc-detail"),footnote=document.getElementById("oc-footnote");
  function fail(text){card.dataset.status="error";headline.textContent="Authorization failed";message.textContent=PROVIDER?("OpenBots couldn't finish connecting to "+PROVIDER+"."):"OpenBots couldn't complete authorization.";if(text){detail.textContent=text;detail.hidden=false}footnote.textContent="Close this window and try again from OpenBots."}
  function ok(){card.dataset.status="success";headline.textContent="Authorization successful";message.textContent=PROVIDER?("OpenBots is now connected to "+PROVIDER+"."):"OpenBots is now authorized.";detail.hidden=true;footnote.textContent="You can close this window.";setTimeout(function(){try{window.close()}catch(e){}},2500)}
  try{
    var hash=new URLSearchParams((window.location.hash||"").slice(1));
    var search=new URLSearchParams(window.location.search||"");
    var err=hash.get("error")||search.get("error");
    var errDescription=hash.get("error_description")||search.get("error_description");
    var body=err?{error:err,error_description:errDescription||""}:{access_token:hash.get("access_token")||"",expires_in:hash.get("expires_in")||"0",state:hash.get("state")||""};
    fetch(TOKEN_URL,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}).then(function(res){
      if(!res.ok)return res.text().catch(function(){return""}).then(function(t){throw new Error(t||("callback failed ("+res.status+")"))});
      if(err){fail(errDescription||err);return}
      ok();
    }).catch(function(e){fail(String(e&&e.message?e.message:e))});
  }catch(e){fail(String(e&&e.message?e.message:e))}
})()`
}

function scriptString(value: string) {
  return JSON.stringify(value).replaceAll("<", "\\u003c")
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

// Curated subset of OC-2 tokens (packages/openbots/ui/src/styles/theme.css). Default is
// light; dark applies via prefers-color-scheme. The [data-theme] selectors let a
// host force a scheme without changing the default.
const LIGHT_VARS = `
    --oc-bg: #f8f8f8;
    --oc-card: #fcfcfc;
    --oc-text-strong: #171717;
    --oc-text-base: #6f6f6f;
    --oc-text-weak: #8f8f8f;
    --oc-border-weak: #e5e5e5;
    --oc-icon-strong: #171717;
    --oc-icon-base: #8f8f8f;
    --oc-icon-weak: #dbdbdb;
    --oc-success: #2dba26;
    --oc-error: #ed4831;
    --oc-detail-bg: #fff8f6;
    --oc-detail-border: #fdc3b7;
    --oc-shadow: 0 16px 48px -6px rgba(0,0,0,.10), 0 6px 12px -2px rgba(0,0,0,.05), 0 1px 2px rgba(0,0,0,.06);`

const DARK_VARS = `
    --oc-bg: #101010;
    --oc-card: #161616;
    --oc-text-strong: rgba(255,255,255,.936);
    --oc-text-base: rgba(255,255,255,.618);
    --oc-text-weak: rgba(255,255,255,.422);
    --oc-border-weak: #282828;
    --oc-icon-strong: #ededed;
    --oc-icon-base: #7e7e7e;
    --oc-icon-weak: #343434;
    --oc-success: #12c905;
    --oc-error: #fc533a;
    --oc-detail-bg: #28110c;
    --oc-detail-border: #6a1206;
    --oc-shadow: 0 16px 48px -6px rgba(0,0,0,.55), 0 6px 12px -2px rgba(0,0,0,.35), 0 1px 2px rgba(0,0,0,.4);`

const STYLES = `
  :root { color-scheme: light dark;${LIGHT_VARS}
    --oc-font-sans: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    --oc-font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
  }
  @media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) {${DARK_VARS} } }
  :root[data-theme="dark"] {${DARK_VARS} }
  :root[data-theme="light"] {${LIGHT_VARS} }

  * { box-sizing: border-box; }
  html, body { margin: 0; height: 100%; }
  body {
    min-height: 100vh;
    display: grid;
    place-items: center;
    padding: 24px;
    background: var(--oc-bg);
    color: var(--oc-text-base);
    font-family: var(--oc-font-sans);
    line-height: 1.5;
    -webkit-font-smoothing: antialiased;
    text-rendering: optimizeLegibility;
  }
  .card {
    width: min(100%, 28rem);
    padding: 2.25rem 2rem 1.75rem;
    background: var(--oc-card);
    border: 1px solid var(--oc-border-weak);
    border-radius: 14px;
    box-shadow: var(--oc-shadow);
    text-align: center;
  }
  .brand { display: flex; justify-content: center; margin-bottom: 1.75rem; }
  .brand svg { height: 19px; width: auto; }
  .status { display: flex; justify-content: center; margin-bottom: 1.125rem; }
  .icon { display: none; line-height: 0; }
  .icon svg { display: block; }
  .card[data-status="pending"] .icon-pending,
  .card[data-status="success"] .icon-success,
  .card[data-status="error"] .icon-error { display: block; }
  .icon-success { color: var(--oc-success); }
  .icon-error { color: var(--oc-error); }
  .icon-pending { color: var(--oc-text-weak); }
  .headline { margin: 0; font-size: 1.1875rem; font-weight: 500; line-height: 1.3; letter-spacing: -0.012em; color: var(--oc-text-strong); }
  .message { margin: 0.5rem 0 0; font-size: 0.9375rem; color: var(--oc-text-base); }
  .detail {
    margin: 1.25rem 0 0;
    padding: 0.75rem 0.875rem;
    text-align: left;
    font-family: var(--oc-font-mono);
    font-size: 0.8125rem;
    line-height: 1.55;
    color: var(--oc-text-strong);
    background: var(--oc-detail-bg);
    border: 1px solid var(--oc-detail-border);
    border-radius: 8px;
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 9.5rem;
    overflow: auto;
  }
  .detail[hidden] { display: none; }
  .footnote { margin: 1.5rem 0 0; font-size: 0.8125rem; color: var(--oc-text-weak); }
  .spinner { animation: oc-spin 0.8s linear infinite; transform-origin: center; }
  @keyframes oc-spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .spinner { animation: none; } }
`

// OpenBots wordmark — matching geometry in packages/openbots/ui/src/components/logo.tsx (Logo).
const WORDMARK = `<svg class="wordmark" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 234 42" fill="none" aria-label="OpenBots" role="img">
        <path d="M18 30H6V18H18V30Z" fill="var(--oc-icon-weak)" />
        <path d="M18 12H6V30H18V12ZM24 36H0V6H24V36Z" fill="var(--oc-icon-base)" />
        <path d="M48 30H36V18H48V30Z" fill="var(--oc-icon-weak)" />
        <path d="M36 30H48V12H36V30ZM54 36H36V42H30V6H54V36Z" fill="var(--oc-icon-base)" />
        <path d="M84 24V30H66V24H84Z" fill="var(--oc-icon-weak)" />
        <path d="M84 24H66V30H84V36H60V6H84V24ZM66 18H78V12H66V18Z" fill="var(--oc-icon-base)" />
        <path d="M108 36H96V18H108V36Z" fill="var(--oc-icon-weak)" />
        <path d="M108 12H96V36H90V6H108V12ZM114 36H108V12H114V36Z" fill="var(--oc-icon-base)" />
        <path d="M138 30H126V18H138V30Z" fill="var(--oc-icon-weak)" />
        <path d="M138 12H126V30H138V12ZM144 36H120V0H126V12H144V36Z" fill="var(--oc-icon-strong)" />
        <path d="M168 30H156V18H168V30Z" fill="var(--oc-icon-weak)" />
        <path d="M168 12H156V30H168V12ZM174 36H150V6H174V36Z" fill="var(--oc-icon-strong)" />
        <path d="M198 30H186V18H198V30Z" fill="var(--oc-icon-weak)" />
        <path d="M198 6V12H204V18H198V30H192V18H186V12H192V6H198ZM198 36H186V30H198V36Z" fill="var(--oc-icon-strong)" />
        <path d="M234 30H216V18H234V30Z" fill="var(--oc-icon-weak)" />
        <path d="M234 6H210V24H228V30H210V36H234V18H216V12H234V6Z" fill="var(--oc-icon-strong)" />
      </svg>`

const ICON_CHECK = `<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9" /><path d="m8.5 12.5 2.4 2.4 4.6-5.4" /></svg>`

const ICON_CROSS = `<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9" /><path d="m9 9 6 6m0-6-6 6" /></svg>`

const ICON_SPINNER = `<svg class="spinner" viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9" opacity="0.2" /><path d="M21 12a9 9 0 0 0-9-9" /></svg>`
