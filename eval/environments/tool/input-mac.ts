// Mac の画面に打ち、絵を読む（CoreGraphics・screencapture）
import { dlopen, FFIType, ptr } from "bun:ffi"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { needHosted } from "./hosted"
import type { Input, Key, Picture } from "./input"

const { bool, f64, u16, u32, u64, pointer, void: none } = FFIType
const load = () =>
  dlopen("/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices", {
    CGMainDisplayID: { args: [], returns: u32 },
    CGDisplayPixelsWide: { args: [u32], returns: u64 },
    CGDisplayPixelsHigh: { args: [u32], returns: u64 },
    CGEventCreateKeyboardEvent: { args: [pointer, u16, bool], returns: pointer },
    CGEventKeyboardSetUnicodeString: { args: [pointer, u64, pointer], returns: none },
    CGEventSetFlags: { args: [pointer, u64], returns: none },
    // CGPoint は小数 2 つの組で、arm64 では小数の引数 2 つと同じに渡る
    CGEventCreateMouseEvent: { args: [pointer, u32, f64, f64, u32], returns: pointer },
    CGEventPost: { args: [u32, pointer], returns: none },
    CFRelease: { args: [pointer], returns: none },
    AXIsProcessTrusted: { args: [], returns: bool },
    CGPreflightPostEventAccess: { args: [], returns: bool },
    CGPreflightScreenCaptureAccess: { args: [], returns: bool },
  }).symbols

const COMMAND = 0x100000n
const SHIFT = 0x20000n
const Q = 12
const KEYS: Record<Key, number> = { enter: 36, escape: 53 }
// 窓は画面いっぱいに出るので、押す場所は、GitHub の機械のこの大きさの画面で決めてある
const SCREEN = { w: 1024, h: 768 }

// sips が書く bmp（24 か 32 ビット）を灰色の濃さで読む
export function readBmp(b: Buffer): Picture {
  if (b.toString("latin1", 0, 2) !== "BM") throw new Error("bmp でない")
  const from = b.readUInt32LE(10)
  const w = b.readInt32LE(18)
  const tall = b.readInt32LE(22) // 正なら下から上へ
  const h = Math.abs(tall)
  const bytes = b.readUInt16LE(28) / 8
  if (bytes !== 3 && bytes !== 4) throw new Error(`読めない bmp（${bytes * 8} ビット）`)
  const line = Math.ceil((w * bytes) / 4) * 4
  const gray = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    const at = from + (tall > 0 ? h - 1 - y : y) * line
    for (let x = 0; x < w; x++) {
      const i = at + x * bytes
      gray[y * w + x] = ((b[i] as number) * 29 + (b[i + 1] as number) * 150 + (b[i + 2] as number) * 77) >> 8
    }
  }
  return { w, h, gray }
}

// この道具に OS の許しがあるか
export const macAllows = (): Record<string, boolean> => {
  const c = load()
  return { accessibility: c.AXIsProcessTrusted(), post: c.CGPreflightPostEventAccess(), capture: c.CGPreflightScreenCaptureAccess() }
}

export function macInput(): Input {
  needHosted()
  const c = load()
  const size = () => ({ w: Number(c.CGDisplayPixelsWide(c.CGMainDisplayID())), h: Number(c.CGDisplayPixelsHigh(c.CGMainDisplayID())) })
  const now = size()
  if (now.w !== SCREEN.w || now.h !== SCREEN.h) throw new Error(`画面が ${now.w}×${now.h}。押す場所は ${SCREEN.w}×${SCREEN.h} で決めてあるので、programs の window を直す`)
  const post = (event: ReturnType<typeof c.CGEventCreateKeyboardEvent>) => {
    if (!event) throw new Error("キーやマウスの知らせを作れない")
    c.CGEventPost(0, event)
    c.CFRelease(event)
  }
  const press = async (code: number, flags: bigint, text?: string) => {
    for (const down of [true, false]) {
      const e = c.CGEventCreateKeyboardEvent(null, code, down)
      if (e && text) c.CGEventKeyboardSetUnicodeString(e, text.length, ptr(new Uint16Array([...text].flatMap(t => Array.from(t, (_, i) => t.charCodeAt(i))))))
      if (e) c.CGEventSetFlags(e, flags)
      post(e)
      await Bun.sleep(text ? 10 : 80)
    }
  }
  const shoot = (file: string) => {
    const r = Bun.spawnSync(["/usr/sbin/screencapture", "-x", file], { stderr: "pipe" })
    if (r.exitCode !== 0) throw new Error(`画面を読めない: ${r.stderr}`)
  }
  return {
    env: {},
    size,
    async type(text) {
      for (const one of text) {
        await press(0, 0n, one)
        await Bun.sleep(10)
      }
      await Bun.sleep(300)
    },
    key: (name, held) => press(KEYS[name], held ? COMMAND | SHIFT : 0n),
    // 端末から起動したアプリは、窓を出さずに待つことがある。Dock から押したのと同じに、もう一度開く
    async arrange(_, exe) {
      for (let i = 0; ; i++) {
        await Bun.sleep(3_000)
        const r = Bun.spawnSync(["/usr/bin/open", exe.split("/Contents/")[0] as string], { stdout: "ignore", stderr: "pipe" })
        if (r.exitCode === 0) break
        // 起動の途中のアプリは断る
        if (i === 10) throw new Error(`open: ${r.stderr}`)
      }
      await Bun.sleep(3_000)
    },
    close: () => press(Q, COMMAND),
    async click(x, y) {
      for (const kind of [5, 1, 2]) {
        post(c.CGEventCreateMouseEvent(null, kind, x, y, 0)) // 動かす・押す・離す
        await Bun.sleep(50)
      }
      await Bun.sleep(200)
    },
    picture() {
      const dir = mkdtempSync(join(tmpdir(), "shot-"))
      try {
        shoot(join(dir, "a.png"))
        const r = Bun.spawnSync(["/usr/bin/sips", "-s", "format", "bmp", join(dir, "a.png"), "--out", join(dir, "a.bmp")], { stdout: "ignore", stderr: "pipe" })
        if (r.exitCode !== 0) throw new Error(`絵を読めない: ${r.stderr}`)
        return readBmp(readFileSync(join(dir, "a.bmp")))
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
    save: shoot,
  }
}
