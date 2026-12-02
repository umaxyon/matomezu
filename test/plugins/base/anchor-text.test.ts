// 字のアンカー（base/stand/anchor-text.ts）: 描いた字がページの今の字と違うとき、今の字の位置と描いた字の位置を、字の違いで写して照らす。
// 選んだ字が今の字に無ければ（違う字になっていれば）選べない
import { expect, test } from "bun:test"
import { GONE } from "../../../web/src/core/text-span"
import { type AnchorText, heldText, NO_SPAN } from "../../../web/src/plugins/base/stand/anchor-text"

const anchorText = (text: string): AnchorText => ({ text, stands: "always", rangesOf: () => [], spanOf: () => NO_SPAN })
const at = (text: string, word: string) => {
  const start = text.indexOf(word)
  return { field: "text", start, end: start + word.length }
}

test("描いた字が今の字と同じなら、位置はそのまま", () => {
  const held = heldText({} as Element, anchorText("前 ここ 後"), "前 ここ 後")
  expect(held.toDrawn(at("前 ここ 後", "ここ"))).toEqual(at("前 ここ 後", "ここ"))
  expect(held.toNow(at("前 ここ 後", "ここ"))).toEqual(at("前 ここ 後", "ここ"))
})

test("読み直しを待つ間（描いた字が古い）に選んだ字は、今の字の位置のスパンになる。今の字の位置は、描いた字の位置へ写して引く", () => {
  const drawn = "前 ここ 後"
  const now = "まえがき 前 ここ 後"
  const held = heldText({} as Element, anchorText(drawn), now)
  expect(held.toNow(at(drawn, "ここ"))).toEqual(at(now, "ここ"))
  expect(held.toDrawn(at(now, "ここ"))).toEqual(at(drawn, "ここ"))
})

test("選んだ字が今の字で違う字になっていれば、選べない（GONE）", () => {
  const held = heldText({} as Element, anchorText("前 ここ 後"), "前 そこ 後")
  expect(held.toNow(at("前 ここ 後", "ここ"))).toBe(GONE)
})
