/**
 * Saving a visualization never leaves the renderer: an export becomes a blob the platform downloads
 * like any other file, so the desktop's own save dialog, permissions and filename handling apply.
 */

export function downloadText(content: string, filename: string, mime: string) {
  download(new Blob([content], { type: mime }), filename)
}

export function downloadDataUrl(url: string, filename: string) {
  const comma = url.indexOf(",")
  const meta = url.slice(0, comma)
  const body = url.slice(comma + 1)
  const mime = meta.slice(meta.indexOf(":") + 1, meta.indexOf(";"))
  const binary = meta.includes("base64")

  download(new Blob([binary ? decode(body) : decodeURIComponent(body)], { type: mime || "image/png" }), filename)
}

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  link.rel = "noopener"
  link.style.display = "none"
  document.body.appendChild(link)
  link.click()
  link.remove()
  // The download reads the blob asynchronously, so the URL is released on the next task.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Rasterises one rendered SVG, so a PNG matches the preview exactly. */
export async function svgToPng(svg: string, options: { scale: number; background: string }): Promise<string> {
  const image = new Image()
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`

  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve()
    image.onerror = () => reject(new Error("The diagram could not be rasterised."))
    image.src = url
  })

  const width = image.naturalWidth || 800
  const height = image.naturalHeight || 600
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, Math.round(width * options.scale))
  canvas.height = Math.max(1, Math.round(height * options.scale))

  const context = canvas.getContext("2d")

  if (!context) throw new Error("This window cannot render a PNG export.")

  context.fillStyle = options.background
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(image, 0, 0, canvas.width, canvas.height)

  return canvas.toDataURL("image/png")
}

function decode(value: string) {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)

  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)

  return bytes
}
