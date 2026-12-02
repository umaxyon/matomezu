// 絵文字パネルの一覧（plugins/emoji/grid.ts）: 節の並び（最近使った物・種類ごと・探した結果）と、矢印のキーでマスを動かす先
import { expect, test } from "bun:test"
import {
  type At,
  type Cell,
  movedAt,
  NO_EMOJI,
  panelSections,
  type Section,
  TO_SEARCH,
} from "../../../web/src/plugins/emoji/grid"
import { type EmojiRow, parseEmojiTable } from "../../../web/src/plugins/emoji/table"

const ROWS: EmojiRow[] = [
  ["😄", 0, ["smile"], "笑顔", [], "smile", [], []],
  ["👍", 1, ["+1"], "いいね", [], "thumbs up", [], ["👍🏻", "👍🏼", "👍🏽", "👍🏾", "👍🏿"]],
  ["🐶", 3, ["dog"], "犬", [], "dog", [], []],
]
const table = parseEmojiTable(ROWS)

test("探す字が空なら、最近使った物（あれば）と種類ごとの節。字は肌色で書き、最近使った物は書いたままの字", () => {
  const sections = panelSections(table, ["👍🏽", "🆕"], "", 2)
  expect(sections.map(s => s.id)).toEqual(["recent", "g0", "g1", "g3"])
  expect(sections[0]?.cells.map(c => [c.char, c.emoji === NO_EMOJI ? "none" : c.emoji.char])).toEqual([
    ["👍🏽", "👍"],
    ["🆕", "none"],
  ])
  expect(sections[2]?.cells.map(c => c.char)).toEqual(["👍🏼"])
  expect(panelSections(table, [], "", 0).map(s => s.id)).toEqual(["g0", "g1", "g3"])
})

test("探す字があれば、探した結果の節だけ。当たらなければ節は無い", () => {
  expect(panelSections(table, ["😄"], "犬", 0).map(s => [s.id, s.cells.map(c => c.char)])).toEqual([["found", ["🐶"]]])
  expect(panelSections(table, [], "zzz", 0)).toEqual([])
})

// 8 列の節: 10 マスの節（2 行目は 2 マス）と 3 マスの節
const cells = (n: number): Cell[] => Array.from({ length: n }, (_, i) => ({ char: `${i}`, emoji: NO_EMOJI }))
const SECTIONS: Section[] = [
  { id: "a", title: "x" as never, cells: cells(10) },
  { id: "b", title: "x" as never, cells: cells(3) },
]
const move = (at: At, key: Parameters<typeof movedAt>[2]) => movedAt(SECTIONS, at, key)

test("←→ は節をまたいで 1 つずつ。端では動かない", () => {
  expect(move({ section: 0, index: 9 }, "ArrowRight")).toEqual({ section: 1, index: 0 })
  expect(move({ section: 1, index: 0 }, "ArrowLeft")).toEqual({ section: 0, index: 9 })
  expect(move({ section: 1, index: 2 }, "ArrowRight")).toEqual({ section: 1, index: 2 })
  expect(move({ section: 0, index: 0 }, "ArrowLeft")).toEqual({ section: 0, index: 0 })
})

test("↓ は同じ列の下の行。下の行が短ければその行の最後、節の最後の行からは次の節の同じ列（短ければ最後）", () => {
  expect(move({ section: 0, index: 1 }, "ArrowDown")).toEqual({ section: 0, index: 9 })
  expect(move({ section: 0, index: 5 }, "ArrowDown")).toEqual({ section: 0, index: 9 })
  expect(move({ section: 0, index: 9 }, "ArrowDown")).toEqual({ section: 1, index: 1 })
  expect(move({ section: 1, index: 2 }, "ArrowDown")).toEqual({ section: 1, index: 2 })
})

test("↑ は同じ列の上の行。節の最初の行からは前の節の最後の行の同じ列（短ければ最後）、一番上の行からは探す入力Form", () => {
  expect(move({ section: 0, index: 9 }, "ArrowUp")).toEqual({ section: 0, index: 1 })
  expect(move({ section: 1, index: 0 }, "ArrowUp")).toEqual({ section: 0, index: 8 })
  expect(move({ section: 1, index: 2 }, "ArrowUp")).toEqual({ section: 0, index: 9 })
  expect(move({ section: 0, index: 3 }, "ArrowUp")).toBe(TO_SEARCH)
})
