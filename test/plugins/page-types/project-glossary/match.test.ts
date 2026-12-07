// 用語提案の字面の照らし: 語の当たり方の表と、どの提案を何と照らすか
import { expect, test } from "bun:test"
import { HITS_MAX, hitsOf, wayOf } from "../../../../web/src/plugins/page-types/project-glossary/match"

test.each([
  ["用語提案", "用語提案", "same"],
  ["ＡＩ　Ｒoom", "ai room", "same"],
  ["用語 提案", "用語提案", "same"],
  ["用語提案郵便", "用語提案", "contains"],
  ["提案", "用語提案", "within"],
  ["鍵", "鍵穴", undefined],
  ["空箱", "箱", undefined],
  ["鍵", "鍵", "same"],
  ["用語", "提案", undefined],
  [" ", "用語", undefined],
] as const)("語 %p と %p の当たり方は %p", (word, other, how) => {
  expect(wayOf(word, other)).toBe(how as never)
})

const term = (id: string, name: string) => ({ id, term: name, meaning: `${name}の意味`, category: "画面" })
const known = {
  terms: [term("1", "書庫ホーム"), term("2", "書庫")],
  banned: [
    { id: "3", word: "箱", instead: "フィールド" },
    { id: "4", word: "書庫箱", instead: "" },
  ],
  proposed: [{ word: "新書庫", from: "b" }],
}
const words = (wanted: Parameters<typeof hitsOf>[0]) =>
  hitsOf(wanted, known).hits.map(h => `${h.in} ${h.how} ${h.word}`)

test("同じ語の字面の当たりが先で、意味の文に使わない言葉が 1 字でも出れば当たる", () => {
  expect(words({ word: "書庫", fresh: true, meaning: "名前の箱" })).toEqual([
    "term same 書庫",
    "term within 書庫ホーム",
    "banned within 書庫箱",
    "proposed within 新書庫",
    "meaning contains 箱",
  ])
})

test("直す行とは照らさず、用語の変わらない直しと外すは、ほかの確かめ待ちの語とだけ照らす", () => {
  expect(words({ word: "書庫ホーム", fresh: true, meaning: "", row: "1" })).toEqual(["term contains 書庫"])
  expect(words({ word: "書庫", fresh: false, meaning: "", row: "2" })).toEqual(["proposed within 新書庫"])
})

test("控える字面の当たりは上限までで、残りは数だけ", () => {
  const terms = Array.from({ length: HITS_MAX + 3 }, (_, i) => term(`t${i}`, `書庫${i}`))
  const found = hitsOf({ word: "書庫", fresh: true, meaning: "" }, { terms, banned: [], proposed: [] })
  expect([found.hits.length, found.more]).toEqual([HITS_MAX, 3])
})
