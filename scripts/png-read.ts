// PNG（8 ビット RGBA、インターレースなし）を画素に開く。鳥の素材を読む道具（birds.ts・bird-stills.ts）が使う
import { readFileSync } from "node:fs"
import { inflateSync } from "node:zlib"

export interface Raster {
  w: number
  h: number
  data: Uint8Array // RGBA
}

export function decode(path: string): Raster {
  const b = readFileSync(path)
  let o = 8
  let w = 0
  let h = 0
  const idat: Buffer[] = []
  while (o < b.length) {
    const len = b.readUInt32BE(o)
    const type = b.toString("ascii", o + 4, o + 8)
    if (type === "IHDR") {
      w = b.readUInt32BE(o + 8)
      h = b.readUInt32BE(o + 12)
      if (b[o + 16] !== 8 || b[o + 17] !== 6 || b[o + 20] !== 0)
        throw new Error(`${path}: 8 ビット RGBA の飛ばし読みなしだけ読めます`)
    }
    if (type === "IDAT") idat.push(b.subarray(o + 8, o + 8 + len))
    o += 12 + len
  }
  const raw = inflateSync(Buffer.concat(idat))
  const stride = w * 4
  const out = new Uint8Array(h * stride)
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)] as number
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x] as number
      const a = x >= 4 ? (out[y * stride + x - 4] as number) : 0
      const u = y > 0 ? (out[(y - 1) * stride + x] as number) : 0
      const c = x >= 4 && y > 0 ? (out[(y - 1) * stride + x - 4] as number) : 0
      let r: number
      if (f === 0) r = v
      else if (f === 1) r = v + a
      else if (f === 2) r = v + u
      else if (f === 3) r = v + ((a + u) >> 1)
      else {
        const p = a + u - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - u)
        const pc = Math.abs(p - c)
        r = v + (pa <= pb && pa <= pc ? a : pb <= pc ? u : c)
      }
      out[y * stride + x] = r & 255
    }
  }
  return { w, h, data: out }
}
