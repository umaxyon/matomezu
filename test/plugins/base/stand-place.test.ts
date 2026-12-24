// スタンドの置き場所（plugins/base/stand/stand-place.ts）: アンカーのどちら側に立て、入らなければどこへ回すか。上の辺が外に出たか・点を範囲に収める
import { describe, expect, test } from "bun:test"
import {
  clipPathOf,
  edgeOut,
  facingY,
  intersectRect,
  noArea,
  pointInto,
  revealShift,
  roomBeside,
  seenThrough,
  standAt,
  unionRect,
} from "../../../web/src/plugins/base/stand/stand-place"

const area = { w: 400, h: 300 }
const size = { w: 100, h: 40 }

describe("スタンドの置き場所", () => {
  test("アンカーの下に、左端をそろえて少し離して立てる", () => {
    expect(standAt({ x: 50, y: 50, w: 80, h: 30 }, size, area, "below")).toEqual({ x: 50, y: 86 })
  })
  test("右の端をそろえる（end）と、アンカーの右の端にスタンドの右の端を合わせ、左の端からはみ出すなら範囲の中へ寄せる", () => {
    expect(standAt({ x: 150, y: 100, w: 80, h: 30 }, size, area, "above", "opposite", "end")).toEqual({ x: 130, y: 54 })
    expect(standAt({ x: 10, y: 100, w: 40, h: 30 }, size, area, "above", "opposite", "end")).toEqual({ x: 4, y: 54 })
  })
  test("下に入らなければ上に回す", () => {
    expect(standAt({ x: 50, y: 250, w: 80, h: 30 }, size, area, "below")).toEqual({ x: 50, y: 204 })
  })
  test("どちらにも入らなければ、頼んだ側のまま、置ける範囲に収める", () => {
    expect(standAt({ x: 50, y: 10, w: 80, h: 280 }, size, area, "below")).toEqual({ x: 50, y: 256 })
  })
  test("右に立てるときは上端をそろえ、右に入らなければ左に回す", () => {
    expect(standAt({ x: 50, y: 50, w: 80, h: 30 }, size, area, "right")).toEqual({ x: 136, y: 50 })
    expect(standAt({ x: 330, y: 50, w: 60, h: 30 }, size, area, "right")).toEqual({ x: 224, y: 50 })
  })
  test("回さない指定なら、入らなくても頼んだ側のまま、範囲の端で止める（物に重なる）", () => {
    expect(standAt({ x: 330, y: 50, w: 60, h: 30 }, size, area, "right", "none")).toEqual({ x: 296, y: 50 })
  })
  test("角に立てるときは真ん中を右上の角に、辺に乗せるときは左端をそろえて上の辺に置く", () => {
    expect(standAt({ x: 50, y: 50, w: 80, h: 30 }, { w: 20, h: 20 }, area, "corner")).toEqual({ x: 120, y: 40 })
    expect(standAt({ x: 50, y: 50, w: 80, h: 30 }, { w: 80, h: 14 }, area, "edge")).toEqual({ x: 50, y: 36 })
  })
  test("いくつものアンカーは、まとめて囲む四角のそばに立てる", () => {
    expect(
      unionRect([
        { x: 10, y: 20, w: 30, h: 30 },
        { x: 100, y: 5, w: 20, h: 20 },
      ]),
    ).toEqual({ x: 10, y: 5, w: 110, h: 45 })
  })
})

describe("画面の外に出たアンカー", () => {
  const box = { x: 0, y: 0, ...area }
  test("上の辺が置ける範囲と重ならなければ外（物の一部が見えていても、上の辺が外なら外）", () => {
    expect(edgeOut({ x: 50, y: 50, w: 80, h: 30 }, { seen: box, lost: null }) !== null).toBe(false)
    expect(edgeOut({ x: 50, y: -10, w: 80, h: 30 }, { seen: box, lost: null }) !== null).toBe(true)
    expect(edgeOut({ x: 50, y: 310, w: 80, h: 30 }, { seen: box, lost: null }) !== null).toBe(true)
    expect(edgeOut({ x: -100, y: 50, w: 80, h: 30 }, { seen: box, lost: null }) !== null).toBe(true)
    expect(edgeOut({ x: -40, y: 50, w: 80, h: 30 }, { seen: box, lost: null }) !== null).toBe(false) // 上の辺の一部が見えている
    expect(edgeOut({ x: 420, y: 50, w: 80, h: 30 }, { seen: box, lost: null }) !== null).toBe(true)
  })
  test("見せるときのずらす量: 上に辺のスタンド（鳥）の分の余白 52px を足した四角の真ん中を、範囲の真ん中へ。範囲より大きい向きは、端から 4px の所に上の辺（左の辺。上は余白を足した所）をそろえる", () => {
    expect(revealShift({ x: 50, y: -200, w: 80, h: 40 }, area)).toEqual({ x: 110, y: 356 })
    expect(revealShift({ x: 500, y: 100, w: 80, h: 40 }, area)).toEqual({ x: -340, y: 56 })
    expect(revealShift({ x: 50, y: -200, w: 80, h: 500 }, area)).toEqual({ x: 110, y: 256 })
    // 余白を足さなければ、物の四角だけで決める
    expect(revealShift({ x: 50, y: -200, w: 80, h: 500 }, area, 4, 0)).toEqual({ x: 110, y: 204 })
  })
  test("点を、置ける範囲の端から pad の内側に収める（範囲の中ならそのまま）", () => {
    expect(pointInto({ x: 100, y: 100 }, box, 16)).toEqual({ x: 100, y: 100 })
    expect(pointInto({ x: -50, y: 100 }, box, 16)).toEqual({ x: 16, y: 100 })
    expect(pointInto({ x: 500, y: -20 }, box, 16)).toEqual({ x: 384, y: 16 })
    expect(pointInto({ x: 100, y: 900 }, box, 16)).toEqual({ x: 100, y: 284 })
    expect(pointInto({ x: 100, y: 900 }, { x: 40, y: 60, w: 100, h: 100 }, 16)).toEqual({ x: 100, y: 144 })
  })
  test("見える所がスクロールする物（リストの行の並び）の中なら、上の辺がその物の外に出たら外", () => {
    const rows = { x: 50, y: 100, w: 200, h: 120 }
    expect(edgeOut({ x: 60, y: 150, w: 180, h: 30 }, { seen: rows, lost: null }) !== null).toBe(false)
    expect(edgeOut({ x: 60, y: 240, w: 180, h: 30 }, { seen: rows, lost: null }) !== null).toBe(true) // リストの下に隠れた行
    expect(edgeOut({ x: 60, y: 80, w: 180, h: 30 }, { seen: rows, lost: null }) !== null).toBe(true) // リストの上に隠れた行
  })
  test("四角の重なり（重ならなければ大きさ 0）", () => {
    expect(intersectRect({ x: 0, y: 0, w: 100, h: 100 }, { x: 50, y: -20, w: 100, h: 60 })).toEqual({
      x: 50,
      y: 0,
      w: 50,
      h: 40,
    })
    expect(intersectRect({ x: 0, y: 0, w: 100, h: 100 }, { x: 200, y: 0, w: 10, h: 10 })).toMatchObject({ w: 0 })
  })
})

