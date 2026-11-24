/** A minimal ZIP writer and reader for Office Open XML packages. */
export * as DocumentZip from "./zip.js"

export type Entry = { readonly name: string; readonly data: Uint8Array }

const encoder = new TextEncoder()

/** Writes a deflated ZIP archive. Names are UTF-8 and every entry is deflated. */
export function write(entries: ReadonlyArray<Entry>): Uint8Array {
  if (entries.length === 0) throw new Error("A ZIP archive needs at least one entry")
  if (entries.length > 0xffff) throw new Error("A ZIP archive cannot hold more than 65535 entries")
  const names = new Set<string>()
  const locals: Uint8Array[] = []
  const centrals: Uint8Array[] = []
  let offset = 0
  for (const entry of entries) {
    if (!entry.name || entry.name.length > 255) throw new Error(`Invalid ZIP entry name: ${entry.name}`)
    if (names.has(entry.name)) throw new Error(`Duplicate ZIP entry: ${entry.name}`)
    names.add(entry.name)
    const name = encoder.encode(entry.name)
    const raw = entry.data
    const compressed = new Uint8Array(Bun.deflateSync(new Uint8Array(raw), { windowBits: -15 }))
    if (compressed.length >= raw.length) {
      // Stored entries are valid for tiny XML parts and avoid growing them.
      const local = localHeader(name, raw, raw, 0, 0)
      const central = centralHeader(name, raw, raw.length, 0, 0, offset)
      locals.push(local)
      centrals.push(central)
      offset += local.length
      continue
    }
    const crc = Bun.hash.crc32(raw)
    const local = localHeader(name, compressed, raw, crc, 8)
    const central = centralHeader(name, compressed, raw.length, crc, 8, offset)
    locals.push(local)
    centrals.push(central)
    offset += local.length
  }
  const centralSize = centrals.reduce((size, part) => size + part.length, 0)
  const end = new Uint8Array(22)
  const view = new DataView(end.buffer)
  view.setUint32(0, 0x06054b50, true)
  view.setUint16(8, entries.length, true)
  view.setUint16(10, entries.length, true)
  view.setUint32(12, centralSize, true)
  view.setUint32(16, offset, true)
  return concat([...locals, ...centrals, end])
}

function localHeader(name: Uint8Array, data: Uint8Array, raw: Uint8Array, crc: number, method: number) {
  const header = new Uint8Array(30 + name.length + data.length)
  const view = new DataView(header.buffer)
  view.setUint32(0, 0x04034b50, true)
  view.setUint16(4, 20, true)
  view.setUint16(6, 0x0800, true)
  view.setUint16(8, method, true)
  view.setUint32(14, crc, true)
  view.setUint32(18, data.length, true)
  view.setUint32(22, raw.length, true)
  view.setUint16(26, name.length, true)
  header.set(name, 30)
  header.set(data, 30 + name.length)
  return header
}

function centralHeader(
  name: Uint8Array,
  data: Uint8Array,
  uncompressedSize: number,
  crc: number,
  method: number,
  offset: number,
) {
  const header = new Uint8Array(46 + name.length)
  const view = new DataView(header.buffer)
  view.setUint32(0, 0x02014b50, true)
  view.setUint16(4, 20, true)
  view.setUint16(6, 20, true)
  view.setUint16(8, 0x0800, true)
  view.setUint16(10, method, true)
  view.setUint32(16, crc, true)
  view.setUint32(20, data.length, true)
  view.setUint32(24, uncompressedSize, true)
  view.setUint16(28, name.length, true)
  view.setUint32(42, offset, true)
  header.set(name, 46)
  return header
}

function concat(parts: ReadonlyArray<Uint8Array>) {
  const total = parts.reduce((size, part) => size + part.length, 0)
  const result = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    result.set(part, offset)
    offset += part.length
  }
  return result
}

/** Reads one entry out of a ZIP archive: stored or deflated, both common in DOCX packages. */
export function readEntry(bytes: Uint8Array, wanted: string): Uint8Array | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const limit = Math.max(0, bytes.length - 66_000)
  let eocd = -1
  for (let offset = bytes.length - 22; offset >= limit; offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50) {
      eocd = offset
      break
    }
  }
  if (eocd < 0) throw new Error("Not a zip archive")

  const entries = view.getUint16(eocd + 10, true)
  let offset = view.getUint32(eocd + 16, true)
  for (let index = 0; index < entries; index += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50) throw new Error("Corrupt zip central directory")
    const flags = view.getUint16(offset + 8, true)
    const method = view.getUint16(offset + 10, true)
    const compressedSize = view.getUint32(offset + 20, true)
    const nameLength = view.getUint16(offset + 28, true)
    const extraLength = view.getUint16(offset + 30, true)
    const commentLength = view.getUint16(offset + 32, true)
    const localOffset = view.getUint32(offset + 42, true)
    const name = new TextDecoder().decode(bytes.subarray(offset + 46, offset + 46 + nameLength))
    offset += 46 + nameLength + extraLength + commentLength
    if (name !== wanted) continue
    if ((flags & 0x0001) !== 0) throw new Error("Encrypted ZIP entries are not supported")
    if (view.getUint32(localOffset, true) !== 0x04034b50) throw new Error("Corrupt zip local header")
    const localName = view.getUint16(localOffset + 26, true)
    const localExtra = view.getUint16(localOffset + 28, true)
    const start = localOffset + 30 + localName + localExtra
    const data = bytes.subarray(start, start + compressedSize)
    if (method === 0) return data
    if (method === 8) return inflateRaw(data)
    throw new Error(`Unsupported zip compression method ${method}`)
  }
  return undefined
}

function inflateRaw(bytes: Uint8Array) {
  // Copy so the slice owns an ArrayBuffer: Bun's zlib input type rejects a shared backing store.
  const copy = new Uint8Array(bytes)
  try {
    return Bun.inflateSync(copy, { windowBits: -15 })
  } catch {
    // Some writers emit a zlib-wrapped stream despite the method; accept either.
    return Bun.inflateSync(copy)
  }
}
