// 描画シェイプの枠の計算: つまみで大きさを変えたあとの枠（向かいの辺が紙の上で動かない。傾いていても）、回すつまみの角度、ドラッグで描いた線の枠
import { expect, test } from "bun:test"
import {
  alignedFittedRect,
  boundsOf,
  centerOf,
  cornersOf,
  drawnRect,
  fittedRect,
  movedPoint,
  normalizeAngle,
  pointsOnPaper,
  resizedRect,
  rotatedTo,
  snappedTo15,
  spanOf,
  thinned,
  touches,
  unionOf,
} from "../../../../web/src/plugins/items/slide/rect"

const F = { x: 100, y: 50, w: 200, h: 100 }
const close = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-6)

test("傾いていない枠: 右の辺は幅だけ、左上の角は向かいの角（右下）を動かさずに広がる", () => {
  const right = resizedRect(F, 0, { right: true }, { x: 30, y: 99 }, 8)
  expect(right).toMatchObject({ x: 100, y: 50, w: 230, h: 100 })
  const corner = resizedRect(F, 0, { left: true, top: true }, { x: -20, y: -10 }, 8)
  expect(corner).toMatchObject({ x: 80, y: 40, w: 220, h: 110 })
})

test("square なら、角を引くと縦横の長い方に揃い、向かいの角は動かない。辺は揃えない", () => {
  const corner = resizedRect(F, 0, { left: true, top: true }, { x: -20, y: -10 }, 8, "square")
  expect(corner).toMatchObject({ x: 80, y: -70, w: 220, h: 220 })
  const side = resizedRect(F, 0, { right: true }, { x: 30, y: 0 }, 8, "square")
  expect(side).toMatchObject({ w: 230, h: 100 })
})

test("sum なら、角を引くと元の比のまま幅と高さの和の倍率になり、向かいの角は動かない", () => {
  // 幅 200・高さ 100 の和 300 が、縦に 30 引いて 330 → 1.1 倍
  const down = resizedRect(F, 0, { left: true, top: true }, { x: 0, y: -30 }, 8, "sum")
  close(down.w, 220)
  close(down.h, 110)
  close(down.x + down.w, 300)
  close(down.y + down.h, 150)
  // 片方の向きに縮めるだけでも縮む
  const up = resizedRect(F, 0, { right: true, bottom: true }, { x: 0, y: -30 }, 8, "sum")
  close(up.w, 180)
  close(up.h, 90)
  // 斜めに比のとおり引けば、つまみはポインタに付いてくる
  const along = resizedRect(F, 0, { right: true, bottom: true }, { x: 100, y: 50 }, 8, "sum")
  close(along.w, 300)
  close(along.h, 150)
})

test("sum なら、低い枠は高さの下限を割る前で止まり、初めから下限より小さい枠は引き始めに跳ねない", () => {
  const small = resizedRect(F, 0, { right: true, bottom: true }, { x: -500, y: -500 }, 20, "sum")
  close(small.w, 40)
  close(small.h, 20)
  const low = resizedRect({ x: 0, y: 0, w: 100, h: 10 }, 0, { right: true, bottom: true }, { x: 0, y: 0 }, 20, "sum")
  close(low.w, 100)
  close(low.h, 10)
})

test("ratio なら、角を引くと元の比のまま大きく変わった方に揃い、向かいの角は動かない", () => {
  // 幅は 1.1 倍、高さは 1.3 倍に引いた → 1.3 倍に揃う
  const corner = resizedRect(F, 0, { left: true, top: true }, { x: -20, y: -30 }, 8, "ratio")
  close(corner.w, 260)
  close(corner.h, 130)
  close(corner.x + corner.w, 300)
  close(corner.y + corner.h, 150)
})

test("下限より小さくならない", () => {
  const r = resizedRect(F, 0, { right: true }, { x: -500, y: 0 }, 8)
  expect(r.w).toBe(8)
  expect(r.x).toBe(100)
  const l = resizedRect(F, 0, { left: true }, { x: 500, y: 0 }, 8)
  expect(l.w).toBe(8)
  expect(l.x + l.w).toBe(300)
})

