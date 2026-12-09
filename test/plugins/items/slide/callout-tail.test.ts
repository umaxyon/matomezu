// 吹き出しの尾（callout-tail.ts の calloutTail）: 先にいちばん近い辺に付け根を置き、付け根は本体の中へ閉じる。tailMaskRegion は尾の先まで線を描ける範囲
import { expect, test } from "bun:test"
import { calloutTail, tailMaskRegion } from "../../../../web/src/plugins/items/slide/callout-tail"

const SIZE = { w: 200, h: 80 }

test("先が本体の中なら尾は無い", () => {
  expect(calloutTail(SIZE, { x: 100, y: 40 }, 20, 10, 12)).toEqual([])
})

test("先が下なら下の辺、右なら右の辺に付け根を置き、付け根の 2 点は本体の中へ depth だけ入れて閉じる", () => {
  const below = calloutTail(SIZE, { x: 40, y: 140 }, 20, 10, 12)
  expect(below).toEqual([
    { x: 40, y: 140 },
    { x: 30, y: 80 },
    { x: 30, y: 68 },
    { x: 50, y: 68 },
    { x: 50, y: 80 },
  ])
  const right = calloutTail(SIZE, { x: 320, y: 40 }, 20, 10, 12)
  expect(right[1]).toEqual({ x: 200, y: 30 })
  expect(right[2]).toEqual({ x: 188, y: 30 })
})

test("付け根は辺の端から corner だけ空ける（角丸の丸みに掛からない）", () => {
  const corner = calloutTail(SIZE, { x: -30, y: 150 }, 20, 10, 12)
  // 左下の外は、縦横の比で下の辺。付け根の中心は端から corner + 幅の半分
  expect(corner[1]).toEqual({ x: 10, y: 80 })
  expect(corner[4]).toEqual({ x: 30, y: 80 })
})

test("線を分ける範囲は、本体の何倍も遠くへ伸ばした尾の先まで囲み、線の太さの分だけ広げる", () => {
  const points = calloutTail(SIZE, { x: -1000, y: 300 }, 20, 10, 12)
  expect(tailMaskRegion(SIZE, points, 2)).toEqual({ x: -1005, y: -5, width: 1210, height: 310 })
  expect(tailMaskRegion(SIZE, [], 1)).toEqual({ x: -3, y: -3, width: 206, height: 86 })
})
