// 印刷で文書を紙ごとに切ってよい所（base/utils/line-breaks.ts）
import { expect, test } from "bun:test"
import { lineBreaks } from "../../../web/src/plugins/base/utils/line-breaks"

test("切ってよい所は、どの四角にもまたがれていない四角の下端（切り上げ）", () => {
  // 字の行 0〜20・20〜40 と、20〜60 にまたがる画像の箱: 40 は画像にまたがれるので切らない
  expect(
    lineBreaks(
      [
        { top: 0, bottom: 20.2 },
        { top: 20.2, bottom: 40 },
        { top: 25, bottom: 60 },
        { top: 60, bottom: 80 },
      ],
      80,
    ),
  ).toEqual([21, 60])
})
