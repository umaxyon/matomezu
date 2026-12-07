import { describe, expect, test } from "bun:test"
import {
  findPage,
  holds,
  keepsPageTypes,
  NO_BINDER,
  NO_PAGE,
  pagesOf,
  RESET_SETTING,
  withSettings,
} from "../../web/src/core/book"
import { checkBooks } from "../../web/src/core/book-read"
import { resolvePaper } from "../../web/src/core/paper"
import { PAPER_IDS } from "../../web/src/plugins/base"
import { choosablePapers, defaultPaper, paperChoices } from "../../web/src/plugins/base/pages/pages"
import { moveEntry } from "../../web/src/plugins/base/utils/lineup"
import { DRAWING, drawingPage, MARKDOWN, SLIDE, testBinder, testBook, testPage } from "../lineup"
import { CORE_CATALOG } from "../support"

const book = testBook("b1", "ブック", [
  drawingPage("p1"),
  drawingPage("p3", { title: "ページ 3", paper: "@matomezu/base:a3", orientation: "portrait" }),
])

describe("並び", () => {
  const slides = testBinder("f1", "スライド", SLIDE, testPage(SLIDE, "s1"), testPage(SLIDE, "s2", { title: "2" }))
  const mixed = testBook("b2", "混ざる", [drawingPage("p1"), slides, testPage(MARKDOWN, "t1", { title: "文書" })])

  test("バインダの中のページも並びの順に読め、どのバインダに入っているかも引ける", () => {
    expect(pagesOf(mixed).map(p => p.id)).toEqual(["p1", "s1", "s2", "t1"])
    expect(findPage(mixed, "s2")).toMatchObject({ binder: { id: "f1" } })
    expect(findPage(mixed, "p1")).toMatchObject({ binder: NO_BINDER })
    expect(findPage(mixed, "nope")).toBe(NO_PAGE)
  })

  test("ブックの決まりを破るブックは、アクションの結果として断る（holds）", () => {
    const cases: [string, ReturnType<typeof testBook>, boolean][] = [
      ["守っている", mixed, true],
      ["ページの id が重なる", testBook("b", "b", [drawingPage("p1"), drawingPage("p1", { title: "2" })]), false],
      ["ページとバインダの id が重なる", testBook("b", "b", [drawingPage("f1"), slides]), false],
      ["まとまるタイプのページがバインダの外", testBook("b", "b", [testPage(SLIDE, "s1")]), false],
      [
        "まとまらないタイプのページがバインダの中",
        testBook("b", "b", [testBinder("f1", "f", SLIDE, drawingPage("p1") as never)]),
        false,
      ],
      ["バインダの入れるタイプがまとまらないタイプ", testBook("b", "b", [testBinder("f1", "f", DRAWING)]), false],
      ["同じブックかバインダで名前が重なる", testBook("b", "b", [drawingPage("p1"), drawingPage("p2")]), false],
      [
        "バインダの中で名前が重なる",
        testBook("b", "b", [testBinder("f1", "f", SLIDE, testPage(SLIDE, "s1"), testPage(SLIDE, "s2"))]),
        false,
      ],
      [
        "ブックとバインダで分かれていれば同じ名前でよい",
        testBook("b", "b", [drawingPage("p1"), testBinder("f1", "f", SLIDE, testPage(SLIDE, "s1"))]),
        true,
      ],
      [
        "バインダの中で紙が違う",
        testBook("b", "b", [
          testBinder(
            "f1",
            "f",
            SLIDE,
            testPage(SLIDE, "s1", { title: "1" }),
            testPage(SLIDE, "s2", { title: "2", paper: "@matomezu/base:a3" }),
          ),
        ]),
        false,
      ],
      [
        "バインダの中で向きが違う",
        testBook("b", "b", [
          testBinder(
            "f1",
            "f",
            SLIDE,
            testPage(SLIDE, "s1", { title: "1" }),
            testPage(SLIDE, "s2", { title: "2", orientation: "portrait" }),
          ),
        ]),
        false,
      ],
      [
        "バインダが違えば紙が違ってよい。バインダの外のページは、紙が違ってよい",
        testBook("b", "b", [
          drawingPage("p1", { title: "1" }),
          drawingPage("p2", { title: "2", paper: "@matomezu/base:a3" }),
          testBinder("f1", "f", SLIDE, testPage(SLIDE, "s1", { title: "1" })),
          testBinder("f2", "g", SLIDE, testPage(SLIDE, "s2", { title: "1", paper: "@matomezu/base:a3" })),
        ]),
        true,
      ],
    ]
    for (const [name, b, ok] of cases) expect([name, holds(CORE_CATALOG, b)]).toEqual([name, ok])
  })

  test("機能台帳に無いタイプのページか、そのタイプのバインダを持つブックは、ブックごと読めない（W027）", () => {
    const unknownPage = testBook("b", "b", [
      drawingPage("q1"),
      { ...drawingPage("q2", { title: "2" }), type: "@x/y:z" } as never,
    ])
    const unknownBinder = testBook("d", "d", [
      testBinder("f2", "f", "@x/y:z" as never, { ...drawingPage("q3"), type: "@x/y:z" } as never),
    ])
    const { books, warnings, partial } = checkBooks(CORE_CATALOG, [unknownPage, unknownBinder, mixed])
    expect(books.map(b => b.id)).toEqual(["b2"])
    expect(partial).toEqual([])
    expect(warnings.map(w => [w.code, w.params.book, w.params.pages, w.params.type])).toEqual([
      ["W027", "b", "1", "@x/y:z"],
      ["W027", "d", "1", "@x/y:z"],
    ])
  })

  test("機能台帳に無いタイプの空のバインダのあるブックは、読めない（開けば、タイプの無いバインダを開くことになる）", () => {
    const unknownBinder = testBook("c", "c", [testBinder("f1", "f", "@x/y:z" as never)])
    const { books, warnings } = checkBooks(CORE_CATALOG, [unknownBinder])
    expect(books).toEqual([])
    expect(warnings.map(w => w.params.book)).toEqual(["c"])
  })

  test("ページのタイプとバインダの入れるタイプは、変えた後も同じでなければならない", () => {
    expect(keepsPageTypes(mixed, moveEntry(mixed, "t1", 0))).toBe(true)
    const retyped = testBook("b2", "混ざる", [{ ...drawingPage("p1"), type: MARKDOWN } as never])
    expect(keepsPageTypes(mixed, retyped)).toBe(false)
    const refolded = testBook("b2", "混ざる", [{ ...slides, pageType: DRAWING }])
    expect(keepsPageTypes(mixed, refolded)).toBe(false)
  })
})

