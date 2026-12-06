// 右ボタンの長押しの右プレスメニューとミニマップの置き方（base/tool-picker/layout.ts）: ミニマップは並びの外側（ポインタと反対の側）に並びと一緒に置き、
// 入らなければ出さない。離れたかは、アイコンとミニマップを合わせた枠から測る。開閉（core/stage.ts）

import { describe, expect, test } from "bun:test"
import type { Point, Rect } from "../../../web/src/core/geom"
import {
  ICON,
  leftBox,
  leftPicker,
  NO_MAP,
  type PickerLayout,
  pickerSlots,
  withButtons,
} from "../../../web/src/plugins/base/tool-picker/layout"

const view = { w: 1200, h: 800 }
const map = { w: 170, h: 150 }
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const icons = (l: PickerLayout) => l.slots.map(s => ({ x: s.x, y: s.y, w: ICON, h: ICON }))
// ミニマップが画面に収まり、アイコンにもポインタにも重ならない
const clear = (l: PickerLayout, at: Point, size = view) => {
  const m = l.map
  if (!m) return
  expect(m.x).toBeGreaterThanOrEqual(6)
  expect(m.y).toBeGreaterThanOrEqual(6)
  expect(m.x + m.w).toBeLessThanOrEqual(size.w - 6)
  expect(m.y + m.h).toBeLessThanOrEqual(size.h - 6)
  for (const b of icons(l)) expect(overlaps(m, b)).toBe(false)
  expect(overlaps(m, { x: at.x - 1, y: at.y - 1, w: 2, h: 2 })).toBe(false)
}

describe("ミニマップの置き場所", () => {
  test("横並びはポインタの上に並べ、ミニマップはその上の真ん中", () => {
    const at = { x: 600, y: 400 }
    const l = pickerSlots(at, 3, map, view)
    expect(l.lay).toBe("row")
    expect(l.slots[0]!.y).toBe(400 - 16 - ICON)
    expect(l.map).toEqual({ x: 600 - 85, y: 400 - 16 - ICON - 6 - 150, ...map })
    clear(l, at)
  })
  test("ミニマップまで上に入らなければ、アイコンもミニマップも下へ（アイコンだけなら上に入る所でも）", () => {
    const at = { x: 600, y: 150 }
    const l = pickerSlots(at, 3, map, view)
    expect(l.slots[0]!.y).toBe(150 + 16)
    expect(l.map?.y).toBe(150 + 16 + ICON + 6)
    clear(l, at)
  })
  test("横並びで画面の端に近ければ、ミニマップは真ん中からずれて内へ寄る", () => {
    const at = { x: 80, y: 400 }
    const l = pickerSlots(at, 3, map, view)
    expect(l.lay).toBe("row")
    expect(l.map?.x).toBe(6)
    clear(l, at)
  })
  test("縦並びは、列の外側の横に、列の真ん中にそろえて置く", () => {
    const right = { x: 1190, y: 400 }
    const l = pickerSlots(right, 3, map, view)
    expect(l.lay).toBe("left")
    const col = l.slots[0]!.x
    expect(l.map?.x).toBe(col - 6 - map.w)
    const ys = l.slots.map(s => s.y)
    expect(l.map!.y + map.h / 2).toBe((Math.min(...ys) + Math.max(...ys) + ICON) / 2)
    clear(l, right)
    const left = { x: 10, y: 400 }
    const r = pickerSlots(left, 3, map, view)
    expect(r.lay).toBe("right")
    expect(r.map?.x).toBe(r.slots[0]!.x + ICON + 6)
    clear(r, left)
  })
  test("上にも下にも入らない低い窓では、ミニマップは出さず、アイコンだけを並べる", () => {
    const low = { w: 1200, h: 300 }
    const at = { x: 600, y: 150 }
    const l = pickerSlots(at, 3, map, low)
    expect(l.map).toBeNull()
    expect(l.slots[0]!.y).toBe(150 - 16 - ICON)
    const top = pickerSlots({ x: 600, y: 60 }, 3, map, low) // アイコンも上に 1 段分入らなければ下
    expect(top.slots[0]!.y).toBe(60 + 16)
  })
  test("縦並びで横に入らない狭い窓でも、ミニマップは出さない", () => {
    const narrow = { w: 200, h: 800 }
    expect(pickerSlots({ x: 190, y: 400 }, 3, map, narrow).map).toBeNull()
  })
  test("どこで開いても、ミニマップは画面に収まり、アイコンにもポインタにも重ならない", () => {
    for (const x of [10, 80, 300, 600, 1120, 1190])
      for (const y of [10, 100, 200, 400, 600, 790]) clear(pickerSlots({ x, y }, 4, map, view), { x, y })
  })
  test("組の初めの道具は並びの真ん中、ほかは組の順で残りの所", () => {
    const xs = pickerSlots({ x: 600, y: 400 }, 3, map, view).slots.map(s => s.x)
    expect(xs[1]! < xs[0]! && xs[0]! < xs[2]!).toBe(true)
    const ys = pickerSlots({ x: 1190, y: 400 }, 4, map, view).slots.map(s => s.y)
    expect(ys[1]! < ys[0]! && ys[0]! < ys[2]! && ys[2]! < ys[3]!).toBe(true)
  })
})