test("傾いた枠: 向かいの角が紙の上で動かない", () => {
  for (const rotation of [30, 90, -45, 180]) {
    const before = cornersOf(F, rotation)
    const to = resizedRect(F, rotation, { right: true, bottom: true }, { x: 17, y: 23 }, 8)
    const after = cornersOf(to, rotation)
    close(after[0]?.x ?? 0, before[0]?.x ?? 0)
    close(after[0]?.y ?? 0, before[0]?.y ?? 0)
    const left = resizedRect(F, rotation, { left: true, top: true }, { x: -9, y: 4 }, 8)
    const fixed = cornersOf(left, rotation)[2]
    close(fixed?.x ?? 0, before[2]?.x ?? 0)
    close(fixed?.y ?? 0, before[2]?.y ?? 0)
  }
})

test("回すつまみ: 中心のまわりに動いた分だけ回り、snap があればその倍数に丸める。-180 を超え 180 以下にそろえる", () => {
  const c = centerOf(F)
  const start = { x: c.x + 100, y: c.y }
  close(rotatedTo(0, c, start, { x: c.x, y: c.y + 100 }), 90)
  close(rotatedTo(10, c, start, { x: c.x, y: c.y + 100 }), 100)
  expect(rotatedTo(0, c, start, { x: c.x + 100, y: c.y + 20 }, 15)).toBe(15)
  expect(normalizeAngle(270)).toBe(-90)
  expect(normalizeAngle(-180)).toBe(180)
  expect(normalizeAngle(360)).toBe(0)
})

test("ドラッグで描いた線: 点を枠の中の割合にし、水平・垂直の線は下限の太さの枠に入れる", () => {
  const free = drawnRect(
    [
      { x: 10, y: 20 },
      { x: 110, y: 70 },
    ],
    8,
  )
  expect(free.rect).toEqual({ x: 10, y: 20, w: 100, h: 50 })
  expect(free.fractions).toEqual([
    { x: 0, y: 0 },
    { x: 1, y: 1 },
  ])
  const flat = drawnRect(
    [
      { x: 0, y: 5 },
      { x: 40, y: 5 },
    ],
    8,
  )
  expect(flat.rect.h).toBe(8)
  expect(flat.fractions.map(p => p.y)).toEqual([0, 0])
})

test("点の間引き: 近い点を捨て、最後の点は残す", () => {
  const pts = [0, 1, 2, 3, 10, 11].map(x => ({ x, y: 0 }))
  expect(thinned(pts, 5).map(p => p.x)).toEqual([0, 10, 11])
})

test("傾けた四角を囲む四角・四角の全体・ドラッグ枠の四角・重なり", () => {
  const b = boundsOf({ x: 0, y: 0, w: 100, h: 100 }, 45)
  close(b.w, Math.SQRT2 * 100)
  close(b.x, 50 - (Math.SQRT2 * 100) / 2)
  expect(unionOf([])).toBeNull()
  expect(unionOf([F, { x: 0, y: 0, w: 10, h: 10 }])).toEqual({ x: 0, y: 0, w: 300, h: 150 })
  expect(spanOf({ x: 5, y: 9 }, { x: 1, y: 2 })).toEqual({ x: 1, y: 2, w: 4, h: 7 })
  expect(touches(F, { x: 300, y: 150, w: 10, h: 10 })).toBe(true) // 角が触れる
  expect(touches(F, { x: 301, y: 50, w: 10, h: 10 })).toBe(false)
})

