// Windows の画面に打ち、絵を読む（user32・gdi32）
import { dlopen, FFIType, ptr } from "bun:ffi"
import { writeFileSync } from "node:fs"
import { deflateSync } from "node:zlib"
import { needHosted } from "./hosted"
import type { Input, Key, Picture } from "./input"

const { i32, u32, u64, pointer } = FFIType
const load = () => ({
  user: dlopen("user32.dll", {
    SendInput: { args: [u32, pointer, i32], returns: u32 },
    SetCursorPos: { args: [i32, i32], returns: i32 },
    GetSystemMetrics: { args: [i32], returns: i32 },
    SetProcessDPIAware: { args: [], returns: i32 },
    FindWindowW: { args: [pointer, pointer], returns: u64 },
    IsWindowVisible: { args: [u64], returns: i32 },
    ShowWindow: { args: [u64, i32], returns: i32 },
    MoveWindow: { args: [u64, i32, i32, i32, i32, i32], returns: i32 },
    SetForegroundWindow: { args: [u64], returns: i32 },
    GetDC: { args: [u64], returns: u64 },
    ReleaseDC: { args: [u64, u64], returns: i32 },
  }).symbols,
  gdi: dlopen("gdi32.dll", {
    CreateCompatibleDC: { args: [u64], returns: u64 },
    CreateCompatibleBitmap: { args: [u64, i32, i32], returns: u64 },
    SelectObject: { args: [u64, u64], returns: u64 },
    BitBlt: { args: [u64, i32, i32, i32, i32, u64, i32, i32, u32], returns: i32 },
    GetDIBits: { args: [u64, u64, u32, u32, pointer, pointer, u32], returns: i32 },
    DeleteObject: { args: [u64], returns: i32 },
    DeleteDC: { args: [u64], returns: i32 },
  }).symbols,
})

const ALT = 0x12
const HELD = [0x11, 0x10] // Ctrl・Shift
const F4 = 0x73
const KEYS: Record<Key, number> = { enter: 0x0d, escape: 0x1b, tab: 0x09, down: 0x28, end: 0x23 }
const EXTENDED = [0x28, 0x23]
// WSL の画面（xvfb.ts）と同じ大きさ。同じ場所を押せる
const WIDTH = 1280
const HEIGHT = 850
const UP = 2
const UNICODE = 4
const SIZE = 40 // INPUT（x64）

// 32 ビットの色（BGRA、上から下へ）を png にする
export function png(w: number, h: number, bgra: Uint8Array): Buffer {
  const rows = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0, o = 0; y < h; y++) {
    rows[o++] = 0
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      rows[o++] = bgra[i + 2] as number
      rows[o++] = bgra[i + 1] as number
      rows[o++] = bgra[i] as number
    }
  }
  const part = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(Bun.hash.crc32(body), body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w, 0)
  head.writeUInt32BE(h, 4)
  head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), part("IHDR", head), part("IDAT", deflateSync(rows)), part("IEND", Buffer.alloc(0))])
}

export function windowsInput(): Input {
  needHosted()
  const { user, gdi } = load()
  user.SetProcessDPIAware()
  const send = (events: Buffer[]) => {
    const all = Buffer.concat(events)
    const sent = user.SendInput(events.length, ptr(all), SIZE)
    if (sent !== events.length) throw new Error(`キーやマウスを送れない（${sent}/${events.length}）`)
  }
  const key = (vk: number, scan: number, flags: number) => {
    const b = Buffer.alloc(SIZE)
    b.writeUInt32LE(1, 0)
    b.writeUInt16LE(vk, 8)
    b.writeUInt16LE(scan, 10)
    b.writeUInt32LE(flags, 12)
    return b
  }
  const mouse = (flags: number) => {
    const b = Buffer.alloc(SIZE)
    b.writeUInt32LE(flags, 20)
    return b
  }
  // 順に押し、逆の順に離す
  const press = async (...keys: number[]) => {
    const flag = (k: number) => (EXTENDED.includes(k) ? 1 : 0)
    send([...keys.map(k => key(k, 0, flag(k))), ...[...keys].reverse().map(k => key(k, 0, flag(k) | UP))])
    await Bun.sleep(150)
  }
  const size = () => ({ w: user.GetSystemMetrics(0), h: user.GetSystemMetrics(1) })
  const grab = () => {
    const { w, h } = size()
    const dc = user.GetDC(0n)
    const mem = gdi.CreateCompatibleDC(dc)
    const map = gdi.CreateCompatibleBitmap(dc, w, h)
    const old = gdi.SelectObject(mem, map)
    const copied = gdi.BitBlt(mem, 0, 0, w, h, dc, 0, 0, 0x00cc0020)
    gdi.SelectObject(mem, old)
    const head = Buffer.alloc(40)
    head.writeUInt32LE(40, 0)
    head.writeInt32LE(w, 4)
    head.writeInt32LE(-h, 8) // 上から下へ
    head.writeUInt16LE(1, 12)
    head.writeUInt16LE(32, 14)
    const bgra = new Uint8Array(w * h * 4)
    const lines = gdi.GetDIBits(dc, map, 0, h, ptr(bgra), ptr(head), 0)
    gdi.DeleteObject(map)
    gdi.DeleteDC(mem)
    user.ReleaseDC(0n, dc)
    if (!copied || lines !== h) throw new Error("画面を読めない")
    return { w, h, bgra }
  }
  return {
    env: {},
    size,
    async type(text) {
      // サロゲートは 2 つに分けて送る
      for (let i = 0; i < text.length; i++) {
        send([key(0, text.charCodeAt(i), UNICODE), key(0, text.charCodeAt(i), UNICODE | UP)])
        await Bun.sleep(15)
      }
      await Bun.sleep(300)
    },
    key: (name, held) => press(...(held ? HELD : []), KEYS[name]),
    async arrange(title) {
      const name = Buffer.from(`${title}\0`, "utf16le")
      for (let i = 0; i < 240; i++) {
        const w = user.FindWindowW(null, ptr(name))
        if (w && user.IsWindowVisible(w)) {
          user.ShowWindow(w, 9) // 最大にした窓を戻す
          user.MoveWindow(w, 0, 0, WIDTH, HEIGHT, 1)
          user.SetForegroundWindow(w)
          await Bun.sleep(500)
          return
        }
        await Bun.sleep(500)
      }
      throw new Error(`「${title}」の窓が出ない`)
    },
    close: () => press(ALT, F4),
    async click(x, y) {
      user.SetCursorPos(x, y)
      await Bun.sleep(50)
      send([mouse(2)])
      await Bun.sleep(50)
      send([mouse(4)])
      await Bun.sleep(200)
    },
    picture(): Picture {
      const { w, h, bgra } = grab()
      const gray = new Uint8Array(w * h)
      for (let i = 0; i < gray.length; i++) gray[i] = ((bgra[i * 4] as number) * 29 + (bgra[i * 4 + 1] as number) * 150 + (bgra[i * 4 + 2] as number) * 77) >> 8
      return { w, h, gray }
    },
    save(file) {
      const { w, h, bgra } = grab()
      writeFileSync(file, png(w, h, bgra))
    },
  }
}
