// スパン（core/text-span.ts）: 文字列の違いでスパンを写す。違いより前はそのまま、後ろはずらし、範囲の字を置き換えたら置き換えた字に付き、境に足した字は含めず、
// 字が全部消えたら無くなる。アノテーションの結び付く物としての確かめと写し（core/annotation.ts の fits・prune）と、書き込みの道（core/perform-world.ts の performIn と、core/perform-world-changes.ts）

import { expect, test } from "bun:test"
import { USER } from "../../web/src/core/actor"
import { type Annotation, annotationsForAi, checkAnnotations, prune } from "../../web/src/core/annotation"
import { NO_CONTROL_CENTER } from "../../web/src/core/def/action"
import { tablesOf } from "../../web/src/core/folders-books"
import { performIn } from "../../web/src/core/perform-world"
import { followSpan, GONE, spanFits, type TextSpan, textChanges } from "../../web/src/core/text-span"
import { testBook, testPage } from "../lineup"
import { CORE_CATALOG, libraryWith } from "../support"

// before の中の字 word に付けたスパンを、after へ写した先の字（無くなれば GONE）
function moved(before: string, word: string, after: string): string | typeof GONE {
  const start = before.indexOf(word)
  const span: TextSpan = { field: "text", start, end: start + word.length }
  const to = followSpan(span, textChanges(before, after))
  return to === GONE ? GONE : after.slice(to.start, to.end)
}

test("違いより前も後ろも、スパンの字はそのまま", () => {
  expect(moved("あいう ここ えお", "ここ", "XXあいう ここ えお")).toBe("ここ")
  expect(moved("あいう ここ えお", "ここ", "あいう ここ えおYY")).toBe("ここ")
  expect(moved("あいう ここ えお", "ここ", "あ ここ えおおお")).toBe("ここ")
})

test("離れた 2 か所の違い（行をまたぐ）でも、間のスパンは消えも広がりもしない", () => {
  const before = "一行目\n二行目の ここ です\n三行目"
  const after = "一行目を直した\n二行目の ここ です\n三行目も直した"
  expect(moved(before, "ここ", after)).toBe("ここ")
  expect(moved("a ここ b c", "ここ", "A ここ b C")).toBe("ここ")
  expect(moved("あいうえお ここ かきくけこ", "ここ", "さしすせそ ここ たちつてと")).toBe("ここ")
  expect(moved("今日は会議があります ここ 明日は休みです", "ここ", "今日は打ち合わせ ここ 明日は出かけます")).toBe(
    "ここ",
  )
})

test("スパンの中を直すと、スパンが伸び縮みする", () => {
  expect(moved("前 会議を午後に移す 後", "会議を午後に移す", "前 会議を明日の午前に移す 後")).toBe(
    "会議を明日の午前に移す",
  )
  expect(moved("前 会議を午後に移す 後", "会議を午後に移す", "前 会議を移す 後")).toBe("会議を移す")
})

test("スパンの字を丸ごと置き換えたら、置き換えた字に付く。字が全部消えて何も足さなければ無くなる", () => {
  expect(moved("前 ここ 後", "ここ", "前 そこ 後")).toBe("そこ")
  expect(moved("前 ここ 後", "ここ", "前  後")).toBe(GONE)
  expect(moved("前\nここ\n後", "ここ", "前\n後")).toBe(GONE)
})

test("スパンの端に掛かる違いは、違いの後の字を含める側へ動かす", () => {
  expect(moved("abc ここだよ def", "ここだよ", "abc あそこだよ def")).toBe("あそこだよ")
  expect(moved("abc ここだよ xyz", "ここだよ", "abc ここだね xyz")).toBe("ここだね")
})

test("境に足した字は含めない", () => {
  expect(moved("前ここ後", "ここ", "前XXここ後")).toBe("ここ")
  expect(moved("前ここ後", "ここ", "前ここYY後")).toBe("ここ")
})

test("サロゲートペアの途中で違いを切らない", () => {
  expect(moved("x 😀ここ y", "ここ", "x 😁ここ y")).toBe("ここ")
  const before = "a😀b"
  const changes = textChanges(before, "a😁b")
  expect(changes).toEqual([{ start: 1, end: 3, length: 2 }])
})