test("吹き出しの尾の高さ: アンカーとスタンドの下の辺の高い方から inset 上（min より下）", () => {
  const size = { w: 160, h: 60 }
  // 物が高ければ、スタンドの下の辺から
  expect(facingY({ x: -100, y: 0, w: 94, h: 96 }, { x: 0, y: 0 }, size, 6, 20)).toBe(54)
  // 物が低ければ、物の下の辺から（min より上には上げない）
  expect(facingY({ x: -100, y: 0, w: 94, h: 36 }, { x: 0, y: 0 }, size, 6, 20)).toBe(30)
  expect(facingY({ x: -100, y: 0, w: 94, h: 10 }, { x: 0, y: 0 }, size, 6, 20)).toBe(20)
})

test("いつもの立ち位置から範囲の端までの余地: 右なら立ち位置の左の端から右の端まで（物が右にはみ出せば負）、下なら上の端から下の端まで", () => {
  const area = { w: 400, h: 300 }
  // 右: 400 - 4（端の余白）- (100 + 50 + 6（すき間）)
  expect(roomBeside({ x: 100, y: 10, w: 50, h: 20 }, area, "right")).toBe(240)
  expect(roomBeside({ x: 380, y: 10, w: 50, h: 20 }, area, "right")).toBeLessThan(0)
  expect(roomBeside({ x: 100, y: 10, w: 50, h: 20 }, area, "below")).toBe(300 - 4 - 36)
  expect(roomBeside({ x: 100, y: 10, w: 50, h: 20 }, area, "left")).toBe(100 - 6 - 4)
})

describe("見える所で切る", () => {
  const seen = { x: 0, y: 100, w: 200, h: 100 }
  test("はみ出した辺は見える所で切り、中の辺は外に描く線の分（8px）だけ、見える所の端を越えずに見せる", () => {
    expect(clipPathOf({ x: 50, y: 80, w: 100, h: 60 }, seen)).toBe("inset(20px -8px -8px -8px)")
    expect(clipPathOf({ x: 3, y: 105, w: 100, h: 95 }, seen)).toBe("inset(-5px -8px 0px -3px)")
  })
  test("重なりの無い見える所には、何も残らない", () => {
    expect(noArea(intersectRect(seen, { x: 0, y: 300, w: 200, h: 50 }))).toBe(true)
    expect(noArea(intersectRect(seen, { x: 0, y: 150, w: 200, h: 100 }))).toBe(false)
  })
})

describe("囲むスクロールの外に隠れた物の縁", () => {
  const lane = { x: 0, y: 100, w: 200, h: 100 }
  const root = { x: 0, y: 0, w: 500, h: 180 }
  test("並びが見えていれば、並びと外のスクロールの重なりの、どの縁の向こうか", () => {
    const seen = seenThrough([lane, root])
    if (seen === "closed") throw new Error("closed")
    expect(seen).toEqual({ seen: { x: 0, y: 100, w: 200, h: 80 }, lost: null })
    expect(edgeOut({ x: 5, y: 70, w: 100, h: 60 }, seen)).toEqual({ edge: "top", near: [30, 30, 70, 5] })
    expect(edgeOut({ x: 5, y: 190, w: 100, h: 60 }, seen)).toEqual({ edge: "bottom", near: [10, 10, 190, 5] })
    expect(edgeOut({ x: 5, y: 110, w: 100, h: 60 }, seen)).toBeNull()
  })
  test("並びごと外へ出れば、見えている外のスクロールの縁（物の位置でなく並びの位置で見る）", () => {
    const seen = seenThrough([{ ...lane, y: 300 }, root])
    if (seen === "closed") throw new Error("closed")
    expect(seen).toEqual({ seen: root, lost: { ...lane, y: 300 } })
    expect(edgeOut({ x: 5, y: 50, w: 100, h: 60 }, seen)).toEqual({ edge: "bottom", near: [120, -130, 50, 5] })
  })
  test("畳んで広さの無い並びの物は、送っても見えない", () => {
    expect(seenThrough([{ ...lane, h: 0 }, root])).toBe("closed")
  })
})