describe("離れたか", () => {
  test("アイコンとミニマップを合わせた枠で測る（間を通っても、ミニマップの上でも離れない）", () => {
    const at = { x: 600, y: 400 }
    const l = pickerSlots(at, 3, map, view)
    const m = l.map!
    expect(leftPicker(l, at, { x: 600, y: m.y + m.h + 3 })).toBe(false)
    expect(leftPicker(l, at, { x: m.x + 10, y: m.y + 10 })).toBe(false)
    expect(leftPicker(l, at, { x: 600, y: m.y - 81 })).toBe(true)
  })
  test("枠から 80px より離れるか、ポインタから見て向こう側へ 40px より通り過ぎると離れた", () => {
    const box = { x: 100, y: 100, w: 200, h: 150 } // ポインタ (200, 300) の上に広げた
    const at = { x: 200, y: 300 }
    expect(leftBox(box, "row", at, { x: 150, y: 150 })).toBe(false)
    expect(leftBox(box, "row", at, { x: 200, y: 320 })).toBe(false)
    expect(leftBox(box, "row", at, { x: 200, y: 340 })).toBe(true)
    expect(leftBox(box, "row", at, { x: 200, y: 59 })).toBe(true)
    expect(leftBox(box, "row", at, { x: 370, y: 150 })).toBe(false)
    expect(leftBox(box, "row", at, { x: 390, y: 150 })).toBe(true)
  })
})

test("紙の無いステージ（NO_MAP）では、ミニマップを置かずにアイコンだけを並べる", () => {
  const view = { w: 1200, h: 800 }
  const at = { x: 600, y: 400 }
  const none = pickerSlots(at, 2, NO_MAP, view)
  expect(none.map).toBeNull()
  expect(none.slots).toEqual(pickerSlots(at, 2, { w: 0, h: 0 }, view).slots)
})

