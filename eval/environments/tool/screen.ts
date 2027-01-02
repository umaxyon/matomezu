// 画面に出た物を絵で見分け、押し直しや待ちをする。OS の違いは input.ts の部品が持つ
import { join } from "node:path"
import type { Input, Picture } from "./input"

export interface Screen extends Omit<Input, "size" | "picture"> {
  // 絵が動かなくなるまで待つ（文字カーソルの点滅は数えない）
  settled(): Promise<void>
  // 点 (x, y) のまわりが暗く（または明るく）なるまで待つ。ボタンや問いが出たかを、その色で見る
  until(x: number, y: number, shade: "dark" | "light", limit?: number): Promise<void>
  // points を順に押し、点 (x, y) が shade になるまで、何度か押し直す（機械が混んでいると、アプリが受け付ける前に押してしまう）
  clickUntil(points: [number, number][], x: number, y: number, shade: "dark" | "light"): Promise<void>
}

// 幅がおよそ 320 になるまで縮める（四角の平均）
export function small(p: Picture): Picture {
  const by = Math.max(1, Math.floor(p.w / 320))
  const w = Math.floor(p.w / by)
  const h = Math.floor(p.h / by)
  const gray = new Uint8Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let sum = 0
      for (let dy = 0; dy < by; dy++) for (let dx = 0; dx < by; dx++) sum += p.gray[(y * by + dy) * p.w + x * by + dx] as number
      gray[y * w + x] = sum / (by * by)
    }
  return { w, h, gray }
}

// 点 (x, y) のまわり 4×4 の濃さの平均。x と y は、幅 wide の画面での位置
export function shadeAt(p: Picture, x: number, y: number, wide: number): number {
  const by = p.w / wide
  let sum = 0
  let n = 0
  for (let py = Math.round((y - 2) * by); py < Math.round((y + 2) * by); py++)
    for (let px = Math.round((x - 2) * by); px < Math.round((x + 2) * by); px++) {
      if (px < 0 || py < 0 || px >= p.w || py >= p.h) continue
      sum += p.gray[py * p.w + px] as number
      n++
    }
  if (n === 0) throw new Error(`(${x}, ${y}) は画面の外`)
  return sum / n
}

const moved = (a: Picture, b: Picture) => a.gray.reduce((n, v, i) => n + (Math.abs(v - (b.gray[i] ?? 0)) > 24 ? 1 : 0), 0)

// pace は、画面を読み直す間（テストで縮める）
// shots を渡すと、押す前と打ったあとの絵を、そのフォルダに順に残す（アプリの見た目が変わって落ちたときに、押す場所を直すのに使う）
export function screenOn(input: Input, pace = 500, shots?: string): Screen {
  let n = 0
  const keep = (what: string) => {
    if (shots) input.save(join(shots, `window-step-${String(++n).padStart(2, "0")}-${what}.png`))
  }
  const screen: Screen = {
    env: input.env,
    type: async text => {
      await input.type(text)
      keep("typed")
    },
    key: input.key,
    click: async (x, y) => {
      keep(`click-${x}-${y}`)
      await input.click(x, y)
    },
    arrange: input.arrange,
    async close(stays) {
      await input.close(stays)
      if (!shots) return
      await Bun.sleep(1_500)
      keep("closed")
    },
    save: input.save,
    async settled() {
      let before = small(input.picture())
      for (let still = 0, i = 0; still < 3; i++) {
        if (i > 60) throw new Error("画面が落ち着かない")
        await Bun.sleep(pace)
        const now = small(input.picture())
        // 何も描いていない真っ黒の画面は、落ち着いたと数えない
        still = moved(now, before) < 40 && now.gray.some(v => v > 0) ? still + 1 : 0
        before = now
      }
    },
    async until(x, y, shade, limit = 60_000) {
      const from = performance.now()
      for (;;) {
        const mean = shadeAt(input.picture(), x, y, input.size().w)
        if (shade === "dark" ? mean < 90 : mean > 200) return
        if (performance.now() - from > limit) throw new Error(`画面の (${x}, ${y}) が ${shade} にならない`)
        await Bun.sleep(pace)
      }
    },
    async clickUntil(points, x, y, shade) {
      for (let i = 0; ; i++) {
        for (const [cx, cy] of points) {
          await screen.click(cx, cy)
          await screen.settled()
        }
        try {
          return await screen.until(x, y, shade, pace * 20)
        } catch (e) {
          if (i === 5) throw e
        }
      }
    },
  }
  return screen
}
