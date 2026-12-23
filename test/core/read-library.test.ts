// 置き場所から読んだままの行を、機能台帳で読んだ書庫（readLibrary）: ブックの中はブックの読み方のまま、ブックの外のページとバインダも表に残す
import { expect, test } from "bun:test"
import { checkBooks, checkOutsidePages, readLibrary } from "../../web/src/core/book-read"
import { HOME_ID } from "../../web/src/core/folders"
import { treeHolds } from "../../web/src/core/folders-tree"
import { rawBooksOf } from "../../web/src/core/folders-unreadable"
import type { AnyPage } from "../../web/src/core/schema/book"
import { warningText } from "../../web/src/core/warnings"
import { currentDrawingPage as drawingPage, SLIDE, testBinder, testBook, testPage } from "../lineup"
import { CORE_CATALOG, OFF_CATALOG, worldRows } from "../support"

const UNKNOWN = "@foo/stamps:board"
const stranger = (id: string, title = id, type = UNKNOWN) => ({ ...drawingPage(id), type, title }) as never as AnyPage
const connector = { id: "l", item: "@matomezu/line:connector-line", from: "a", to: "b", props: {} }
const read = (rows: { pages: unknown[]; folders: unknown[] }) => readLibrary(CORE_CATALOG, rows.pages, rows.folders)
const book = () => testBook("b1", "ブック", [drawingPage("p1")])

test("ブックの中は checkBooks と同じに読み、ブックの外のページは、読めるならタイプの形で読んだページのまま表に残す。木の決まりは守られる", () => {
  const rows = worldRows([book()], [drawingPage("x1", { title: "外" })])
  const done = read(rows)
  const checked = checkBooks(CORE_CATALOG, rawBooksOf(rows.pages, rows.folders))
  expect(done.books).toEqual(checked.books)
  expect(done.warnings).toEqual(checked.warnings)
  expect(done.partial).toEqual(checked.partial)
  expect(done.library.pages.x1).toEqual(drawingPage("x1", { title: "外" }))
  expect(Object.keys(done.library.pages).sort()).toEqual(["p1", "x1"])
  expect(treeHolds(done.library)).toBe(true)
})

test("ブックの外の読めないページ（タイプが機能台帳に無い・形に合わない・決まりを守らない）は表に入らない（木の決まりが破れて見える）", () => {
  const rows = worldRows(
    [],
    [
      stranger("x1"),
      stranger("x2"),
      stranger("x3", "x3", "@bar/other:t"),
      drawingPage("x4", { settings: { "@matomezu/tree:grow": "down" } } as never),
      drawingPage("x5", { title: "線", items: [connector] } as never),
    ],
  )
  const done = read(rows)
  expect(Object.keys(done.library.pages)).toEqual([])
  expect(treeHolds(done.library)).toBe(false)
})

test("機能台帳に無いアイテムを持つブックの外のページは読め、warning W007 はページごとに 1 つ（読めないページには出ない）", () => {
  const box = (id: string, item: string) => ({ id, item, x: 0, y: 0, props: {} })
  const outside = [
    drawingPage("x1", { title: "一", items: [box("a", "@foo/stamps:stamp")] } as never),
    drawingPage("x2", { title: "二", items: [box("b", "@foo/stamps:seal"), box("c", "@foo/stamps:mark")] } as never),
    { ...stranger("x3"), items: [box("d", "@foo/stamps:stamp")] } as never,
  ]
  const done = read(worldRows([], outside))
  expect(done.library.pages.x1?.kind).toBe("page")
  expect("x3" in done.library.pages).toBe(false)
  const warnings = checkOutsidePages(CORE_CATALOG, outside)
  expect(warnings.map(w => [w.code, w.plugin, w.params])).toEqual([
    ["W007", "@foo/stamps", { kind: "page", id: "x1", title: "一", missing: "@foo/stamps:stamp" }],
    ["W007", "@foo/stamps", { kind: "page", id: "x2", title: "二", missing: "@foo/stamps:seal, @foo/stamps:mark" }],
  ])
  expect(warnings.map(warningText)).toEqual([
    "W007 @foo/stamps: page x1 (一): it has @foo/stamps:stamp, not in the catalog (kept as they are)",
    "W007 @foo/stamps: page x2 (二): it has @foo/stamps:seal, @foo/stamps:mark, not in the catalog (kept as they are)",
  ])
})

test("無効のプラグインのアイテムは W007 にしない。外したプラグインの物と混ざれば、外した物だけを挙げ、その持ち主の warning にする", () => {
  const box = (id: string, item: string) => ({ id, item, x: 0, y: 0, props: {} })
  const outside = [
    drawingPage("y1", { title: "一", items: [box("a", "@ex/off:stamp")] } as never),
    drawingPage("y2", { title: "二", items: [box("b", "@ex/off:seal"), box("c", "@foo/stamps:mark")] } as never),
  ]
  expect(checkOutsidePages(OFF_CATALOG, outside).map(w => [w.code, w.plugin, w.params])).toEqual([
    ["W007", "@foo/stamps", { kind: "page", id: "y2", title: "二", missing: "@foo/stamps:mark" }],
  ])
})

