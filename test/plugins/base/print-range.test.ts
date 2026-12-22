// 印刷範囲（previewed.ts の inRange・previewedOf と、右サイドパネルのチェックの計算 print-range.ts）: 並べるエントリを絞り、
// 紙の並び・境目の確かめ・HTML の書き出しのタブが絞った並びで動く。紙に入れる名前・設定の持ち主・ロックはブックのまま
import { describe, expect, test } from "bun:test"
import type { AnyPage } from "../../../web/src/core/schema/book"
import { WHOLE_RANGE } from "../../../web/src/core/stage"
import { entrySheets, hasCrossing } from "../../../web/src/plugins/base/print-preview/entry-sheets"
import { exportTabsOf } from "../../../web/src/plugins/base/print-preview/export-tabs"
import { checkedRangeOf, printCheckOpen } from "../../../web/src/plugins/base/print-preview/panel-id"
import { inRange, previewedOf } from "../../../web/src/plugins/base/print-preview/previewed"
import { checkOf, hasRangeChoice, toggled } from "../../../web/src/plugins/base/print-preview/print-range"
import { PRINT_PREVIEW_BACKGROUND } from "../../../web/src/plugins/base/print-preview/settings"
import { NEST_BOX } from "../../boxes"
import { drawingPage, SLIDE, testBinder, testBook, testPage, withSlide } from "../../lineup"
import { CORE_CATALOG } from "../../support"

// 背景に形を 1 つ持つスライド（背景を必ず刷るので、紙に並ぶ）
const backdrop = { id: "bg", item: "@matomezu/slide:slide-ellipse", x: 10, y: 10, w: 100, h: 60, props: {} }
const slide = (id: string) => withSlide(testPage(SLIDE, id, { title: id.toUpperCase() }) as AnyPage, [backdrop])
const book = testBook(
  "b1",
  "設計",
  [
    drawingPage("p1", { title: "概要" }),
    testBinder("f1", "スライド", SLIDE, slide("s1"), slide("s2"), slide("s3")),
    drawingPage("p2", { title: "メモ" }),
  ],
  { settings: { [PRINT_PREVIEW_BACKGROUND.id]: "always" } },
)
const ids = (lineup: ReturnType<typeof inRange>) =>
  lineup.map(e => (e.kind === "binder" ? `${e.id}[${e.lineup.map(p => p.id).join(",")}]` : e.id))

describe("並べるエントリを印刷範囲で絞る", () => {
  test("全部ならそのまま。バインダはまるごと、バインダの中のページはそのページだけを持つバインダで、並びの順に残す", () => {
    expect(inRange(book.lineup, WHOLE_RANGE)).toBe(book.lineup)
    expect(ids(inRange(book.lineup, ["f1"]))).toEqual(["f1[s1,s2,s3]"])
    expect(ids(inRange(book.lineup, ["p2", "s3", "s1"]))).toEqual(["f1[s1,s3]", "p2"])
  })

  test("並びに無い id（消えた物）は黙って外す", () => {
    expect(ids(inRange(book.lineup, ["gone", "p1"]))).toEqual(["p1"])
    expect(inRange(book.lineup, ["gone"])).toEqual([])
  })

  test("絞っても、紙に入れる名前・設定の持ち主・ロックはブックの物", () => {
    const whole = previewedOf(book, null, null)
    const some = previewedOf(book, null, null, ["f1"])
    expect(some?.id).toBe("b1")
    expect(some?.name).toBe("設計")
    expect(some?.holder).toBe(book)
    expect(some?.lock).toEqual(whole?.lock)
  })

  test("紙の並び（通し番号のもと）と HTML の書き出しのタブは、絞った並びだけ", () => {
    const some = previewedOf(book, null, null, ["f1"])
    if (!some) throw new Error("no previewed")
    expect(entrySheets(CORE_CATALOG, some).sheets.map(s => s.page)).toEqual(["s1", "s2", "s3"])
    expect(exportTabsOf(some)).toEqual([{ title: "スライド", pages: ["s1", "s2", "s3"] }])
  })
})

describe("右サイドパネルのチェックで印刷範囲を替える", () => {
  test("全部から 1 つを外すと、残りの id。外したバインダのページを 1 枚入れると、そのページだけ", () => {
    const noSlides = toggled(book.lineup, WHOLE_RANGE, "f1", false)
    expect(noSlides).toEqual(["p1", "p2"])
    expect(toggled(book.lineup, noSlides, "s2", true)).toEqual(["p1", "s2", "p2"])
  })

  test("バインダのページを全部入れればバインダの id にまとめ、並びが全部入れば全部に戻す", () => {
    const one = toggled(book.lineup, ["f1"], "s2", false)
    expect(one).toEqual(["s1", "s3"])
    expect(toggled(book.lineup, one, "s2", true)).toEqual(["f1"])
    expect(toggled(book.lineup, ["p1", "f1"], "p2", true)).toBe(WHOLE_RANGE)
  })

  test("バインダは、ページが全部なら on、一部なら some、無ければ off。ページはそのページが入っているか", () => {
    expect(checkOf(book.lineup, WHOLE_RANGE, "f1")).toBe("on")
    expect(checkOf(book.lineup, ["s1"], "f1")).toBe("some")
    expect(checkOf(book.lineup, ["s1", "s2", "s3"], "f1")).toBe("on")
    expect(checkOf(book.lineup, ["p1"], "f1")).toBe("off")
    expect(checkOf(book.lineup, ["f1"], "s2")).toBe("on")
    expect(checkOf(book.lineup, ["s1"], "s2")).toBe("off")
    expect(checkOf(book.lineup, ["p1"], "p1")).toBe("on")
  })
})

describe("印刷の前のチェックと、範囲を選べるか", () => {
  // 1 枚目の紙の右の端をまたいだ箱を持つ可変ページ
  const crossing = drawingPage("c1", {
    title: "またぐ",
    grows: "right-down",
    items: [{ id: "x", item: NEST_BOX, x: 1080, y: 40, w: 100, h: 64, props: {} }],
  })
  const mixed = testBook("b2", "混ざる", [crossing, testBinder("f1", "スライド", SLIDE, slide("s1"))])

  test("またいだ形を確かめるのは印刷範囲の中だけ", () => {
    const check = (range: readonly string[] | typeof WHOLE_RANGE) => {
      const previewed = previewedOf(mixed, null, null, range)
      return previewed !== null && hasCrossing(CORE_CATALOG, previewed)
    }
    expect(check(WHOLE_RANGE)).toBe(true)
    expect(check(["c1"])).toBe(true)
    expect(check(["f1"])).toBe(false)
  })

  test("印刷の前のチェックの右サイドパネルは、開こうとした印刷範囲を持つ", () => {
    for (const range of [WHOLE_RANGE, ["f1"], ["s1", "c1"]] as const) {
      expect(checkedRangeOf(printCheckOpen("b2", range).subject, "b2")).toEqual(range)
    }
  })

  test("選べる物が 2 つ以上のときだけ、範囲を選べる", () => {
    expect(hasRangeChoice(book.lineup)).toBe(true)
    expect(hasRangeChoice([drawingPage("p1")])).toBe(false)
    expect(hasRangeChoice([testBinder("f1", "スライド", SLIDE, slide("s1"))])).toBe(false)
    expect(hasRangeChoice([testBinder("f1", "スライド", SLIDE, slide("s1"), slide("s2"))])).toBe(true)
  })
})
