// 文中の言葉をリンクにする（base/markdown/word-links.ts）: 読んだ文書の普通の文字の見える字だけを探し、原文の位置で一覧にする。文字を割る
import { expect, test } from "bun:test"
import { parseMarkdown, splitWords, type WordFinder, wordLinksOf } from "../../../web/src/plugins/base/markdown"
import { splitWordsByRuns } from "../../../web/src/plugins/base/markdown/word-links"

const find: WordFinder = text =>
  [...text.matchAll(/M-\d+/g)].map(m => ({ at: m.index, length: m[0].length, target: m[0] }))
const linksIn = (source: string) =>
  wordLinksOf(parseMarkdown(source), find).map(l => [source.slice(l.at, l.at + l.length), l.at])

test("段落・見出し・引用・リスト・表・強調の中の普通の文字から、原文の位置で見つける", () => {
  const source =
    "# M-1 見出し\n\n本文 M-2 と **強調 M-3** と *M-4*\n\n> 引用 M-5\n\n- 項目 M-6\n\n| a |\n|---|\n| M-7 |\n"
  expect(linksIn(source).map(([w]) => w)).toEqual(["M-1", "M-2", "M-3", "M-4", "M-5", "M-6", "M-7"])
  for (const [word, at] of linksIn(source)) expect(source.slice(at as number, (at as number) + 3)).toBe(word as string)
})

test("コードスパン・コードの塊・既存のリンク・画像の中は探さない", () => {
  const source = "`M-1` と [M-2](https://example.com) と ![M-3](x) と M-4\n\n```\nM-5\n```\n"
  expect(linksIn(source).map(([w]) => w)).toEqual(["M-4"])
})

test("エスケープ・文字参照を含む字の中でも探し、置き換えをまるごと入れた原文の位置で一覧にする", () => {
  expect(linksIn("M\\-1 と M-2")).toEqual([
    ["M\\-1", 0],
    ["M-2", 7],
  ])
  expect(linksIn("a &amp; M&#45;3 b")).toEqual([["M&#45;3", 8]])
  expect(linksIn("**M\\-4 強調**")).toEqual([["M\\-4", 2]])
})

test("引用の続きの行（行の頭の > を飛ばす字）でも探し、間の原文の字は入れない", () => {
  const source = "> 一行目\n> M-5 と M-6\n"
  expect(linksIn(source)).toEqual([
    ["M-5", source.indexOf("M-5")],
    ["M-6", source.indexOf("M-6")],
  ])
})

test("置き換えの字の途中で始まる・終わる所は、リンクにしない", () => {
  // &#x1F600; は見える字 2 つ（サロゲートの組）。a からその 1 つ目までは途中で終わり、2 つ目まではまるごと
  const upTo =
    (length: number): WordFinder =>
    () => [{ at: 0, length, target: "t" }]
  expect(wordLinksOf(parseMarkdown("a&#x1F600;"), upTo(2))).toEqual([])
  expect(wordLinksOf(parseMarkdown("a&#x1F600;"), upTo(3))).toEqual([{ at: 0, length: 10, target: "t" }])
})

test("字を、リンクにする所と、見える字と原文の対応ごとの切れ端に割る（置き換えは切らない）", () => {
  const source = "x M\\-1 y"
  const text = parseMarkdown(source).blocks[0]
  if (text?.kind !== "paragraph" || text.children[0]?.kind !== "text") throw new Error("段落の字でない")
  const { value, runs } = text.children[0]
  expect(splitWordsByRuns(value, runs, wordLinksOf(parseMarkdown(source), find))).toEqual([
    { kind: "text", runs: [{ at: 0, length: 2, range: { start: 0, end: 2 } }] },
    {
      kind: "link",
      target: "M-1",
      runs: [
        { at: 2, length: 1, range: { start: 2, end: 3 } },
        { at: 3, length: 1, range: { start: 3, end: 5 } },
        { at: 4, length: 1, range: { start: 5, end: 6 } },
      ],
    },
    { kind: "text", runs: [{ at: 5, length: 2, range: { start: 6, end: 8 } }] },
  ])
})

test("文字を、リンクにする所で割る。リンクの無い文字は 1 片、重なる・はみ出す所は使わない", () => {
  expect(splitWords("a M-1 b", [{ at: 2, length: 3, target: "t" }])).toEqual([
    { kind: "text", text: "a ", at: 0 },
    { kind: "link", text: "M-1", at: 2, target: "t" },
    { kind: "text", text: " b", at: 5 },
  ])
  expect(splitWords("abc", [])).toEqual([{ kind: "text", text: "abc", at: 0 }])
  expect(splitWords("abc", [{ at: 2, length: 5, target: "t" }])).toEqual([{ kind: "text", text: "abc", at: 0 }])
})