test("線の点を動かすと、枠は点の範囲に合い、点は枠の割合で持ち直す。傾けた線は、見た目のまま角度なしになる", () => {
  const rect = { x: 100, y: 100, w: 200, h: 100 }
  const line = [
    { x: 0, y: 0 },
    { x: 1, y: 1 },
  ]
  const moved = movedPoint(rect, 0, line, 1, { x: 400, y: 300 }, 8)
  expect(moved.rect).toEqual({ x: 100, y: 100, w: 300, h: 200 })
  expect(moved.points).toEqual([
    { x: 0, y: 0 },
    { x: 1, y: 1 },
  ])
  // 動かしていない点の紙の上の位置は変わらない（傾けた線でも）
  const turned = movedPoint(rect, 90, line, 0, { x: 0, y: 0 }, 8)
  const keep = pointsOnPaper(rect, 90, line)[1]!
  const after = pointsOnPaper(turned.rect, 0, turned.points)[1]!
  close(after.x, keep.x)
  close(after.y, keep.y)
  // 真横の線でも、枠の高さは下限を割らない
  expect(movedPoint(rect, 0, line, 1, { x: 300, y: 100 }, 8).rect.h).toBe(8)
})

test("15 度ずつに丸める: 水平・垂直・斜めに寄り、長さは保つ", () => {
  const from = { x: 0, y: 0 }
  const h = snappedTo15(from, { x: 100, y: 10 })
  close(h.y, 0)
  const v = snappedTo15(from, { x: 5, y: -80 })
  close(v.x, 0)
  const d = snappedTo15(from, { x: 60, y: 50 })
  close(d.x, d.y)
  close(Math.hypot(d.x, d.y), Math.hypot(60, 50))
  const t = snappedTo15(from, { x: 100, y: 55 })
  close((Math.atan2(t.y, t.x) * 180) / Math.PI, 30)
})

test("文字に合わせた枠: 右と下が広がることも縮むこともあり、左上の角は紙の上で動かない", () => {
  expect(fittedRect(F, 0, { w: 260, h: 100 })).toEqual({ x: 100, y: 50, w: 260, h: 100 })
  expect(fittedRect(F, 0, { w: 200, h: 100 })).toBe(F) // 同じ大きさの要求では変えない
  expect(fittedRect(F, 0, { w: 40, h: 20 })).toEqual({ x: 100, y: 50, w: 40, h: 20 })
  const turned = fittedRect(F, 30, { w: 260, h: 140 })
  const [before] = cornersOf(F, 30)
  const [after] = cornersOf(turned, 30)
  close(after?.x ?? 0, before?.x ?? 1)
  close(after?.y ?? 0, before?.y ?? 1)
  expect(turned).toMatchObject({ w: 260, h: 140 })
})

test("寄せた枠: 中央寄せは真ん中、右寄せと下寄せは右と下の辺を紙の上で動かさない。傾けていても同じ", () => {
  expect(alignedFittedRect(F, 0, { w: 100, h: 40 }, "center", "middle")).toEqual({ x: 150, y: 80, w: 100, h: 40 })
  expect(alignedFittedRect(F, 0, { w: 100, h: 40 }, "right", "bottom")).toEqual({ x: 200, y: 110, w: 100, h: 40 })
  expect(alignedFittedRect(F, 0, { w: 100, h: 40 }, "left", "top")).toEqual(fittedRect(F, 0, { w: 100, h: 40 }))
  const turnedLeft = alignedFittedRect(F, 90, { w: 100, h: 40 }, "left", "top")
  const [leftBefore] = cornersOf(F, 90)
  const [leftAfter] = cornersOf(turnedLeft, 90)
  close(leftAfter?.x ?? 0, leftBefore?.x ?? 1)
  close(leftAfter?.y ?? 0, leftBefore?.y ?? 1)
  const turnedMid = alignedFittedRect(F, 90, { w: 100, h: 40 }, "center", "middle")
  close(centerOf(turnedMid).x, centerOf(F).x)
  close(centerOf(turnedMid).y, centerOf(F).y)
  const turnedEnd = alignedFittedRect(F, 90, { w: 100, h: 40 }, "right", "bottom")
  const endBefore = cornersOf(F, 90)[2]
  const endAfter = cornersOf(turnedEnd, 90)[2]
  close(endAfter?.x ?? 0, endBefore?.x ?? 1)
  close(endAfter?.y ?? 0, endBefore?.y ?? 1)
})