test("ブックの外のバインダは、バインダの決まりを守れば中のページごと表に入る", () => {
  const binder = testBinder(
    "lb",
    "束",
    SLIDE,
    testPage(SLIDE, "y1", { title: "1" }),
    testPage(SLIDE, "y2", { title: "2" }),
  )
  const done = read(worldRows([], [binder]))
  expect(done.library.folders.lb).toEqual({
    folderRole: "binder",
    id: "lb",
    title: "束",
    pageType: SLIDE,
    lineup: [
      { kind: "page", id: "y1" },
      { kind: "page", id: "y2" },
    ],
    background: { kind: "page", id: "lb-bg" },
  })
  expect(done.library.pages.y2?.kind).toBe("page")
  expect(done.library.pages["lb-bg"]?.kind).toBe("page")
  expect(treeHolds(done.library)).toBe(true)
})

test("ブックの外のバインダが、中のページの行を欠く・紙と向きがそろわないなら、中のページごと表に入れず、木の決まりが破れて見える。中で名前が重なるだけなら読める", () => {
  const slide = (id: string, rest: object = {}) => testPage(SLIDE, id, { title: id, ...rest })
  const cases = [
    { name: "欠く", binder: testBinder("lb", "束", SLIDE, slide("y1"), slide("y2")), drop: "y2" },
    { name: "紙", binder: testBinder("lb", "束", SLIDE, slide("y1"), slide("y2", { orientation: "portrait" })) },
  ]
  for (const c of cases) {
    const rows = worldRows([], [c.binder, drawingPage("x1")])
    const pages = c.drop ? rows.pages.filter(p => (p as { id: string }).id !== c.drop) : rows.pages
    const done = readLibrary(CORE_CATALOG, pages, rows.folders)
    expect([c.name, "lb" in done.library.folders, "y1" in done.library.pages]).toEqual([c.name, false, false])
    expect([c.name, done.library.pages.x1?.kind]).toEqual([c.name, "page"])
    expect([c.name, treeHolds(done.library)]).toEqual([c.name, false])
  }
  const twins = worldRows([], [testBinder("lb", "束", SLIDE, slide("y1"), slide("y2", { title: "y1" }))])
  const read = readLibrary(CORE_CATALOG, twins.pages, twins.folders)
  expect(["lb" in read.library.folders, "y2" in read.library.pages]).toEqual([true, true])
})

test("書庫ホーム・フォルダの直下のまとまるタイプのページ（スライド）と、ブックの外の空のバインダは、表に入れず、木の決まりが破れて見える", () => {
  const cases = [
    { name: "スライド", entry: testPage(SLIDE, "y1", { title: "y1" }), id: "y1" },
    { name: "空のバインダ", entry: testBinder("lb", "束", SLIDE), id: "lb" },
  ]
  for (const c of cases) {
    const done = read(worldRows([], [c.entry, drawingPage("x1")]))
    const there = c.id in done.library.pages || c.id in done.library.folders
    expect([c.name, there, done.library.pages.x1?.kind]).toEqual([c.name, false, "page"])
    expect([c.name, treeHolds(done.library)]).toEqual([c.name, false])
  }
})

test("同じフォルダに直に入るブックの外のページは、名前が重なっても、紙が違っても、読めるまま表に残る（名前の重なりは、変えるアクションが断る）", () => {
  const rows = worldRows(
    [testBook("b1", "外", [drawingPage("p1")])],
    [drawingPage("x1", { title: "外" }), drawingPage("x2", { title: "外", orientation: "portrait" })],
  )
  const done = read(rows)
  expect([done.library.pages.x1?.kind, done.library.pages.x2?.kind]).toEqual(["page", "page"])
  expect(treeHolds(done.library)).toBe(true)
})

test("並びが表に無い行を指すと、その行は表に入らず、木の決まりが破れて見える。どのフォルダにも持たれていないページの行は、表に入れない", () => {
  const rows = worldRows([], [drawingPage("x1"), drawingPage("x2", { title: "2" })])
  const missing = read({ pages: rows.pages.filter(p => (p as { id: string }).id !== "x2"), folders: rows.folders })
  expect(Object.keys(missing.library.pages)).toEqual(["x1"])
  expect(treeHolds(missing.library)).toBe(false)
  const loose = read({ pages: [...rows.pages, drawingPage("z1")], folders: rows.folders })
  expect("z1" in loose.library.pages).toBe(false)
  expect(treeHolds(loose.library)).toBe(true)
})

test("読めないブックのページの行は、ブックの外のページにならず表に入らない（読めないブックを指す並びは、木の決まりを破って見える）", () => {
  // 同じブックの中のページを指す参照エントリは、並びの決まりを破る
  const broken = testBook("b2", "壊", [
    drawingPage("q1"),
    drawingPage("q2", { title: "二" }),
    { kind: "reference", id: "r1", of: { kind: "page", id: "q1" } } as never,
  ])
  const rows = worldRows([book(), broken], [drawingPage("x1")])
  const done = read(rows)
  expect(done.warnings.map(w => [w.code, w.params.book])).toEqual([["W006", "b2"]])
  expect(["q1", "q2"].some(id => id in done.library.pages)).toBe(false)
  expect(done.library.folders[HOME_ID]?.lineup.map(r => r.id)).toEqual(["b1", "b2", "x1"])
  expect(treeHolds(done.library)).toBe(false)
})

test("書庫ホームもフォルダも無ければ、読めるブックの表だけ", () => {
  const rows = worldRows([book()])
  const done = readLibrary(
    CORE_CATALOG,
    rows.pages,
    rows.folders.filter(f => (f as { id: string }).id !== HOME_ID),
  )
  expect(Object.keys(done.library.folders)).toEqual(["b1"])
})