describe("紙の規定（図面はページごとに選べる）", () => {
  test("どのページでも、規定の紙を全部選べ、既定は A4 横", () => {
    expect(paperChoices(CORE_CATALOG, book, DRAWING)).toEqual({
      papers: PAPER_IDS,
      orientations: ["portrait", "landscape"],
    })
    expect(defaultPaper(CORE_CATALOG, testBook("b0", "空", []), DRAWING)).toEqual({
      paper: "@matomezu/base:a4",
      orientation: "landscape",
    })
  })

  test("そろえる相手のページがいなければ規定から選び、いれば最初のページの紙と向きだけ", () => {
    const rule = {
      allowed: ["@matomezu/base:a4", "@matomezu/base:a3"],
      default: "@matomezu/base:a4",
      orientation: "landscape" as const,
    }
    expect(choosablePapers(rule, [])).toEqual({
      papers: ["@matomezu/base:a4", "@matomezu/base:a3"],
      orientations: ["portrait", "landscape"],
    })
    expect(
      choosablePapers(rule, [drawingPage("p1", { title: "1", paper: "@matomezu/base:a3", orientation: "portrait" })]),
    ).toEqual({
      papers: ["@matomezu/base:a3"],
      orientations: ["portrait"],
    })
  })
})

test("ブックの形に無い項目があれば形に合わない。ページの形はページのタイプで決まる", () => {
  const ok = testBook("b1", "ブック")
  const page = drawingPage()
  const withPage = (p: object) => ({ ...ok, lineup: [p] })
  expect(CORE_CATALOG.bookSchema.safeParse(ok).success).toBe(true)
  expect(CORE_CATALOG.bookSchema.safeParse({ ...ok, extra: 1 }).success).toBe(false)
  expect(CORE_CATALOG.bookSchema.safeParse({ ...ok, lineup: [] }).success).toBe(true)
  expect(
    CORE_CATALOG.bookSchema.safeParse(withPage({ kind: "page", id: "p1", type: DRAWING, title: "ページ 1" })).success,
  ).toBe(false)
  // 表に無い紙の id も受け取る（描き方は resolvePaper）。向きは決まった値だけ
  expect(CORE_CATALOG.bookSchema.safeParse(withPage({ ...page, paper: "b5" })).success).toBe(true)
  expect(CORE_CATALOG.bookSchema.safeParse(withPage({ ...page, orientation: "up" })).success).toBe(false)
  // 題は 1 字以上、並びは必須
  expect(CORE_CATALOG.bookSchema.safeParse({ ...ok, title: "" }).success).toBe(false)
  expect(CORE_CATALOG.bookSchema.safeParse({ id: "b1", title: "ブック" }).success).toBe(false)
})

describe("ページの紙を描く大きさ", () => {
  test("表にある紙は、その大きさを向きに合わせて描く", () => {
    expect(resolvePaper(CORE_CATALOG, { paper: "@matomezu/base:a4", orientation: "landscape" })).toEqual({
      status: "known",
      size: { w: 1123, h: 794 },
    })
    expect(resolvePaper(CORE_CATALOG, { paper: "@matomezu/base:a4", orientation: "portrait" })).toEqual({
      status: "known",
      size: { w: 794, h: 1123 },
    })
  })

  test("表に無い紙は、表で一番大きい紙で描いて不明とする", () => {
    const unknown = { paper: "b5", orientation: "landscape" as const }
    expect(resolvePaper(CORE_CATALOG, unknown)).toEqual({ status: "unknown", size: { w: 1587, h: 1123 } })
  })

  test("表に紙が 1 つも無ければ、表に無い紙は描けず E131", () => {
    const empty = { ...CORE_CATALOG, papers: new Map(), parts: { ...CORE_CATALOG.parts, papers: [] } }
    expect(() => resolvePaper(empty, { paper: "b5", orientation: "landscape" })).toThrow("E131")
  })
})

test("withSettings は値を書き、RESET_SETTING の項目を消す。項目が 1 つも無くなれば settings のフィールドも消す", () => {
  const before: object = { id: "p", settings: { a: "x", b: 1, c: true } }
  expect(withSettings(before, { a: "y", b: RESET_SETTING })).toEqual({ id: "p", settings: { a: "y", c: true } })
  expect(withSettings<object>({ id: "p", settings: { a: "x" } }, { a: RESET_SETTING })).toEqual({ id: "p" })
})
