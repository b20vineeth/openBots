/**
 * Windows console children write their standard streams in the OEM code page, not UTF-8: with no
 * console attached, `cmd` and Windows PowerShell encode to the system code page (measured as IBM437
 * on a US host, where `ä` arrives as 0x84). Native tools such as git and node write UTF-8 instead.
 * A capture is therefore decoded as UTF-8 when it is valid UTF-8, and as the OEM code page when it
 * is not. Characters the code page cannot represent are already `?` in the bytes: the child lost
 * them, so decoding cannot restore them.
 */

// Code pages 437 and 866 are the OEM pages this decoding must get exactly right; a different
// Western page (850, 865) shares the accented letters with 437, so it decodes the same way.
const CP437 =
  "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00A0"
const CP866 =
  "АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдежзийклмноп░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀рстуфхцчшщъыьэюяЁёЄєЇїЎў°∙·√ⁿ²■\u00A0"

/** The system OEM code page, which is what a console child encodes to without a console. */
export const consoleCodePage = (() => {
  const read = () => {
    if (process.platform !== "win32") return 0
    const result = Bun.spawnSync(["chcp"], { stdout: "pipe", stderr: "ignore", windowsHide: true })
    if (result.exitCode !== 0) return 0
    const match = /(\d{3,5})/.exec(result.stdout.toString("latin1"))
    return match?.[1] ? Number(match[1]) : 0
  }
  let cached: number | undefined
  return () => {
    cached ??= read() || 437
    return cached
  }
})()

/** Decodes one capture of a child's standard output, whatever encoding it was written in. */
export function decodeConsoleOutput(bytes: Uint8Array, codePage = consoleCodePage()): string {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder().decode(bytes.subarray(3))
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2))
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2))
  const utf8 = decodeUtf8(bytes)
  if (utf8 !== undefined) return utf8
  // Only Windows children write the OEM code page; elsewhere invalid UTF-8 stays replacement text.
  if (process.platform !== "win32") return new TextDecoder().decode(bytes)
  if (codePage === 1252) return new TextDecoder("windows-1252").decode(bytes)
  const table = codePage === 866 ? CP866 : CP437
  return Array.from(bytes, (byte) => String.fromCharCode(byte < 0x80 ? byte : table.charCodeAt(byte - 0x80))).join("")
}

/**
 * Strict decoding, so a capture that is not UTF-8 is recognised rather than turned into a string of
 * replacement characters. Invalid UTF-8 is the expected case here, not an error path.
 */
function decodeUtf8(bytes: Uint8Array) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    return undefined
  }
}
