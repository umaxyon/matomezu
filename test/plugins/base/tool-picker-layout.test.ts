// 右ボタンの長押しの右プレスメニューの置き方（base/tool-picker/layout.ts）: 道具と右プレスボタンをポインタを真ん中にした輪に置き、
// ミニマップは輪の上（入らなければ下）に置く。離れたかは、アイコンとミニマップを合わせた枠から測る。開閉（store/picker.ts）

import { describe, expect, test } from "bun:test"
import type { Point, Rect } from "../../../web/src/core/geom"
import {
  ICON,
  leftPicker,
  NO_MAP,
  type PickerLayout,
  pickerLayout,
} from "../../../web/src/plugins/base/tool-picker/layout"

const view = { w: 1200, h: 800 }
const map = { w: 170, h: 150 }
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const boxes = (l: PickerLayout) => [...l.slots, ...l.buttons].map(s => ({ x: s.x, y: s.y, w: ICON, h: ICON }))
const middle = (s: Point) => ({ x: s.x + ICON / 2, y: s.y + ICON / 2 })
// アイコンの真ん中の、輪の真ん中から見た向き（度。右が 0、時計回り、-180 より大きく 180 まで）
const angleOf = (l: PickerLayout, s: Point) => {
  const m = middle(s)
  const c = l.center!
  return Math.round((Math.atan2(m.y - c.y, m.x - c.x) * 180) / Math.PI)
}
const distOf = (l: PickerLayout, s: Point) => Math.hypot(middle(s).x - l.center!.x, middle(s).y - l.center!.y)
// アイコンもミニマップも画面に収まり、どれも重ならない（アイコンは丸なので、アイコンどうしは真ん中の間が大きさと間 6 より遠い）
const clear = (l: PickerLayout, size = view) => {
  const icons = boxes(l)
  for (const b of [...icons, ...(l.map ? [l.map] : [])]) {
    expect(b.x).toBeGreaterThanOrEqual(6)
    expect(b.y).toBeGreaterThanOrEqual(6)
    expect(b.x + b.w).toBeLessThanOrEqual(size.w - 6)
    expect(b.y + b.h).toBeLessThanOrEqual(size.h - 6)
  }
  icons.forEach((a, i) => {
    for (const b of icons.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(ICON + 6 - 1e-6)
    if (l.map) expect(overlaps(a, l.map)).toBe(false)
  })
}

const at = { x: 600, y: 400 }

describe("輪の並び", () => {
  test("6 つ（道具 3・ボタン 3）は角を上にした六角形: 下の 3 つがボタン（左から右へメニューの順）、上の 3 つが道具（組の初めの道具は鳥の左）", () => {
    // 選択の組（選択）に、鳥と用語が入った物
    const l = pickerLayout(at, { n: 3, own: 1 }, 3, NO_MAP, view)
    expect(l.center).toEqual(at)
    expect(l.buttons.map(b => angleOf(l, b))).toEqual([150, 90, 30])
    expect(l.slots.map(s => angleOf(l, s))).toEqual([-150, -90, -30])
  })
  test("7 つ（道具 4・ボタン 3）は辺を上にした七角形: 上の 2 つに組の初めの道具と鳥を並べ、組のほかの道具は左、用語は右", () => {
    // 紙の組（選択・ハンド）に、鳥と用語が入った物
    const l = pickerLayout(at, { n: 4, own: 2 }, 3, NO_MAP, view)
    expect(l.buttons.map(b => angleOf(l, b))).toEqual([141, 90, 39])
    // 組の順: 選択・ハンド・鳥・用語
    expect(l.slots.map(s => angleOf(l, s))).toEqual([-116, -167, -64, -13])
  })
  test("5 つ（道具 3・ボタン 2）は角を上にした五角形で、下の 2 つがボタン", () => {
    const l = pickerLayout(at, { n: 3, own: 1 }, 2, NO_MAP, view)
    expect(l.buttons.map(b => angleOf(l, b))).toEqual([126, 54])
    expect(l.slots.map(s => angleOf(l, s))).toEqual([-162, -90, -18])
  })
  test("輪の大きさは角の数によらず同じで、アイコンは重ならない", () => {
    const six = pickerLayout(at, { n: 3, own: 1 }, 3, NO_MAP, view)
    const seven = pickerLayout(at, { n: 4, own: 2 }, 3, NO_MAP, view)
    expect(distOf(six, six.slots[0]!)).toBeCloseTo(distOf(seven, seven.slots[0]!))
    clear(six)
    clear(seven)
  })
  test("角が多すぎて入らなければ、アイコンが重ならないところまで輪を広げる", () => {
    const l = pickerLayout(at, { n: 9, own: 9 }, 3, NO_MAP, view)
    clear(l)
  })
  test("画面の端では、輪ごと内へ寄せる", () => {
    for (const p of [
      { x: 2, y: 2 },
      { x: 1198, y: 798 },
      { x: 2, y: 400 },
    ]) {
      const l = pickerLayout(p, { n: 4, own: 2 }, 3, map, view)
      expect(l.center).not.toEqual(p)
      clear(l)
    }
  })
})

describe("ミニマップの置き場所", () => {
  test("輪の上の真ん中に置く", () => {
    const l = pickerLayout(at, { n: 4, own: 2 }, 3, map, view)
    const m = l.map!
    expect(m.x + m.w / 2).toBe(at.x)
    expect(m.y + m.h).toBeLessThan(Math.min(...l.slots.map(s => s.y)))
    clear(l)
  })
  test("上に入らなければ輪の下に置く", () => {
    const l = pickerLayout({ x: 600, y: 120 }, { n: 4, own: 2 }, 3, map, view)
    expect(l.map!.y).toBeGreaterThan(Math.max(...l.buttons.map(b => b.y)))
    clear(l)
  })
  test("上にも下にも入らない低い窓では、ミニマップは出さない", () => {
    const low = { w: 1200, h: 300 }
    const l = pickerLayout({ x: 600, y: 150 }, { n: 4, own: 2 }, 3, map, low)
    expect(l.map).toBeNull()
    clear(l, low)
  })
  test("紙の無いステージ（NO_MAP）では、ミニマップを置かない", () => {
    expect(pickerLayout(at, { n: 3, own: 1 }, 3, NO_MAP, view).map).toBeNull()
  })
})

describe("離れたか", () => {
  test("アイコンとミニマップを合わせた枠から 80px より離れると離れた（輪の中やミニマップの上では離れない）", () => {
    const l = pickerLayout(at, { n: 4, own: 2 }, 3, map, view)
    expect(leftPicker(l, at)).toBe(false)
    expect(leftPicker(l, { x: l.map!.x + 5, y: l.map!.y + 5 })).toBe(false)
    const bottom = Math.max(...l.buttons.map(b => b.y + ICON))
    expect(leftPicker(l, { x: at.x, y: bottom + 79 })).toBe(false)
    expect(leftPicker(l, { x: at.x, y: bottom + 81 })).toBe(true)
  })
})

describe("ボタンだけ", () => {
  test("道具の組が無い所（道具 0 個・ミニマップ無し）は、ボタンだけをポインタの下に横 1 列で並べ、下に入らなければ上に並べる", () => {
    const span = 3 * ICON + 2 * 6
    for (const p of [
      { x: 600, y: 400 },
      { x: 2, y: 400 },
    ]) {
      const l = pickerLayout(p, { n: 0, own: 0 }, 3, NO_MAP, view)
      expect(l.slots).toEqual([])
      expect(l.center).toBeNull()
      expect(l.buttons.map(b => b.y)).toEqual([416, 416, 416])
      expect(l.buttons[0]!.x).toBe(Math.max(6, p.x - span / 2))
    }
    const bottom = { x: 600, y: 790 }
    expect(pickerLayout(bottom, { n: 0, own: 0 }, 3, NO_MAP, view).buttons[0]!.y).toBe(790 - 16 - ICON)
  })
  test("ボタンだけのときは、ボタンの列から離れたかを測る", () => {
    const l = pickerLayout(at, { n: 0, own: 0 }, 3, NO_MAP, view)
    const b = l.buttons[1]!
    expect(leftPicker(l, { x: b.x + 10, y: b.y + 10 })).toBe(false)
    expect(leftPicker(l, at)).toBe(false)
    expect(leftPicker(l, { x: 600, y: b.y + ICON + 81 })).toBe(true)
  })
})
