// プラグインが配る静止画。拡張子に合う形式だけを画像として渡す。PNG と WebP はチャンクをたどり、動画を除く。
// 画像の復号はブラウザの img に任せ、検査したバイト列だけを描かせる。
import { NO_PLUGIN_FILE_URL } from "../core/assets"
import { pluginFileUrl } from "./plugin-files"

function still(data: DataView, webp: boolean) {
  for (let pos = webp ? 12 : 8; pos + 8 <= data.byteLength; ) {
    const size = data.getUint32(pos + (webp ? 4 : 0), webp)
    const kind = data.getUint32(pos + (webp ? 0 : 4))
    if (webp) {
      if (kind === 0x414e494d || kind === 0x414e4d46) return false // ANIM, ANMF
      if (kind === 0x56503858 && (!size || pos + 8 >= data.byteLength || data.getUint8(pos + 8) & 2)) return false // VP8X
    } else {
      if (kind === 0x6163544c || kind === 0x6663544c || kind === 0x66644154) return false // acTL, fcTL, fdAT
      if (kind === 0x49454e44) return size === 0 && pos + 12 === data.byteLength // IEND
    }
    pos += webp ? 8 + size + (size % 2) : 12 + size
    if (webp && pos === data.byteLength) return true
  }
  return false
}

export function stillImage(bytes: ArrayBuffer, file: string) {
  if (bytes.byteLength < 12) return
  const d = new DataView(bytes)
  if (/\.jpe?g$/.test(file) && d.getUint16(0) === 0xffd8 && d.getUint8(2) === 0xff)
    return new Blob([bytes], { type: "image/jpeg" })
  if (file.endsWith(".png") && d.getUint32(0) === 0x89504e47 && d.getUint32(4) === 0x0d0a1a0a && still(d, false))
    return new Blob([bytes], { type: "image/png" })
  if (
    file.endsWith(".webp") &&
    d.getUint32(0) === 0x52494646 &&
    d.getUint32(8) === 0x57454250 &&
    d.getUint32(4, true) + 8 === bytes.byteLength &&
    still(d, true)
  )
    return new Blob([bytes], { type: "image/webp" })
}

export async function readPluginImage(plugin: string, file: string, get: (url: string) => Promise<Response>) {
  const url = pluginFileUrl(plugin, file)
  if (url === NO_PLUGIN_FILE_URL) return
  const response = await get(url)
  if (!response.ok || response.redirected) return
  return stillImage(await response.arrayBuffer(), file)
}
