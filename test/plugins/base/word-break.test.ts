// 語の途中の折り目（base の text/word-break.ts）: 幅で折った所の前後の字の種類で見分ける

import { expect, test } from "bun:test"
import { clampRich, TEXT_LOOK, wrapRich } from "../../../web/src/plugins/base"
import { brokenWordsIn } from "../../../web/src/plugins/base/text/word-break"

const FONT = TEXT_LOOK.caption
// 字 text を、全角 n 字の幅で折った行の、語の途中の折り目
const broken = (text: string, n: number) => brokenWordsIn(wrapRich(text, FONT.size * n + 0.5, FONT, "rich"))

test.each([
  ["カタカナどうし", "画面ブラウザ", 4, [{ before: "ブラ", after: "ウザ" }]],
  ["長音を含むカタカナ", "画面サーバー", 5, [{ before: "サー", after: "バー" }]],
  ["漢字どうし", "ブックを保存", 5, [{ before: "保", after: "存" }]],
  ["々を含む漢字", "人々", 1, [{ before: "人", after: "々" }]],
  ["平仮名どうし", "ありがとう", 3, []],
  ["種類が変わる所", "漢字かな", 2, []],
  ["中黒の後", "あいう・カナ", 4, []],
] as const)("%s", (_, text, n, want) => {
  expect(broken(text, n)).toEqual([...want])
})

test("1 行に収まらない英数字の語を字で切った所は語の途中、空白で折った所は違う", () => {
  expect(broken("abcdefghijklmnopqrstuvwxyz", 4).length).toBeGreaterThan(0)
  expect(broken("ab cd", 2)).toEqual([])
})

test("手の改行は語の途中でない", () => {
  expect(broken("ブラ\nウザ", 10)).toEqual([])
})

test("… で出さなくなった行との境は入れない", () => {
  const lines = wrapRich("画面ブラウザ", FONT.size * 4 + 0.5, FONT, "rich")
  expect(brokenWordsIn(clampRich(lines, 1, FONT.size * 4, FONT))).toEqual([])
})
