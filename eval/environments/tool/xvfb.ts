// 道具だけの画面（Xvfb）に、人の代わりにキーとマウスで打つ。利用者の画面（DISPLAY）にはつながない
import { dlopen, FFIType, JSCallback, ptr, read } from "bun:ffi"
import { existsSync, mkdirSync } from "node:fs"

export const WIDTH = 1280
export const HEIGHT = 850

export interface Screen {
  display: string
  // アプリに渡す、画面につなぐ環境変数。利用者の画面や D-Bus の物は入れない
  env: Record<string, string>
  type(text: string): Promise<void>
  key(name: keyof typeof KEYS, ctrl?: boolean): Promise<void>
  click(x: number, y: number): Promise<void>
  // 絵が動かなくなるまで待つ（文字カーソルの点滅は数えない）
  settled(): Promise<void>
  // 点 (x, y) のまわりが暗く（または明るく）なるまで待つ。ボタンや問いが出たかを、その色で見る
  until(x: number, y: number, shade: "dark" | "light", limit?: number): Promise<void>
  // points を順に押し、点 (x, y) が shade になるまで、何度か押し直す（機械が混んでいると、アプリが受け付ける前に押してしまう）
  clickUntil(points: [number, number][], x: number, y: number, shade: "dark" | "light"): Promise<void>
  close(): Promise<void> // 窓の × を押したのと同じ知らせを、アプリに送る
  save(file: string): void // 今の画面を png に残す
}

export const KEYS = { enter: 36, escape: 9, tab: 23, down: 116, end: 115 }
const CTRL = 37
const BACKSPACE = 22
// 文字を割り当てるキー。修飾キーと上の KEYS は使わない
export const FREE = [...range(10, 21), ...range(24, 35), ...range(38, 49), ...range(51, 61), ...range(67, 76), ...range(79, 91)]

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i)
}

const { i32, i64, u32, u64, pointer, cstring } = FFIType
const load = () => ({
  x: dlopen("libX11.so.6", {
    XOpenDisplay: { args: [cstring], returns: pointer },
    XDefaultRootWindow: { args: [pointer], returns: u64 },
    XSetErrorHandler: { args: [pointer], returns: pointer },
    XQueryTree: { args: [pointer, u64, pointer, pointer, pointer, pointer], returns: i32 },
    XGetGeometry: { args: [pointer, u64, pointer, pointer, pointer, pointer, pointer, pointer, pointer], returns: i32 },
    XSetInputFocus: { args: [pointer, u64, i32, u64], returns: i32 },
    XChangeKeyboardMapping: { args: [pointer, i32, i32, pointer, i32], returns: i32 },
    XInternAtom: { args: [pointer, cstring, i32], returns: u64 },
    XSendEvent: { args: [pointer, u64, i32, i64, pointer], returns: i32 },
    XFree: { args: [pointer], returns: i32 },
    XSync: { args: [pointer, i32], returns: i32 },
  }).symbols,
  t: dlopen("libXtst.so.6", {
    XTestFakeKeyEvent: { args: [pointer, u32, i32, u64], returns: i32 },
    XTestFakeButtonEvent: { args: [pointer, u32, i32, u64], returns: i32 },
    XTestFakeMotionEvent: { args: [pointer, i32, i32, i32, u64], returns: i32 },
  }).symbols,
})

// 文字の X のキーの番号（ASCII はそのまま、ほかは Unicode の決まり）
export const keysym = (c: string): number => {
  const n = c.codePointAt(0) ?? 0
  return n < 0x100 ? n : 0x01000000 + n
}