describe("右プレスボタン", () => {
  const buttonBoxes = (l: PickerLayout) => l.buttons.map(s => ({ x: s.x, y: s.y, w: ICON, h: ICON }))
  test("ボタンが無ければ、道具とミニマップだけの置き方のまま", () => {
    const at = { x: 600, y: 400 }
    const l = pickerSlots(at, 3, map, view)
    expect(withButtons(l, at, 0, view)).toBe(l)
    expect(l.buttons).toEqual([])
  })
  test("道具がポインタの上なら、ポインタの下に横 1 列で、ポインタの真ん中にそろえる", () => {
    const at = { x: 600, y: 400 }
    const l = withButtons(pickerSlots(at, 3, map, view), at, 3, view)
    const span = 3 * ICON + 2 * 6
    expect(l.buttons).toEqual([0, 1, 2].map(i => ({ x: 600 - span / 2 + i * (ICON + 6), y: 400 + 16 })))
  })
  test("道具がポインタの下なら、ポインタの上に並べる", () => {
    const at = { x: 600, y: 150 }
    const l = withButtons(pickerSlots(at, 3, map, view), at, 3, view)
    expect(l.slots[0]!.y).toBeGreaterThan(150)
    expect(l.buttons[0]!.y).toBe(150 - 16 - ICON)
  })
  test("縦並びでは、ミニマップの外側に縦 1 列で、道具の列の真ん中にそろえる（左端ならミニマップの右、右端なら左）", () => {
    for (const at of [
      { x: 10, y: 400 },
      { x: 1190, y: 400 },
    ]) {
      const l = withButtons(pickerSlots(at, 2, map, view), at, 3, view)
      const m = l.map!
      expect(l.outside).toBe(true)
      expect(new Set(l.buttons.map(b => b.x)).size).toBe(1)
      const x = l.buttons[0]!.x
      if (l.lay === "right") expect(x).toBe(m.x + m.w + 6)
      else expect(x + ICON + 6).toBe(m.x)
      const span = 3 * ICON + 2 * 6
      expect(l.buttons[0]!.y).toBe(m.y + m.h / 2 - span / 2)
      expect(l.buttons.map(b => b.y)).toEqual([0, 1, 2].map(i => l.buttons[0]!.y + i * (ICON + 6)))
    }
  })
  test("縦並びでミニマップの外側に入らなければ、道具の列とミニマップの下に横 1 列", () => {
    const narrow = { w: 260, h: 800 }
    const at = { x: 250, y: 400 }
    const l = withButtons(pickerSlots(at, 2, map, narrow), at, 3, narrow)
    expect(l.lay).toBe("left")
    expect(l.outside).toBe(false)
    expect(new Set(l.buttons.map(b => b.y)).size).toBe(1)
    const bottom = Math.max(...icons(l).map(b => b.y + b.h), l.map ? l.map.y + l.map.h : 0)
    expect(l.buttons[0]!.y).toBeGreaterThan(bottom)
    for (const b of buttonBoxes(l)) {
      for (const t of icons(l)) expect(overlaps(b, t)).toBe(false)
      if (l.map) expect(overlaps(b, l.map)).toBe(false)
    }
  })
  test("縦並びの外側のボタンは道具と 1 つの枠で測る（ミニマップを越えてボタンへ動いても閉じない）", () => {
    const at = { x: 10, y: 400 }
    const l = withButtons(pickerSlots(at, 2, map, view), at, 3, view)
    const b = l.buttons[2]!
    expect(leftPicker(l, at, { x: b.x + 10, y: b.y + 10 })).toBe(false)
    expect(leftPicker(l, at, { x: b.x + ICON + 41, y: b.y })).toBe(true)
  })
  test("離れたかは、道具とボタンの列を別々に測る（ボタンの上なら道具から通り過ぎても閉じない）", () => {
    const at = { x: 600, y: 400 }
    const l = withButtons(pickerSlots(at, 3, map, view), at, 3, view)
    const b = l.buttons[1]!
    expect(leftPicker(l, at, { x: b.x + 10, y: b.y + 10 })).toBe(false)
    expect(leftPicker(l, at, { x: 600, y: b.y + ICON + 41 })).toBe(true)
    expect(leftPicker(l, at, { x: 600, y: l.map!.y - 81 })).toBe(true)
  })
  test("道具の組が無い所（道具 0 個・ミニマップ無し）は、ボタンだけをポインタの下に横 1 列で並べ、下に入らなければ上に並べる", () => {
    const span = 3 * ICON + 2 * 6
    for (const at of [
      { x: 600, y: 400 },
      { x: 2, y: 400 },
    ]) {
      const l = withButtons(pickerSlots(at, 0, NO_MAP, view), at, 3, view)
      expect(l.slots).toEqual([])
      expect(l.buttons.map(b => b.y)).toEqual([416, 416, 416])
      expect(l.buttons[0]!.x).toBe(Math.max(6, at.x - span / 2))
    }
    const bottom = { x: 600, y: 790 }
    const up = withButtons(pickerSlots(bottom, 0, NO_MAP, view), bottom, 3, view)
    expect(up.buttons[0]!.y).toBe(790 - 16 - ICON)
  })
  test("ボタンだけのときは、ボタンの列から離れたかだけを測る", () => {
    const at = { x: 600, y: 400 }
    const l = withButtons(pickerSlots(at, 0, NO_MAP, view), at, 3, view)
    const b = l.buttons[1]!
    expect(leftPicker(l, at, { x: b.x + 10, y: b.y + 10 })).toBe(false)
    expect(leftPicker(l, at, at)).toBe(false)
    expect(leftPicker(l, at, { x: 600, y: b.y + ICON + 41 })).toBe(true)
  })
})
