import { app, BrowserWindow, desktopCapturer, ipcMain, WebContentsView } from "electron"
import { createServer } from "node:http"
import path from "node:path"
import { fileURLToPath } from "node:url"
import type { BridgeLayout } from "@openbots/gui-extensions/sdk/bridge"
import { createEmbeds } from "../../../src/main/extension/embeds"
import type { Instance } from "../../../src/main/extension/lifecycle"

/**
 * The embedded browser's host side, driven without the app: the production embed manager places a
 * real Chromium page where the real chat card asks for it. Only the tool call that would normally
 * render the card is replaced.
 */
const here = path.dirname(fileURLToPath(import.meta.url))
const fixture = createServer((request, response) => {
  if (request.url === "/fixture") {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" })
    response.end(`<!doctype html>
      <html>
        <head><title>Harness fixture</title></head>
        <body style="margin:0;font:16px system-ui;background:#1b3b6f;color:#f2f7ff;height:4000px">
          <main style="padding:12px;font-size:28px">HARNESS FIXTURE PAGE</main>
          <div style="padding:0 12px">
            <button id="hit" style="font:16px system-ui;padding:8px 16px" onclick="document.getElementById('out').textContent = 'clicked ' + (Number(document.getElementById('out').dataset.count || 0) + 1)">Press me</button>
            <p id="out" data-count="0">idle</p>
            <input id="field" placeholder="type here" style="font:16px system-ui;padding:8px" />
            <p id="typed">untyped</p>
          </div>
          <script>
            document.getElementById("field").addEventListener("input", (event) => {
              document.getElementById("typed").textContent = "typed:" + event.target.value
            })
          </script>
        </body>
      </html>`)

    return
  }

  response.writeHead(404).end()
})

const embeds = createEmbeds()
// SAFETY: the embed manager only stores the owner and compares it by identity in releaseOwner.
const owner = { id: "harness", contribute: () => () => {} } as unknown as Instance
const views = new Map<
  string,
  { id: string; view: WebContentsView; show: (visible: boolean) => void; dispose: () => void }
>()

let window: BrowserWindow | undefined

async function start() {
  await new Promise<void>((resolve) => fixture.listen(0, "127.0.0.1", resolve))
  const address = fixture.address()
  const port = typeof address === "object" && address ? address.port : 0

  window = new BrowserWindow({
    width: 1000,
    height: 760,
    show: true,
    webPreferences: {
      preload: path.join(here, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  await window.loadFile(path.join(here, "../renderer/index.html"))

  ipcMain.handle("harness:fixture", () => `http://127.0.0.1:${port}/fixture`)
  ipcMain.handle("harness:open", async (_event, tabID: string) => {
    if (!window) throw new Error("harness window is gone")

    const existing = views.get(tabID)
    if (existing) return existing.id

    const view = new WebContentsView({
      webPreferences: { partition: `harness-${tabID}`, contextIsolation: true, nodeIntegration: false, sandbox: true },
    })
    // A hidden page keeps a desktop-sized viewport until the card lays it out.
    view.setBounds({ x: 0, y: 0, width: 1000, height: 700 })
    await view.webContents.loadURL(`http://127.0.0.1:${port}/fixture`)

    const embed = embeds.create(owner, view, window)
    views.set(tabID, { id: embed.id, view, show: embed.show, dispose: () => embed.dispose() })
    // The extension does this when the page has a document; the embed stays hidden until then.
    embed.show(true)

    return embed.id
  })
  ipcMain.handle("harness:embed", (_event, id: string, layout: BridgeLayout) => {
    if (!window) return
    embeds.layout(window.id, id, layout)
  })
  ipcMain.handle("harness:release", (_event, id: string) => {
    if (!window) return
    embeds.release(window.id, id)
  })
  ipcMain.handle("harness:state", (_event, id: string) => {
    const entry = [...views.values()].find((item) => item.id === id)
    if (!entry || entry.view.webContents.isDestroyed()) return undefined

    return {
      bounds: entry.view.getBounds(),
      visible: entry.view.getVisible(),
      url: entry.view.webContents.getURL(),
      title: entry.view.webContents.getTitle(),
    }
  })
  ipcMain.handle("harness:capture", async (_event, id: string) => {
    const entry = [...views.values()].find((item) => item.id === id)
    if (!entry) return undefined

    const image = await entry.view.webContents.capturePage()

    return image.isEmpty() ? undefined : image.toPNG().toString("base64")
  })
  // The window as the user sees it, with the native page composited over the card.
  ipcMain.handle("harness:window-shot", async () => {
    if (!window) return undefined
    const [width = 0, height = 0] = window.getContentSize()
    const sources = await desktopCapturer.getSources({
      types: ["window"],
      thumbnailSize: { width, height },
      fetchWindowIcons: false,
    })
    // Match this window only: any other Electron app on the machine is a different source.
    const source = sources.find((item) => item.id === window!.getMediaSourceId())
    const image = source?.thumbnail

    return image && !image.isEmpty() ? image.toPNG().toString("base64") : undefined
  })
  ipcMain.handle("harness:resize", (_event, width: number, height: number) => {
    window?.setContentSize(width, height)
  })
  ipcMain.handle("harness:zoom", (_event, factor: number) => {
    window?.webContents.setZoomFactor(factor)
  })
  ipcMain.handle("harness:view-eval", async (_event, id: string, script: string) => {
    const entry = [...views.values()].find((item) => item.id === id)

    return entry ? entry.view.webContents.executeJavaScript(script) : undefined
  })
  // The same input path a user's mouse and keyboard take into the page.
  ipcMain.handle("harness:click", async (_event, id: string, x: number, y: number) => {
    const entry = [...views.values()].find((item) => item.id === id)
    if (!entry) return
    const contents = entry.view.webContents
    const point = { x, y }
    contents.focus()
    contents.sendInputEvent({ type: "mouseDown", ...point, button: "left", clickCount: 1 })
    contents.sendInputEvent({ type: "mouseUp", ...point, button: "left", clickCount: 1 })
  })
  ipcMain.handle("harness:type", async (_event, id: string, text: string) => {
    const entry = [...views.values()].find((item) => item.id === id)
    if (!entry) return
    for (const character of text) entry.view.webContents.sendInputEvent({ type: "char", keyCode: character })
  })
  ipcMain.handle("harness:views", () => [...views.values()].map((item) => item.id))
  ipcMain.handle("harness:close", (_event, tabID: string) => {
    const entry = views.get(tabID)
    if (!entry) return

    views.delete(tabID)
    entry.dispose()
    if (!entry.view.webContents.isDestroyed()) entry.view.webContents.close()
  })
}

app.whenReady().then(start)

app.on("window-all-closed", () => {
  views.forEach((entry) => entry.dispose())
  views.clear()
  app.quit()
})
