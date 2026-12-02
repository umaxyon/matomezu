// 絵文字の表（plugins/emoji/table.ts）: 行の形・: の入力サジェストの当たり方と並び・探す・肌色・最近使った物の並び
import { expect, test } from "bun:test"
import {
  colonQuery,
  type EmojiRow,
  parseEmojiTable,
  recentWith,
  searchEmoji,
  suggestEmoji,
  withSkinTone,
} from "../../../web/src/plugins/emoji/table"

const ROWS: EmojiRow[] = [
  ["😄", 0, ["smile"], "笑顔", ["わーい", "笑う"], "grinning face with smiling eyes", ["happy", "smile"], []],
  ["😏", 0, ["smirk"], "にやにや", ["にやり"], "smirking face", ["smirk"], []],
  ["😺", 3, ["smiley_cat"], "笑う猫", ["猫"], "grinning cat", ["cat", "smile"], []],
  ["🫠", 0, [], "溶ける顔", ["溶ける"], "melting face", ["melt", "smiley"], []],
  ["👍", 1, ["+1", "thumbsup"], "いいね", ["賛成"], "thumbs up", ["up"], ["👍🏻", "👍🏼", "👍🏽", "👍🏾", "👍🏿"]],
  [
    "🤝",
    1,
    ["handshake"],
    "握手",
    ["よろしく"],
    "handshake",
    ["deal"],
    ["🤝🏻", "🤝🏼", "🤝🏽", "🤝🏾", "🤝🏿", "🫱🏻‍🫲🏼", "🫱🏽‍🫲🏻", "🫱🏿‍🫲🏾"],
  ],
]
const table = parseEmojiTable(ROWS)

test("形に合わない表は読まない", () => {
  expect(() => parseEmojiTable([["😄", "0"]])).toThrow()
  expect(table.byChar.get("😏")?.ja).toBe("にやにや")
  expect(table.byChar.get("👍🏽")?.char).toBe("👍")
})

test(": と英字 2 字で当たる。数字の時刻・URL・ドライブの字・閉じた名前・1 字だけには出さない。日本語の直後には出す", () => {
  expect(colonQuery("今日の発表 :smi")).toBe(":smi")
  expect(colonQuery(":sm")).toBe(":sm")
  expect(colonQuery("発表:sm")).toBe(":sm")
  expect(colonQuery("a :+1")).toBe(":+1")
  expect(colonQuery("10:30pm")).toBeNull()
  expect(colonQuery("http://ex")).toBeNull()
  expect(colonQuery("C:Users")).toBeNull()
  expect(colonQuery("a :smile:")).toBeNull()
  expect(colonQuery("a :s")).toBeNull()
})

test("入力サジェストは GitHub の名前の頭 → 名前の途中 → 英語の名前と検索語の順。名前の無い物も英語で当たる。max で切る", () => {
  expect(suggestEmoji(table, ":smi", 6).map(e => e.char)).toEqual(["😄", "😏", "😺", "🫠"])
  expect(suggestEmoji(table, ":ile", 6).map(e => e.char)).toEqual(["😄", "😺", "🫠"])
  expect(suggestEmoji(table, ":melt", 6).map(e => e.char)).toEqual(["🫠"])
  expect(suggestEmoji(table, ":SM", 2).map(e => e.char)).toEqual(["😄", "😏"])
})

test("探す入力Formは日本語・英語の名前と検索語と GitHub の名前で引き、空白で分けた語が全部入る物", () => {
  expect(searchEmoji(table, "わーい").map(e => e.char)).toEqual(["😄"])
  expect(searchEmoji(table, "猫").map(e => e.char)).toEqual(["😺"])
  expect(searchEmoji(table, "smile cat").map(e => e.char)).toEqual(["😺"])
  expect(searchEmoji(table, "  ")).toHaveLength(ROWS.length)
})

test("肌色はその色の物を選ぶ。2 人の組は 2 人とも同じ色。違いが無い字と指定なしは元の字", () => {
  const up = table.byChar.get("👍")
  const shake = table.byChar.get("🤝")
  const cat = table.byChar.get("😺")
  if (!up || !shake || !cat) throw new Error("no row")
  expect(withSkinTone(up, 3)).toBe("👍🏽")
  expect(withSkinTone(shake, 5)).toBe("🤝🏿")
  expect(withSkinTone(up, 0)).toBe("👍")
  expect(withSkinTone(cat, 2)).toBe("😺")
})

test("最近使った物は頭に置き、同じ字は前から外し、数で切る", () => {
  expect(recentWith(["😄", "😏", "👍"], "👍", 3)).toEqual(["👍", "😄", "😏"])
  expect(recentWith(["😄", "😏"], "😺", 2)).toEqual(["😺", "😄"])
})