// 画面を立てる。env は、片付けのときに見分けるための物（MATOMEZU_HOME）を含める。run は試しのフォルダの中の置き場
export async function openScreen(env: Record<string, string>, run: string): Promise<Screen> {
  let n = 90
  while (existsSync(`/tmp/.X11-unix/X${n}`) || existsSync(`/tmp/.X${n}-lock`)) n++
  const display = `:${n}`
  Bun.spawn(["Xvfb", display, "-screen", "0", `${WIDTH}x${HEIGHT}x24`, "-nolisten", "tcp"], {
    env,
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
    detached: true,
  })
  for (let i = 0; i < 50 && !existsSync(`/tmp/.X11-unix/X${n}`); i++) await Bun.sleep(100)
  await Bun.sleep(300)
  const { x, t } = load()
  // 閉じた窓を触ったときに、Xlib が道具ごと終わらせないようにする
  const ignore = new JSCallback(() => 0, { args: [pointer, pointer], returns: i32 })
  x.XSetErrorHandler(ignore.ptr)
  const d = x.XOpenDisplay(ptr(Buffer.from(`${display}\0`)))
  if (!d) throw new Error(`画面 ${display} を開けない`)
  const root = x.XDefaultRootWindow(d)
  mkdirSync(run, { recursive: true, mode: 0o700 })

  const sync = async (ms: number) => {
    x.XSync(d, 0)
    await Bun.sleep(ms)
  }
  // ウィンドウマネージャが無いので、いちばん上の大きな窓に、道具がフォーカスを渡す
  const focus = async () => {
    const kids = new BigUint64Array(1)
    const count = new Uint32Array(1)
    const skip = new BigUint64Array(2)
    if (!x.XQueryTree(d, root, ptr(skip), ptr(skip, 8), ptr(kids), ptr(count)) || !kids[0]) throw new Error("窓が無い")
    const list = Number(kids[0]) as ReturnType<typeof ptr>
    let top = 0n
    for (let i = 0; i < (count[0] ?? 0); i++) {
      const w = read.u64(list, i * 8)
      const box = new Uint32Array(8)
      const at = (k: number) => ptr(box, k * 4)
      const r = new BigUint64Array(1)
      if (x.XGetGeometry(d, w, ptr(r), at(0), at(1), at(2), at(3), at(4), at(5)) && (box[2] ?? 0) > 400 && (box[3] ?? 0) > 300) top = w
    }
    x.XFree(list)
    if (!top) throw new Error("大きな窓が無い")
    x.XSetInputFocus(d, top, 1, 0)
    await sync(150)
    return top
  }
  const press = async (code: number) => {
    t.XTestFakeKeyEvent(d, code, 1, 0)
    await sync(8)
    t.XTestFakeKeyEvent(d, code, 0, 0)
    await sync(12)
  }
  // 画面を灰色の濃さ（0〜255）の並びで読む
  const pixels = (filter: string): Uint8Array =>
    Bun.spawnSync(
      ["ffmpeg", "-loglevel", "error", "-f", "x11grab", "-draw_mouse", "0", "-video_size", `${WIDTH}x${HEIGHT}`, "-i", display, "-frames:v", "1", "-vf", `${filter},format=gray`, "-f", "rawvideo", "-"],
    ).stdout
  const screen: Screen = {
    display,
    env: { DISPLAY: display, XDG_RUNTIME_DIR: run, XDG_SESSION_TYPE: "x11", DBUS_SESSION_BUS_ADDRESS: "disabled:" },
    async type(text) {
      await focus()
      const chars = [...new Set(text)]
      if (chars.length > FREE.length) throw new Error(`一度に打てる字の種類は ${FREE.length} まで`)
      const codeOf = new Map(chars.map((c, i) => [c, FREE[i] as number]))
      for (const [c, code] of codeOf) x.XChangeKeyboardMapping(d, code, 1, ptr(new BigUint64Array([BigInt(keysym(c))])), 1)
      await sync(400) // アプリがキーの割り当てを読み直すまで
      // 開き直したアプリは、初めの 1 字を古い割り当てで読む。1 字打って消してから打つ
      if (text !== "") {
        await press(FREE[0] as number)
        await sync(200)
        await press(BACKSPACE)
        await sync(200)
      }
      for (const c of text) await press(codeOf.get(c) as number)
      await sync(300)
    },
    async key(name, ctrl) {
      await focus()
      if (ctrl) t.XTestFakeKeyEvent(d, CTRL, 1, 0)
      await press(KEYS[name])
      if (ctrl) t.XTestFakeKeyEvent(d, CTRL, 0, 0)
      await sync(100)
    },
    async click(px, py) {
      t.XTestFakeMotionEvent(d, -1, px, py, 0)
      await sync(50)
      t.XTestFakeButtonEvent(d, 1, 1, 0)
      await sync(50)
      t.XTestFakeButtonEvent(d, 1, 0, 0)
      await sync(200)
    },
    async settled() {
      let before = pixels("scale=320:-1")
      for (let still = 0, i = 0; still < 3; i++) {
        if (i > 60) throw new Error("画面が落ち着かない")
        await Bun.sleep(500)
        const now = pixels("scale=320:-1")
        const moved = now.filter((v, k) => Math.abs(v - (before[k] ?? 0)) > 24).length
        still = moved < 40 && now.some(v => v > 0) ? still + 1 : 0
        before = now
      }
    },
    async until(px, py, shade, limit = 60_000) {
      const from = performance.now()
      for (;;) {
        const around = pixels(`crop=4:4:${px - 2}:${py - 2}`)
        const mean = around.reduce((a, b) => a + b, 0) / Math.max(1, around.length)
        if (around.length > 0 && (shade === "dark" ? mean < 90 : mean > 200)) return
        if (performance.now() - from > limit) throw new Error(`画面の (${px}, ${py}) が ${shade} にならない`)
        await Bun.sleep(500)
      }
    },
    async clickUntil(points, px, py, shade) {
      for (let i = 0; ; i++) {
        for (const [cx, cy] of points) {
          await screen.click(cx, cy)
          await screen.settled()
        }
        try {
          return await screen.until(px, py, shade, 10_000)
        } catch (e) {
          if (i === 5) throw e
        }
      }
    },
    async close() {
      const top = await focus()
      const atom = (name: string) => x.XInternAtom(d, ptr(Buffer.from(`${name}\0`)), 0)
      // XClientMessageEvent: type・serial・send_event・display・window・message_type・format・data
      const event = new BigUint64Array([33n, 0n, 1n, BigInt(d), top, atom("WM_PROTOCOLS"), 32n, atom("WM_DELETE_WINDOW"), ...Array(16).fill(0n)])
      x.XSendEvent(d, top, 0, 0, ptr(event))
      await sync(200)
    },
    save(file) {
      Bun.spawnSync(["ffmpeg", "-loglevel", "error", "-y", "-f", "x11grab", "-video_size", `${WIDTH}x${HEIGHT}`, "-i", display, "-frames:v", "1", file])
    },
  }
  return screen
}
