// 画面の絵の見分け（OS に依らない所）と、ふだんの機械で窓に打たない守り
import { expect, test } from "bun:test"
import { hosted } from "../../eval/environments/tool/hosted"
import type { Input, Picture } from "../../eval/environments/tool/input"
import { macInput, readBmp } from "../../eval/environments/tool/input-mac"
import { windowsInput } from "../../eval/environments/tool/input-windows"
import { screenOn, shadeAt, small } from "../../eval/environments/tool/screen"

const paint = (w: number, h: number, at: (x: number, y: number) => number): Picture => ({
  w,
  h,
  gray: Uint8Array.from({ length: w * h }, (_, i) => at(i % w, Math.floor(i / w))),
})
// pictures を順に見せる画面。終わりの 1 枚はそのまま続く
function fake(pictures: Picture[], wide = 640): Input & { clicks: [number, number][]; shown: () => number } {
  let n = 0
  const clicks: [number, number][] = []
  const nothing = async () => {}
  return {
    env: {},
    type: nothing,
    key: nothing,
    close: nothing,
    save: () => {},
    click: async (x, y) => void clicks.push([x, y]),
    size: () => ({ w: wide, h: 400 }),
    picture: () => pictures[Math.min(n++, pictures.length - 1)] as Picture,
    clicks,
    shown: () => n,
  }
}
const white = paint(640, 400, () => 255)
const black = paint(640, 400, () => 0)

test("動いている間は待ち、3 回続けて同じなら落ち着いたとする", async () => {
  const s = fake([white, paint(640, 400, x => (x < 300 ? 0 : 255)), white, white, white, white])
  await screenOn(s, 1).settled()
  expect(s.shown()).toBe(6)
})

test("文字カーソルの点滅は動きに数えず、真っ黒の画面は落ち着いたと数えない", async () => {
  const caret = paint(640, 400, (x, y) => (x === 50 && y > 100 && y < 120 ? 0 : 255))
  const s = fake([white, caret, white, caret])
  await screenOn(s, 1).settled()
  expect(s.shown()).toBe(4)
  await expect(screenOn(fake([black]), 1).settled()).rejects.toThrow("落ち着かない")
})

test("点の濃さは、画素の倍率が違っても、画面の位置で見る", () => {
  const dark = (by: number) =>
    paint(640 * by, 400 * by, (x, y) => (x >= 90 * by && x < 110 * by && y >= 40 * by && y < 60 * by ? 10 : 240))
  for (const by of [1, 2]) {
    expect(shadeAt(dark(by), 100, 50, 640)).toBe(10)
    expect(shadeAt(dark(by), 200, 50, 640)).toBe(240)
  }
  expect(() => shadeAt(white, 900, 50, 640)).toThrow("画面の外")
  expect(small(dark(2))).toMatchObject({ w: 320, h: 200 })
})

test("色が変わるまで、押し直す", async () => {
  const s = fake([white])
  const half = paint(640, 400, x => (x > 320 ? 255 : 0))
  s.picture = () => (s.clicks.length < 3 ? white : half) // 3 度目で受け付ける
  await screenOn(s, 1).clickUntil([[7, 8]], 100, 50, "dark")
  expect(s.clicks).toEqual([
    [7, 8],
    [7, 8],
    [7, 8],
  ])
  await expect(screenOn(fake([white]), 1).until(5, 5, "dark", 5)).rejects.toThrow("dark にならない")
})

test("GitHub が貸す機械でなければ、Windows と Mac の部品は開かない", () => {
  expect(hosted({ GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "github-hosted" })).toBe(true)
  for (const env of [
    {},
    { GITHUB_ACTIONS: "true" },
    { GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "self-hosted" },
    { RUNNER_ENVIRONMENT: "github-hosted" },
  ])
    expect(hosted(env)).toBe(false)
  const kept = process.env.RUNNER_ENVIRONMENT
  delete process.env.RUNNER_ENVIRONMENT
  try {
    for (const open of [windowsInput, macInput]) expect(open).toThrow("GitHub の機械の上でだけ")
  } finally {
    if (kept !== undefined) process.env.RUNNER_ENVIRONMENT = kept
  }
})

test("下から上へ並ぶ bmp を、上から読む", () => {
  const b = Buffer.alloc(54 + 16)
  b.write("BM")
  b.writeUInt32LE(54, 10)
  b.writeInt32LE(2, 18)
  b.writeInt32LE(2, 22)
  b.writeUInt16LE(24, 28)
  b.fill(255, 54, 60) // 下の行（4 の倍数に詰める）
  expect([...readBmp(b).gray]).toEqual([0, 0, 255, 255])
})
