// 指す物を抜いて重ねるモーダルの吹き出しの置き方: 抜いた所の下、入らなければ上・右・左、どれも無理なら、横長で低くして窓の端。窓の端からはみ出さない
import { expect, test } from "bun:test"
import { bubbleAt, clearCorner, lowBubbleAt } from "../../../web/src/plugins/base/dialog-host/cutout-place"
import { movedTo } from "../../../web/src/plugins/base/tour-run/state"

const VIEW = { width: 1000, height: 800 }
const SIZE = { width: 300, height: 100 }

test("抜いた所が無ければ窓の真ん中に出す", () => {
  expect(bubbleAt(null, SIZE, VIEW)).toEqual({ left: 350, top: 350 })
})

test("下に入れば下に、抜いた所の真ん中に合わせて出す。窓の左の端からははみ出さない", () => {
  expect(bubbleAt({ left: 400, top: 100, width: 200, height: 50 }, SIZE, VIEW)).toEqual({ left: 350, top: 162 })
  expect(bubbleAt({ left: 0, top: 100, width: 40, height: 50 }, SIZE, VIEW)).toEqual({ left: 12, top: 162 })
})

test("下に入らなければ上に、上にも入らなければ右か左に、どれも無理なら出す所が無い", () => {
  expect(bubbleAt({ left: 400, top: 700, width: 200, height: 50 }, SIZE, VIEW)).toEqual({ left: 350, top: 588 })
  expect(bubbleAt({ left: 100, top: 50, width: 100, height: 700 }, SIZE, VIEW)).toEqual({ left: 212, top: 350 })
  expect(bubbleAt({ left: 650, top: 50, width: 300, height: 700 }, SIZE, VIEW)).toEqual({ left: 338, top: 350 })
  expect(bubbleAt({ left: 0, top: 0, width: 1000, height: 800 }, SIZE, VIEW)).toBeNull()
})

test("右か左に少しだけ入らないなら、窓の端に寄せて少し重ねて出す", () => {
  expect(bubbleAt({ left: 250, top: 50, width: 500, height: 700 }, SIZE, VIEW)).toEqual({ left: 688, top: 350 })
  expect(bubbleAt({ left: 260, top: 50, width: 700, height: 700 }, SIZE, VIEW)).toEqual({ left: 12, top: 350 })
  expect(bubbleAt({ left: 200, top: 50, width: 600, height: 700 }, SIZE, VIEW)).toBeNull()
})

test("横長で低い吹き出しは窓の下の端に、上の端なら重ならないときは上の端に出す", () => {
  const low = { width: 760, height: 200 }
  expect(lowBubbleAt({ left: 40, top: 60, width: 900, height: 700 }, low, VIEW)).toEqual({ left: 120, top: 588 })
  expect(lowBubbleAt({ left: 40, top: 220, width: 900, height: 570 }, low, VIEW)).toEqual({ left: 120, top: 12 })
})

test("一緒に抜く所があれば、どれも隠さない所に出し、入る所が無ければ指す物だけを避ける", () => {
  const button = { left: 500, top: 770, width: 30, height: 30 }
  const menu = { left: 500, top: 400, width: 180, height: 366 }
  expect(bubbleAt(button, SIZE, VIEW, [menu])).toEqual({ left: 440, top: 288 })
  expect(bubbleAt(button, SIZE, VIEW, [{ ...menu, top: 20, height: 746 }])).toEqual({ left: 188, top: 360 })
  const all = { left: 0, top: 0, width: 1000, height: 800 }
  expect(bubbleAt(button, SIZE, VIEW, [all])).toEqual(bubbleAt(button, SIZE, VIEW))
})

test("ツアーのスポットを移ると、見たスポットの数は見せたうちで一番先のスポットまで（戻っても減らない）", () => {
  const run = {
    key: "k",
    spots: [{ text: "a" }, { text: "b" }, { text: "c" }],
    at: 0,
    seen: 1,
    asking: false,
    tourScreen: "none",
    from: { screen: "s", stage: "none", to: "nothing" as const },
  }
  const forward = movedTo(movedTo(run, 1), 2)
  expect(forward.seen).toBe(3)
  expect(movedTo(forward, 0)).toMatchObject({ at: 0, seen: 3 })
})

test("パネルは右下に置き、抜いた所か吹き出しに重なるなら、重ならない隅へ移す。どこも重なれば右下のまま", () => {
  const panel = { width: 220, height: 250 }
  const corner = (...avoid: Parameters<typeof clearCorner>[1]) => clearCorner(panel, avoid, VIEW)
  const submit = { left: 660, top: 740, width: 100, height: 40 }
  const atLeft = { left: 20, top: 700, width: 100, height: 40 }
  const atTop = { left: 900, top: 20, width: 50, height: 40 }
  expect(corner()).toBe("bottom-right")
  expect(corner({ left: 300, top: 300, width: 100, height: 40 })).toBe("bottom-right")
  expect(corner(submit)).toBe("bottom-right")
  expect(corner({ ...submit, left: 750 })).toBe("bottom-left")
  expect(corner({ ...submit, left: 750 }, atLeft)).toBe("top-right")
  expect(corner({ ...submit, left: 750 }, atLeft, atTop)).toBe("top-left")
  expect(corner({ left: 0, top: 0, width: 1000, height: 800 })).toBe("bottom-right")
})