test("スパンは、空でなく、文字列の中で、サロゲートペアの途中で切れていない", () => {
  const text = "a😀b"
  expect(spanFits({ field: "text", start: 0, end: 4 }, text)).toBe(true)
  expect(spanFits({ field: "text", start: 1, end: 1 }, text)).toBe(false)
  expect(spanFits({ field: "text", start: 0, end: 5 }, text)).toBe(false)
  expect(spanFits({ field: "text", start: 2, end: 4 }, text)).toBe(false)
})

const md = (text: string) => testPage("@matomezu/markdown:markdown", "m", { text })
const spanNote = (id: string, span: TextSpan): Annotation => ({
  id,
  annotation: "@matomezu/base:note",
  anchors: [span],
  props: { workroom: "w", text: "x", bubble: true, addedAt: "t", removeOnRead: false },
})

test("prune はスパンを写し、字が全部消えた物を消す。変わらなければ同じ並び", () => {
  const before = md("前 ここ 後 そこ")
  const after = md("前置き ここ 後")
  const list = [
    spanNote("n1", { field: "text", start: 2, end: 4 }),
    spanNote("n2", { field: "text", start: 7, end: 9 }),
  ]
  expect(prune(list, before, after).map(a => [a.id, a.anchors])).toEqual([
    ["n1", [{ field: "text", start: 4, end: 6 }]],
  ])
  expect(prune(list, before, before)).toBe(list)
})

test("タイプが名乗らないフィールドのスパンと、文字列の外のスパンは W019（マークダウンは text を名乗る）", () => {
  const page = md("前 ここ 後")
  const warn = (span: TextSpan) => checkAnnotations(CORE_CATALOG, page, [spanNote("n", span)]).map(w => w.code)
  expect(warn({ field: "text", start: 2, end: 4 })).toEqual([])
  expect(warn({ field: "title", start: 0, end: 1 })).toEqual(["W019"])
  expect(warn({ field: "text", start: 2, end: 40 })).toEqual(["W019"])
})

const CTX = {
  catalog: CORE_CATALOG,
  controlCenter: NO_CONTROL_CENTER,
  lang: "en",
  newId: () => "n",
  now: "2026-11-01T00:00:00.000Z",
  today: "2026-11-01",
  actor: USER,
} as const

// 状態 tables の、ページ m の原文の「前」を「まえがき」に替えたときの、m のアノテーション
function rewritten(tables: ReturnType<typeof libraryWith>) {
  const world = {
    ...tables,
    settings: {},
    annotations: { m: [spanNote("n1", { field: "text", start: 2, end: 4 })] },
    participants: [],
    records: {},
    counters: {},
  }
  return performIn(
    world,
    "@matomezu/base:page-update",
    { fields: { find: "前", replace: "まえがき" } },
    { page: "m" },
    CTX,
  )
}

test("原文を変える書き込みで、そのページのスパンが写る（ブックのページと、ブックの外のページ）", () => {
  const moved = { ok: true, annotations: { m: [{ anchors: [{ field: "text", start: 5, end: 7 }] }] } }
  expect(rewritten(tablesOf([testBook("d", "D", [md("前 ここ 後")])]) as never)).toMatchObject(moved)
  expect(rewritten(libraryWith([], [md("前 ここ 後")]))).toMatchObject(moved)
})

test("違いの字が多すぎる行は、前後の同じ字を除いた 1 つの違いにする", () => {
  const before = `x${"a".repeat(1500)}y`
  const after = `x${"b".repeat(1500)}y`
  expect(textChanges(before, after)).toEqual([{ start: 1, end: 1501, length: 1500 }])
})

test("AI に見せるスパンの結び付く物には、その字を quote に添える（id はそのまま）", () => {
  const page = md("前 ここ 後")
  const note: Annotation = {
    id: "n",
    annotation: "@matomezu/base:note",
    anchors: ["x", { field: "text", start: 2, end: 4 }],
    props: {},
  }
  expect(annotationsForAi(CORE_CATALOG, page, [note])[0]?.anchors as unknown).toEqual([
    "x",
    { field: "text", start: 2, end: 4, quote: "ここ" },
  ])
})
