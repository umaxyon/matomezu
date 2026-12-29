// 中身をずらしたときの線（items/line/shift.ts の shiftLines）: 手で直した途中の区間の位置（via）も、出る辺と交わる向きから x と y を交互にずらす
import { expect, test } from "bun:test"
import type { PortArea } from "../../../../web/src/plugins/base"
import { shiftLines } from "../../../../web/src/plugins/items/line/shift"

const line = (props: Record<string, unknown>) => ({
  id: "l",
  item: "@matomezu/line:connector-line",
  from: "a",
  to: "b",
  props,
})
const areas = new Map<string, PortArea>([
  ["a", { x: 0, y: 0, w: 100, h: 50 }],
  ["b", { x: 300, y: 200, w: 100, h: 50 }],
])

test("via の無い線はそのまま。via は交互に x と y の分だけずれる", () => {
  const plain = line({})
  expect(shiftLines([plain], areas, { x: 10, y: 1000 })[0]).toBe(plain)
  const [moved] = shiftLines([line({ exitAt: 0.1, enterAt: 0.6, via: [150, 120, 250] })], areas, { x: 10, y: 1000 })
  const via = moved?.props.via as number[]
  const steps = via.map((v, i) => v - ([150, 120, 250][i] as number))
  expect([10, 1000]).toContain(steps[0] as number)
  expect(steps).toEqual(steps[0] === 10 ? [10, 1000, 10] : [1000, 10, 1000])
})

test("始点を行につないだ線の via は、行のある左右の辺から出る順に、x から交互にずれる。行が無ければそのまま", () => {
  const row = { x: 0, y: 0, w: 100, h: 50, parts: [{ id: "r1", y: 20, h: 16 }] }
  const right = new Map<string, PortArea>([...areas, ["a", row]])
  const left = new Map<string, PortArea>([...right, ["b", { x: -300, y: 200, w: 100, h: 50 }]])
  const via = [150, 120, 250]
  const d = { x: 10, y: 1000 }
  const onRow = line({ exitPart: "r1", via })
  expect(shiftLines([onRow], right, d)[0]?.props.via).toEqual([160, 1120, 260])
  expect(shiftLines([onRow], left, d)[0]?.props.via).toEqual([160, 1120, 260])
  const lost = line({ exitPart: "gone", via })
  expect(shiftLines([lost], right, d)[0]).toBe(lost)
})

test("決まった点を持つ形から出る線の via は、線の端が付く点の辺で決まる", () => {
  // 上下の点だけを持つ形。書いた位置は右の辺の上の端の近くだが、端は上の点に付く
  const points = [
    { x: 50, y: 0 },
    { x: 50, y: 50 },
  ]
  const spots = new Map<string, PortArea>([...areas, ["a", { x: 0, y: 0, w: 100, h: 50, points }]])
  const [moved] = shiftLines([line({ exitAt: 105 / 300, via: [150, 120, 250] })], spots, { x: 10, y: 1000 })
  expect(moved?.props.via).toEqual([1150, 130, 1250])
})
