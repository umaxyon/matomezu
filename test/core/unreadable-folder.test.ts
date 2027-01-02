// 読めない物のフォルダ（core/library-settle.ts）: 読めない物は在った所から移り、読めるようになると在った所へ戻る。行の中身には手を付けない

import { describe, expect, test } from "bun:test"
import { checkBooks, readLibrary, unreadableUnitsOf } from "../../web/src/core/book-read"
import type { CoreCatalog } from "../../web/src/core/core-catalog"
import {
  BROKEN,
  backyardIdOf,
  FIRST,
  type Folders,
  HOME_ID,
  TRASH_ID,
  UNREADABLE_ID,
  type UnreadableFolder,
} from "../../web/src/core/folders"
import { foldersOver, rowsHoldTree, treeHolds } from "../../web/src/core/folders-tree"
import { outsideUnreadable, rawBooksOf } from "../../web/src/core/folders-unreadable"
import { purgedRows, type Settled, settleLibrary } from "../../web/src/core/library-settle"
import { WORKROOM } from "../../web/src/plugins/base/participant/workroom"
import { IMAGES } from "../../web/src/plugins/page-types/image/image"
import { currentDrawingPage as drawingPage, MARKDOWN, SLIDE, testBinder, testBook, testPage } from "../lineup"
import { CORE_CATALOG, NAMING, worldRows } from "../support"

const NOW = "2026-11-20T00:00:00.000Z"
const LATER = "2026-11-21T00:00:00.000Z"

// タイプ types を持たない機能台帳（そのタイプのプラグインを外した所）
function without(...types: string[]): CoreCatalog {
  const drop = <V>(m: ReadonlyMap<string, V>) => new Map([...m].filter(([id]) => !types.includes(id)))
  return { ...CORE_CATALOG, pageTypes: drop(CORE_CATALOG.pageTypes), pageSchemas: drop(CORE_CATALOG.pageSchemas) }
}
const NO_MARKDOWN = without(MARKDOWN)
const NO_SLIDE = without(SLIDE)

// タイプ type のまとまり方（grouping）を grouping に変えた機能台帳（そのタイプのプラグインを更新した所）
function regrouped(type: string, grouping: "none" | "binder"): CoreCatalog {
  const def = CORE_CATALOG.pageTypes.get(type)
  if (!def) throw new Error(type)
  return { ...CORE_CATALOG, pageTypes: new Map([...CORE_CATALOG.pageTypes, [type, { ...def, grouping }]]) }
}

const md = (id: string, title = id) => testPage(MARKDOWN, id, { title })
const slide = (id: string, title = id) => testPage(SLIDE, id, { title } as never)

interface Rows {
  pages: unknown[]
  folders: unknown[]
}

// 書く行の変わりを rows に当てた行（足した行は末尾に）
function applied(rows: Rows, done: Settled | typeof BROKEN): Rows {
  if (done === BROKEN) throw new Error("broken")
  const put = (list: unknown[], puts: Readonly<Record<string, unknown>>, gone: readonly string[]) => {
    const ids = new Set(Object.keys(puts))
    const kept = list.flatMap(r => {
      const id = (r as { id: string }).id
      if (gone.includes(id)) return []
      return [ids.has(id) ? puts[id] : r]
    })
    const have = new Set(kept.map(r => (r as { id: string }).id))
    return [...kept, ...Object.entries(puts).flatMap(([id, r]) => (have.has(id) ? [] : [r]))]
  }
  return {
    pages: put(rows.pages, done.writes.pages, done.writes.removedPages),
    folders: put(rows.folders, done.writes.folders, done.writes.removedFolders),
  }
}

// システムフォルダとバックヤードの定義を持たない機能台帳 catalog（移す・戻すだけを見る。足りない物を足すのは「書庫を整える」のテストで見る）
const bare = (catalog: CoreCatalog): CoreCatalog => ({ ...catalog, systemFolders: new Map(), backyards: new Map() })
const settle = (catalog: CoreCatalog, rows: Rows, now = NOW) =>
  settleLibrary(bare(catalog), rows.pages, rows.folders, { naming: NAMING, now, newId: () => "new" })
const settled = (catalog: CoreCatalog, rows: Rows, now = NOW) => applied(rows, settle(catalog, rows, now))
const unreadableOf = (rows: Rows): UnreadableFolder =>
  rows.folders.find(f => (f as { id: string }).id === UNREADABLE_ID) as UnreadableFolder
const folderOf = (rows: Rows, id: string) =>
  rows.folders.find(f => (f as { id: string }).id === id) as { lineup: { kind?: string; id: string }[] }
// 行の id ごとの中身（並べた順に依らずに比べる）
const byId = (rows: Rows) => ({
  pages: Object.fromEntries(rows.pages.map(r => [(r as { id: string }).id, r])),
  folders: Object.fromEntries(
    rows.folders.flatMap(r => {
      const f = r as { id: string; lineup: unknown[] }
      return f.id === UNREADABLE_ID && f.lineup.length === 0 ? [] : [[f.id, r]]
    }),
  ),
})

// ゴミ箱の行を足した行（ゴミ箱の並びは trashed の物）
function withTrash(rows: Rows, ...trashed: Rows["folders"]): Rows {
  return { ...rows, folders: [...rows.folders, { folderRole: "trash", id: TRASH_ID, lineup: trashed }] }
}

// 単位ごとの用意: 行と、欠けた機能台帳と、移る物の id と理由の番号
const CASES: { name: string; rows: () => Rows; less: CoreCatalog; moved: [string, string][] }[] = [
  {
    name: "ブックの中のページ",
    rows: () => worldRows([testBook("b1", "B", [drawingPage("p1"), md("m1"), drawingPage("p2", { title: "二" })])]),
    less: NO_MARKDOWN,
    moved: [["m1", "W027"]],
  },
  {
    name: "バインダの中のページ（タイプの在るバインダは残る）",
    rows: () =>
      worldRows([
        testBook("b1", "B", [drawingPage("p1"), testBinder("f1", "束", SLIDE, slide("s1", "一"), slide("s2", "二"))]),
      ]),
    less: without(SLIDE),
    moved: [["f1", "W027"]],
  },
  {
    name: "ブックの並びに直に在るページのタイプが、まとまるタイプになった（ブックは残る）",
    rows: () => worldRows([testBook("b1", "B", [drawingPage("p1"), md("m1"), drawingPage("p2", { title: "二" })])]),
    less: regrouped(MARKDOWN, "binder"),
    moved: [["m1", "W029"]],
  },
  {
    name: "バインダの入れるタイプが、まとまるタイプでなくなった（ブックは残る）",
    rows: () =>
      worldRows([
        testBook("b1", "B", [drawingPage("p1"), testBinder("f1", "束", SLIDE, slide("s1", "一"), slide("s2", "二"))]),
      ]),
    less: regrouped(SLIDE, "none"),
    moved: [["f1", "W029"]],
  },
  {
    name: "ブックの外のページ",
    rows: () => worldRows([], [drawingPage("x1", { title: "外" }), md("x2", "外 2")]),
    less: NO_MARKDOWN,
    moved: [["x2", "W027"]],
  },
  {
    name: "ブックの外のバインダ",
    rows: () => worldRows([], [testBinder("f1", "外の束", SLIDE, slide("s1"))]),
    less: NO_SLIDE,
    moved: [["f1", "W027"]],
  },
  {
    name: "タイプの無い空のバインダ（ブックは残る）",
    rows: () => worldRows([testBook("b1", "B", [drawingPage("p1"), testBinder("f1", "空", SLIDE)])]),
    less: NO_SLIDE,
    moved: [["f1", "W027"]],
  },
  {
    name: "ロックしたページ",
    rows: () => worldRows([testBook("b1", "B", [drawingPage("p1"), { ...md("m1"), locked: true } as never])]),
    less: NO_MARKDOWN,
    moved: [["m1", "W027"]],
  },
  {
    name: "ゴミ箱の中のブック",
    rows: () => {
      const base = worldRows([testBook("b1", "B"), testBook("b2", "捨てた", [md("m1")])])
      const home = folderOf(base, HOME_ID)
      return withTrash(
        { ...base, folders: base.folders.map(f => (f === home ? { ...home, lineup: [home.lineup[0]] } : f)) },
        { kind: "book", id: "b2", trashed: NOW, from: [HOME_ID] },
      )
    },
    less: NO_MARKDOWN,
    moved: [["m1", "W027"]],
  },
]

// 移したあとの書庫は、その機能台帳で読めない物を持たず、読めない物のフォルダの外の行を全部、表に読む
function readsWhole(catalog: CoreCatalog, moved: Rows) {
  const read = readLibrary(catalog, moved.pages, moved.folders)
  expect(read.warnings.map(w => w.code)).toEqual([])
  const outside = outsideUnreadable(moved.pages, moved.folders)
  const ids = (rows: readonly unknown[]) => rows.map(r => (r as { id: string }).id).sort()
  expect(Object.keys(read.library.pages).sort()).toEqual(ids(outside.pageRows))
  expect(Object.keys(read.library.folders).sort()).toEqual(ids(outside.folderRows))
  // 移したあとは、表で見る木の決まりと、行で見る木の決まりが同じく守られる（書庫が対象のアクションは断られない）
  expect(treeHolds(read.library)).toBe(true)
  expect(rowsHoldTree(moved.folders, ids(moved.pages))).toBe(true)
}

// 行 rows のフォルダ id の行を f で替えた行
const withFolder = (rows: Rows, id: string, f: (row: Record<string, unknown>) => object): Rows => ({
  ...rows,
  folders: rows.folders.map(r => ((r as { id: string }).id === id ? f(r as Record<string, unknown>) : r)),
})
const connector = { id: "l", item: "@matomezu/line:connector-line", from: "a", to: "b", props: {} }

// 機能台帳がそろっていても読めない物の用意: 行と、移る物の id と理由の番号（直らない間は戻らない）
const STAYS: { name: string; rows: () => Rows; moved: [string, string][] }[] = [
  {
    name: "タイプの形に合わないページ",
    rows: () =>
      worldRows([
        testBook("b1", "B", [drawingPage("p1"), { ...drawingPage("p2", { title: "二" }), items: "x" } as never]),
      ]),
    moved: [["p2", "W028"]],
  },
  {
    name: "タイプの決まりを守らないページ（線の端が無い）",
    rows: () =>
      worldRows([
        testBook("b1", "B", [drawingPage("p1"), drawingPage("p2", { title: "二", items: [connector] } as never)]),
      ]),
    moved: [["p2", "W029"]],
  },
  {
    name: "形に合わないバインダ",
    rows: () =>
      withFolder(
        worldRows([testBook("b1", "B", [drawingPage("p1"), testBinder("f1", "束", SLIDE, slide("s1"))])]),
        "f1",
        r => ({
          ...r,
          pageType: 5,
        }),
      ),
    moved: [["f1", "W028"]],
  },
  {
    name: "紙と向きのそろわないバインダ（ブックの外）",
    rows: () =>
      worldRows(
        [],
        [testBinder("f1", "束", SLIDE, slide("s1", "一"), { ...slide("s2", "二"), orientation: "portrait" } as never)],
      ),
    moved: [["f1", "W029"]],
  },
  {
    name: "紙と向きのそろわないバインダ（ブックの中。ブックは残る）",
    rows: () =>
      worldRows([
        testBook("b1", "B", [
          drawingPage("p1"),
          testBinder("f1", "束", SLIDE, slide("s1", "一"), { ...slide("s2", "二"), orientation: "portrait" } as never),
        ]),
      ]),
    moved: [["f1", "W029"]],
  },
  {
    name: "書庫ホームの直下のスライド",
    rows: () => worldRows([], [drawingPage("x1"), slide("s1")]),
    moved: [["s1", "W029"]],
  },
  {
    name: "ゴミ箱の直下のスライド",
    rows: () => {
      const base = worldRows([], [drawingPage("x1")])
      return withTrash(
        { ...base, pages: [...base.pages, slide("s1")] },
        { kind: "page", id: "s1", trashed: NOW, from: [HOME_ID] },
      )
    },
    moved: [["s1", "W029"]],
  },
  {
    name: "空のバインダ（ブックの外）",
    rows: () => worldRows([], [testBinder("f1", "束", SLIDE)]),
    moved: [["f1", "W029"]],
  },
  {
    name: "中のページが 1 枚も読めないバインダ（ブックの外。バインダごと）",
    rows: () => worldRows([], [testBinder("f1", "束", SLIDE, { ...slide("s1"), items: "x" } as never)]),
    moved: [["f1", "W028"]],
  },
  {
    name: "読めないページを持ち、ブック自体も形に合わないブック（ブックごと）",
    rows: () =>
      withFolder(
        worldRows([
          testBook("b1", "B", [drawingPage("p1"), { ...drawingPage("p2", { title: "二" }), items: "x" } as never]),
        ]),
        "b1",
        r => ({ ...r, title: 5 }),
      ),
    moved: [["b1", "W005"]],
  },
]

// 読めるかの判定が 1 つである事: 確かめる関数 checkBooks（画面と同じ読み方）がブックに出す訳の番号は、移す側 unreadableUnitsOf が、
// そのブックごとか、その中から移す最初の物の番号と同じ（移す物の無いブックには、どちらも出さない）。ブックの外では、移す側が数える物と、
// readLibrary が表に入れない物が同じ（書庫ホーム・ゴミ箱・フォルダが直に持つページかバインダの単位で比べる。バインダの中のページは、そのバインダ）
function agrees(catalog: CoreCatalog, rows: Rows) {
  const folders = Object.fromEntries(rows.folders.map(f => [(f as { id: string }).id, f])) as Folders
  const bookOf = (id: string): string | undefined =>
    folders[id]?.folderRole === "book" ? id : foldersOver(folders, id).find(f => f.folderRole === "book")?.id
  // ブックの外の id が、書庫ホーム・ゴミ箱・フォルダが直に持つどの物に入るか（バインダの中のページは、そのバインダ。どこにも入っていなければ undefined）
  const topOf = (id: string): string | undefined => {
    const holder = foldersOver(folders, id)[0]
    if (!holder) return undefined
    return holder.folderRole === "binder" ? holder.id : id
  }
  const fromUnits = new Map<string, string>()
  const outside = new Set<string>()
  for (const u of unreadableUnitsOf(catalog, rows.pages, rows.folders)) {
    const book = bookOf(u.element.id)
    if (book === undefined) outside.add(topOf(u.element.id) ?? u.element.id)
    else if (!fromUnits.has(book)) fromUnits.set(book, u.code)
  }
  const fromCheck = new Map<string, string>(
    checkBooks(catalog, rawBooksOf(rows.pages, rows.folders)).warnings.map(w => [w.params.book ?? "", w.code]),
  )
  expect(fromCheck).toEqual(fromUnits)
  const read = readLibrary(catalog, rows.pages, rows.folders)
  const left = new Set<string>()
  for (const row of [...rows.pages, ...rows.folders]) {
    const id = (row as { id: string }).id
    if (Object.hasOwn(read.library.pages, id) || Object.hasOwn(read.library.folders, id)) continue
    if (bookOf(id) !== undefined) continue
    const top = topOf(id)
    if (top !== undefined) left.add(top)
  }
  expect(left).toEqual(outside)
}

describe("確かめる関数と移す側は、ブックに同じ訳の番号を出す", () => {
  for (const c of CASES) test(c.name, () => agrees(c.less, c.rows()))
  for (const c of STAYS) test(c.name, () => agrees(CORE_CATALOG, c.rows()))
})

describe("機能台帳がそろっていても読めない物は移り、移したあとの書庫は読めない物のフォルダの外の行を全部読む。もう 1 回行っても変わらない", () => {
  for (const c of STAYS)
    test(c.name, () => {
      const moved = settled(CORE_CATALOG, c.rows())
      expect(unreadableOf(moved).lineup.map(r => [r.entry.id, r.code])).toEqual(c.moved)
      readsWhole(CORE_CATALOG, moved)
      const again = settle(CORE_CATALOG, moved, LATER) as Settled
      expect(again.writes).toEqual({ pages: {}, folders: {}, removedPages: [], removedFolders: [] })
    })
})

describe("単位ごとに、欠けた機能台帳で移り、もう 1 回行っても変わらず、元の機能台帳で戻すと行が全部元どおり", () => {
  for (const c of CASES)
    test(c.name, () => {
      const rows = c.rows()
      const moved = settled(c.less, rows)
      expect(unreadableOf(moved).lineup.map(r => [r.entry.id, r.code])).toEqual(c.moved)
      expect(
        rowsHoldTree(
          moved.folders,
          moved.pages.map(p => (p as { id: string }).id),
        ),
      ).toBe(true)
      readsWhole(c.less, moved)
      const again = settle(c.less, moved, LATER) as Settled
      expect(again.writes).toEqual({ pages: {}, folders: {}, removedPages: [], removedFolders: [] })
      const back = settled(CORE_CATALOG, moved, LATER)
      // 元の行は、元の機能台帳で整えた物と比べる（バインダ背景を持つタイプのバインダには、整えるときにバインダ背景のページが足される）
      expect(byId(back)).toEqual(byId(settled(CORE_CATALOG, rows, LATER)))
      expect(unreadableOf(back).lineup).toEqual([])
    })
})

test("ブックの形に合わないブック（W005）はブックごと移り、中の読めないページは別に数えない。機能台帳が戻っても、形に合わない間は戻らない", () => {
  const plain = worldRows([testBook("b1", "B", [md("m1"), drawingPage("p1")])])
  const rows = {
    ...plain,
    folders: plain.folders.map(f => ((f as { id: string }).id === "b1" ? { ...(f as object), locked: "yes" } : f)),
  }
  const moved = settled(NO_MARKDOWN, rows)
  expect(unreadableOf(moved).lineup.map(r => [r.entry.id, r.code])).toEqual([["b1", "W005"]])
  expect(folderOf(moved, "b1").lineup.map(r => r.id)).toEqual(["m1", "p1"])
  expect((settle(CORE_CATALOG, moved, LATER) as Settled).writes.folders).toEqual({})
})

test("移した物は、在った所の並びのエントリ・在ったフォルダから上への列・直前の物・理由・無いタイプ・移した時刻を持ち、行の中身は変わらない", () => {
  const rows = worldRows([testBook("b1", "B", [md("m0"), drawingPage("p1"), md("m1")])])
  const done = settle(NO_MARKDOWN, rows) as Settled
  expect(Object.keys(done.writes.pages)).toEqual([])
  const moved = applied(rows, done)
  expect(unreadableOf(moved).lineup).toEqual([
    {
      entry: { kind: "page", id: "m0" },
      from: ["b1", HOME_ID],
      after: FIRST,
      code: "W027",
      type: MARKDOWN,
      moved: NOW,
    },
    { entry: { kind: "page", id: "m1" }, from: ["b1", HOME_ID], after: "p1", code: "W027", type: MARKDOWN, moved: NOW },
  ])
  expect(folderOf(moved, "b1").lineup).toEqual([{ kind: "page", id: "p1" }])
})

test("並んでいた物がまとめて移っても、戻すと元の並びに戻る（直前の物が読めない物のフォルダの中なら、その直前をたどる）", () => {
  const rows = worldRows([
    testBook("b1", "B", [drawingPage("p1"), md("m1"), md("m2"), drawingPage("p2", { title: "二" })]),
  ])
  const moved = settled(NO_MARKDOWN, rows)
  // m1 が戻らないまま m2 だけが戻る所: m1 を読めない形にしておく
  const unreadable = unreadableOf(moved)
  const broken = {
    ...moved,
    pages: moved.pages.map(p => ((p as { id: string }).id === "m1" ? { ...(p as object), type: "@foo/x:y" } : p)),
  }
  const back = settled(CORE_CATALOG, broken, LATER)
  expect(folderOf(back, "b1").lineup.map(r => r.id)).toEqual(["p1", "m2", "p2"])
  expect(unreadableOf(back).lineup.map(r => r.entry.id)).toEqual(["m1"])
  expect(unreadable.lineup.length).toBe(2)
})

test("入れ物が先に戻り、中の物は次の回で戻る（ブックとその中のページが別々に移った所）", () => {
  // 先に m1 だけが移り、あとでブックが形に合わなくなって移る
  const rows = worldRows([testBook("b1", "B", [drawingPage("p1"), md("m1")])])
  const first = settled(NO_MARKDOWN, rows)
  const bad = {
    ...first,
    folders: first.folders.map(f => ((f as { id: string }).id === "b1" ? { ...(f as object), title: 5 } : f)),
  }
  const both = settled(NO_MARKDOWN, bad, LATER)
  expect(unreadableOf(both).lineup.map(r => [r.entry.id, r.code])).toEqual([
    ["m1", "W027"],
    ["b1", "W005"],
  ])
  const fixed = {
    ...both,
    folders: both.folders.map(f => ((f as { id: string }).id === "b1" ? { ...(f as object), title: "B" } : f)),
  }
  const back = settled(CORE_CATALOG, fixed, LATER)
  expect(byId(back)).toEqual(byId(rows))
})

test("在ったフォルダが無ければ、その上のまだ在るフォルダへ、それも無ければ書庫ホームへ戻る。名前が重なれば、並びの後の物に番号を付ける（ロック中でも）", () => {
  const rows = worldRows([], [md("x1", "メモ")])
  const moved = settled(NO_MARKDOWN, rows)
  // 移っている間に、同じ名前のロックしたページが書庫ホームに増えた
  const crowded = {
    pages: [...moved.pages, { ...drawingPage("x2", { title: "メモ" }), locked: true }],
    folders: moved.folders.map(f =>
      (f as { id: string }).id === HOME_ID
        ? { ...(f as object), lineup: [...(f as { lineup: object[] }).lineup, { kind: "page", id: "x2" }] }
        : f,
    ),
  }
  // 戻った x1 は元の並びの先頭（x2 より前）なので名前を残し、後の x2 に番号が付く
  expect((settle(CORE_CATALOG, crowded, LATER) as Settled).numbered).toEqual([
    { kind: "page", id: "x2", title: "メモ 2" },
  ])
  const back = settled(CORE_CATALOG, crowded, LATER)
  expect(folderOf(back, HOME_ID).lineup.map(r => r.id)).toEqual(["x1", "x2"])
  expect(back.pages.find(p => (p as { id: string }).id === "x1")).toEqual(md("x1", "メモ"))
  expect(back.pages.find(p => (p as { id: string }).id === "x2")).toEqual({
    ...drawingPage("x2", { title: "メモ 2" }),
    locked: true,
  })
})

test("在ったフォルダが無くなっていれば、その上のまだ在るフォルダの末尾へ戻る", () => {
  const rows = worldRows([], [md("x1", "メモ")])
  const home = folderOf(rows, HOME_ID)
  const inFolder: Rows = {
    pages: rows.pages,
    folders: [
      ...rows.folders.map(f => (f === home ? { ...home, lineup: [{ kind: "folder", id: "d1" }] } : f)),
      { folderRole: "folder", id: "d1", title: "外側", lineup: [{ kind: "folder", id: "d2" }] },
      { folderRole: "folder", id: "d2", title: "奥", lineup: [{ kind: "page", id: "x1" }] },
    ],
  }
  const moved = settled(NO_MARKDOWN, inFolder)
  expect(unreadableOf(moved).lineup[0]?.from).toEqual(["d2", "d1", HOME_ID])
  const gone: Rows = {
    pages: moved.pages,
    folders: moved.folders.flatMap(f => {
      const id = (f as { id: string }).id
      if (id === "d2") return []
      return [id === "d1" ? { ...(f as object), lineup: [] } : f]
    }),
  }
  const back = settled(CORE_CATALOG, gone, LATER)
  expect(folderOf(back, "d1").lineup).toEqual([{ kind: "page", id: "x1" }])
})

test("ゴミ箱に居た物は、ゴミ箱に居た事（入れた時刻と元の列）を覚えて移り、ゴミ箱へ元どおりに戻る", () => {
  const base = worldRows([testBook("b1", "B", [drawingPage()])], [md("x1")])
  const home = folderOf(base, HOME_ID)
  const rows = withTrash(
    { ...base, folders: base.folders.map(f => (f === home ? { ...home, lineup: [home.lineup[0]] } : f)) },
    { kind: "page", id: "x1", trashed: NOW, from: ["gone", HOME_ID] },
  )
  const moved = settled(NO_MARKDOWN, rows)
  expect(unreadableOf(moved).lineup[0]?.entry).toEqual({
    kind: "page",
    id: "x1",
    trashed: NOW,
    from: ["gone", HOME_ID],
  })
  expect(unreadableOf(moved).lineup[0]?.from).toEqual([TRASH_ID])
  expect(byId(settled(CORE_CATALOG, moved, LATER))).toEqual(byId(rows))
})

test("先のブックと id が重なるブック（W006）は、ブックごと移り、相手のブックが在る間は戻らない（書庫ホームへも）。完全に消しても、ほかのブックと分け合うページの行は消さない", () => {
  const shared = drawingPage("p1")
  const rows = worldRows([
    testBook("b1", "B", [shared]),
    testBook("b2", "C", [shared, drawingPage("p2", { title: "二" })]),
  ])
  const moved = settled(CORE_CATALOG, rows)
  expect(unreadableOf(moved).lineup.map(r => [r.entry.id, r.code])).toEqual([["b2", "W006"]])
  readsWhole(CORE_CATALOG, moved)
  const again = settle(CORE_CATALOG, moved, LATER) as Settled
  expect(again.returned).toEqual([])
  expect(again.writes).toEqual({ pages: {}, folders: {}, removedPages: [], removedFolders: [] })
  const purge = purgedRows(moved.pages, moved.folders, "b2")
  expect(purge?.removedFolders).toEqual(["b2"])
  expect(purge?.removedPages).toEqual(["p2"])
  expect(purgedRows(moved.pages, moved.folders, "b1")).toBeUndefined()
  const gone = applied(moved, {
    writes: purge!,
    moved: [],
    returned: [],
    purged: [],
    added: [],
    numbered: [],
    migrated: [],
  })
  expect(
    rowsHoldTree(
      gone.folders,
      gone.pages.map(p => (p as { id: string }).id),
    ),
  ).toBe(true)
})

test("移したあとの行を id の順に並べて画面と同じ読み方（rawBooksOf と checkBooks）で読んでも、読めない物のフォルダに移したブックは読めず、書庫に残ったブックが読める", () => {
  const shared = drawingPage("p1")
  const rows = worldRows([testBook("z1", "B", [shared]), testBook("a1", "C", [shared])])
  const moved = settled(CORE_CATALOG, rows)
  expect(unreadableOf(moved).lineup.map(r => [r.entry.id, r.code])).toEqual([["a1", "W006"]])
  const idOf = (r: unknown) => (r as { id: string }).id
  const sorted = [...moved.folders].sort((a, b) => idOf(a).localeCompare(idOf(b)))
  const read = checkBooks(CORE_CATALOG, rawBooksOf(moved.pages, sorted))
  expect(read.books.map(b => b.id)).toEqual(["z1"])
  expect(read.warnings).toEqual([])
})

test("木の決まりを破る物（行の無いページを持つブック・2 度持たれたページ）と、どこにも持たれていない行は移さない", () => {
  const rows = worldRows([testBook("b1", "B", [drawingPage("p1"), md("m1")])], [md("x1")])
  const home = folderOf(rows, HOME_ID)
  const broken: Rows = {
    pages: [...rows.pages.filter(p => (p as { id: string }).id !== "p1"), md("orphan")],
    folders: rows.folders.map(f =>
      f === home ? { ...home, lineup: [...home.lineup, { kind: "page", id: "x1" }] } : f,
    ),
  }
  expect(unreadableUnitsOf(NO_MARKDOWN, broken.pages, broken.folders)).toEqual([])
  // 行の無いページを持つブックは、読めないページ（W027）でなく、ブックの形に合わない（W005）として読む
  const read = checkBooks(CORE_CATALOG, rawBooksOf(broken.pages, broken.folders))
  expect(read.warnings.map(w => [w.code, w.params.book])).toEqual([["W005", "b1"]])
})

test("読めない物のフォルダの行が形に合わなければ、何も書かない", () => {
  const rows = worldRows([testBook("b1", "B", [md("m1")])])
  const bad = { ...rows, folders: [...rows.folders, { folderRole: "unreadable", id: UNREADABLE_ID, lineup: [1] }] }
  expect(settle(NO_MARKDOWN, bad)).toBe(BROKEN)
})

test("読める物だけなら、何も書かない", () => {
  const rows = worldRows([testBook("b1", "B", [drawingPage("p1"), md("m1")])], [drawingPage("x1", { title: "外" })])
  expect((settle(CORE_CATALOG, rows) as Settled).writes).toEqual({
    pages: {},
    folders: {},
    removedPages: [],
    removedFolders: [],
  })
})

test("書庫から外した物と、読めない物のフォルダの直下の物は同じ走りで決まる: 形に合う要素はその並びの要素と行を、形に合わない要素も BROKEN として挙げる", () => {
  const moved = settled(NO_MARKDOWN, worldRows([testBook("b1", "B", [md("m1"), drawingPage("p1")])], [md("x1", "外")]))
  const folder = (moved.folders as { id: string; lineup?: unknown[] }[]).find(f => f.id === UNREADABLE_ID)
  // 形に合わない要素のブック b1（書庫ホームからは外す）と、書庫ホームも持つ外のページ x2（書庫に残るので挙げない）
  const loose = {
    pages: [...moved.pages, md("x2")],
    folders: moved.folders.map(f => {
      const row = f as { id: string; lineup?: unknown[] }
      if (f === folder)
        return {
          ...folder,
          lineup: [
            ...(folder?.lineup ?? []),
            { entry: { kind: "book", id: "b1" } },
            { entry: { kind: "page", id: "x2" } },
          ],
        }
      if (row.id === HOME_ID)
        return {
          ...row,
          lineup: [...(row.lineup ?? []).filter(e => (e as { id: string }).id !== "b1"), { kind: "page", id: "x2" }],
        }
      return f
    }),
  }
  const out = outsideUnreadable(loose.pages, loose.folders)
  expect(out.unreadable.map(u => [u.id, u.ref === BROKEN ? BROKEN : u.ref.code])).toEqual([
    ["x1", "W027"],
    ["m1", "W027"],
    ["b1", BROKEN],
  ])
  expect(out.unreadable.map(u => (u.row as { title?: string } | undefined)?.title)).toEqual(["外", "m1", "B"])
  const kept = new Set([...out.pageRows, ...out.folderRows].map(r => (r as { id: string }).id))
  for (const u of out.unreadable) expect(kept.has(u.id)).toBe(false)
  expect(kept.has("x2")).toBe(true)
  expect(outsideUnreadable(loose.pages, loose.folders)).toBe(out)
})

describe("バックヤードに在った物", () => {
  const TICKETS = "@matomezu/base:worker-books"
  const YARD = backyardIdOf(TICKETS)
  const key = { subject: "s", id: "k1" }
  // b5 はバックヤードから読めない物のフォルダへ移っていた（今は読める）。yard はバックヤードの今の並び
  const rowsWith = (yard: object[]): Rows => {
    const rows = worldRows([testBook("b5", "B5", [drawingPage("p5")]), testBook("b6", "B6", [drawingPage("p6")])])
    return {
      pages: rows.pages,
      folders: [
        ...rows.folders.map(f => ((f as { id: string }).id === HOME_ID ? { ...(f as object), lineup: [] } : f)),
        { folderRole: "backyard", id: YARD, backyard: TICKETS, lineup: yard },
        {
          folderRole: "unreadable",
          id: UNREADABLE_ID,
          lineup: [
            { entry: { kind: "book", id: "b5", workKey: key }, from: [YARD], after: FIRST, code: "W005", moved: NOW },
          ],
        },
      ],
    }
  }

  test("読めるようになると、workKey を持ったまま在ったバックヤードへ戻る", () => {
    const rows = rowsWith([{ kind: "book", id: "b6", workKey: { subject: "s", id: "k2" } }])
    const done = settle(CORE_CATALOG, rows) as Settled
    expect([done.returned, done.purged]).toEqual([["b5"], []])
    expect(folderOf(applied(rows, done), YARD).lineup as unknown).toEqual([
      { kind: "book", id: "b5", workKey: key },
      { kind: "book", id: "b6", workKey: { subject: "s", id: "k2" } },
    ])
  })

  test("戻す先のバックヤードに同じ workKey の物がもう在れば、戻さずに中の物ごと完全に消す", () => {
    const rows = rowsWith([{ kind: "book", id: "b6", workKey: key }])
    const done = settle(CORE_CATALOG, rows) as Settled
    expect([done.returned, done.purged]).toEqual([[], ["b5"]])
    expect([done.writes.removedFolders, done.writes.removedPages]).toEqual([["b5"], ["p5"]])
    const after = applied(rows, done)
    expect(unreadableOf(after).lineup).toEqual([])
    expect(folderOf(after, YARD).lineup.map(r => r.id)).toEqual(["b6"])
  })
})

describe("バックヤードに在った物の持ち主", () => {
  const TICKETS = "@matomezu/base:worker-books"
  const YARD = backyardIdOf(TICKETS)
  const rows = (subject: string): Rows => {
    const r = worldRows([testBook("b5", "B5", [drawingPage("p5")])])
    return {
      pages: r.pages,
      folders: [
        ...r.folders.map(f => ((f as { id: string }).id === HOME_ID ? { ...(f as object), lineup: [] } : f)),
        { folderRole: "backyard", id: YARD, backyard: TICKETS, lineup: [] },
        {
          folderRole: "unreadable",
          id: UNREADABLE_ID,
          lineup: [
            {
              entry: { kind: "book", id: "b5", workKey: { subject, id: "r1" } },
              from: [YARD],
              after: FIRST,
              code: "W005",
              moved: NOW,
            },
          ],
        },
      ],
    }
  }
  const with_ = (x: Rows, has: boolean | undefined) =>
    settleLibrary(bare(CORE_CATALOG), x.pages, x.folders, {
      naming: NAMING,
      now: NOW,
      newId: () => "new",
      hasRecord: () => has,
    }) as Settled

  test("workKey が指すレコードがもう無ければ、戻さずに中の物ごと完全に消す", () => {
    const done = with_(rows(WORKROOM.id), false)
    expect([done.returned, done.purged]).toEqual([[], ["b5"]])
    expect([done.writes.removedFolders, done.writes.removedPages]).toEqual([["b5"], ["p5"]])
  })

  test("レコードが在るか、在るか分からないか、種類が機能台帳に無ければ戻す", () => {
    expect(with_(rows(WORKROOM.id), true).returned).toEqual(["b5"])
    expect(with_(rows(WORKROOM.id), undefined).returned).toEqual(["b5"])
    expect(with_(rows("@ex/none:none"), false).returned).toEqual(["b5"])
  })
})

describe("書庫を整える: 足りないシステムフォルダを足し、名前の重なりに番号を付ける", () => {
  const DOCUMENTS = "@matomezu/base:documents"
  const WORKROOMS = "@matomezu/base:workrooms"
  const SCRAP_TRAY = "@matomezu/base:scrap-tray"
  // 足すシステムフォルダの行の id は、印の順に docs・examples・scraps・rooms・datasets・favorites・images・manuals・info
  const full = (rows: Rows, now = NOW) => {
    const ids = ["docs", "examples", "scraps", "rooms", "datasets", "favorites", "images", "manuals", "info"]
    return settleLibrary(CORE_CATALOG, rows.pages, rows.folders, {
      naming: NAMING,
      now,
      newId: () => ids.shift() ?? "more",
    })
  }
  const withHome = (rows: Rows, ...extra: { id: string; title: string }[]): Rows => ({
    pages: rows.pages,
    folders: [
      ...rows.folders.map(f =>
        (f as { id: string }).id === HOME_ID
          ? {
              ...(f as object),
              lineup: [...(f as { lineup: object[] }).lineup, ...extra.map(e => ({ kind: "folder", id: e.id }))],
            }
          : f,
      ),
      ...extra.map(e => ({ folderRole: "folder", id: e.id, title: e.title, lineup: [] })),
    ],
  })

  test("足りないシステムフォルダを書庫ホームの先頭に足し、名前の当たる物に番号を付ける。2 回目は何も書かない", () => {
    const rows = withHome(worldRows([testBook("b1", "B", [drawingPage("p1")])]), { id: "u", title: "Documents" })
    const done = full(rows) as Settled
    expect(done.added).toEqual([
      { id: "docs", systemFolder: DOCUMENTS },
      { id: "examples", systemFolder: "@matomezu/base:examples" },
      { id: "scraps", systemFolder: SCRAP_TRAY },
      { id: "rooms", systemFolder: WORKROOMS },
      { id: "datasets", systemFolder: "@matomezu/data:datasets" },
      { id: "favorites", systemFolder: "@matomezu/favorites:favorites" },
      { id: "images", systemFolder: IMAGES.id },
      { id: "manuals", systemFolder: "@matomezu/manual:manuals" },
      { id: "info", systemFolder: "@matomezu/taskboard:project-info" },
    ])
    expect(done.numbered).toEqual([{ kind: "folder", id: "u", title: "Documents 2" }])
    const after = applied(rows, done)
    expect(folderOf(after, HOME_ID).lineup.map(r => r.id)).toEqual([
      "rooms",
      "info",
      "favorites",
      "docs",
      "images",
      "datasets",
      "scraps",
      "manuals",
      "examples",
      "b1",
      "u",
    ])
    expect(folderOf(after, "docs") as unknown).toEqual({
      folderRole: "folder",
      id: "docs",
      systemFolder: DOCUMENTS,
      lineup: [],
    })
    const again = full(after, LATER) as Settled
    expect([again.added, again.numbered, again.writes]).toEqual([
      [],
      [],
      { pages: {}, folders: {}, removedPages: [], removedFolders: [] },
    ])
  })

  test("印の順に並んでいた書庫のシステムフォルダを、決めた順に並べ直す。中身とほかのエントリは変えず、2 回目は何も書かない", () => {
    const rows = withHome(worldRows([testBook("b1", "B", [drawingPage("p1")])]), { id: "u", title: "U" })
    const settled = applied(rows, full(rows))
    const home = folderOf(settled, HOME_ID)
    const byMark = ["docs", "examples", "scraps", "rooms", "datasets", "favorites", "images", "manuals", "info"]
    const lineup = [
      ...byMark.map(id => ({ kind: "folder", id })),
      ...home.lineup.slice(byMark.length).filter(r => r.id !== "u"),
    ]
    const old: Rows = {
      pages: settled.pages,
      folders: settled.folders.map(f => {
        const { id } = f as { id: string }
        if (id === HOME_ID) return { ...home, lineup }
        return id === "docs" ? { ...(f as object), lineup: [{ kind: "folder", id: "u" }] } : f
      }),
    }
    const done = full(old, LATER) as Settled
    expect([done.added, Object.keys(done.writes.folders), done.writes.pages]).toEqual([[], [HOME_ID], {}])
    const after = applied(old, done)
    expect(folderOf(after, HOME_ID).lineup.map(r => r.id)).toEqual([
      "rooms",
      "info",
      "favorites",
      "docs",
      "images",
      "datasets",
      "scraps",
      "manuals",
      "examples",
      "b1",
    ])
    expect(folderOf(after, "docs").lineup.map(r => r.id)).toEqual(["u"])
    expect((full(after, LATER) as Settled).writes.folders).toEqual({})
  })

  test("定義が在って行の無いバックヤードを、どこにも入れない空の行で足す。2 回目は何も書かない", () => {
    const TICKETS = "@matomezu/base:worker-books"
    const rows = worldRows([testBook("b1", "B", [drawingPage("p1")])])
    const done = full(rows) as Settled
    const id = backyardIdOf(TICKETS)
    expect(done.writes.folders[id]).toEqual({ folderRole: "backyard", id, backyard: TICKETS, lineup: [] })
    const after = applied(rows, done)
    expect(
      rowsHoldTree(
        after.folders,
        after.pages.map(p => (p as { id: string }).id),
      ),
    ).toBe(true)
    expect(folderOf(after, HOME_ID).lineup.map(r => r.id)).not.toContain(id)
    expect((full(after, LATER) as Settled).writes.folders).toEqual({})
  })

  test("読んだデータの重なりも、並びの後の物に番号を付ける", () => {
    const rows = withHome(worldRows([]), { id: "u1", title: "x" }, { id: "u2", title: "x" })
    const once = applied(rows, full(rows))
    const done = full(once, LATER) as Settled
    expect(done.numbered).toEqual([])
    expect(folderOf(once, "u2")).toMatchObject({ title: "x 2" })
    expect(folderOf(once, "u1")).toMatchObject({ title: "x" })
  })
})

test("読んだ書庫で指す先の無い参照エントリは、整えるときに並びから外す。在る物を指す参照は残す", () => {
  const rows = worldRows([
    testBook("A", "A", [drawingPage("a1")]),
    testBook("B", "B", [drawingPage("b1", { title: "二" })]),
  ])
  const refs = [
    { kind: "reference", id: "r1", of: { kind: "page", id: "a1" } },
    { kind: "reference", id: "r2", of: { kind: "page", id: "gone" } },
  ]
  const withRefs: Rows = {
    pages: rows.pages,
    folders: rows.folders.map(f =>
      (f as { id: string }).id === "B"
        ? { ...(f as object), lineup: [...(f as { lineup: object[] }).lineup, ...refs] }
        : f,
    ),
  }
  expect(folderOf(settled(CORE_CATALOG, withRefs), "B").lineup.map(e => e.id)).toEqual(["b1", "r1"])
})

test("読めない物のフォルダの物を完全に消すと、それを指す参照エントリも同じ書き込みで外す（移る間は残す）", () => {
  const shared = drawingPage("p1")
  const rows = worldRows([
    testBook("b1", "B", [shared]),
    testBook("b2", "C", [shared, drawingPage("p2", { title: "二" })]),
  ])
  const ref = { kind: "reference", id: "r1", of: { kind: "page", id: "p2" } }
  const withRef: Rows = {
    pages: rows.pages,
    folders: rows.folders.map(f =>
      (f as { id: string }).id === "b1"
        ? { ...(f as object), lineup: [...(f as { lineup: object[] }).lineup, ref] }
        : f,
    ),
  }
  const moved = settled(CORE_CATALOG, withRef)
  expect(folderOf(moved, "b1").lineup.map(e => e.id)).toEqual(["p1", "r1"])
  expect(folderOf(settled(CORE_CATALOG, moved, LATER), "b1").lineup.map(e => e.id)).toEqual(["p1", "r1"])
  const purge = purgedRows(moved.pages, moved.folders, "b2")
  expect((purge?.folders.b1 as { lineup: { id: string }[] } | undefined)?.lineup.map(e => e.id)).toEqual(["p1"])
})

test("ブックとバインダの中の名前の重なりは、読める物のまま、並びの後の物に番号を付ける（読んだデータの重なり）", () => {
  const rows = worldRows([
    testBook("b1", "B", [
      drawingPage("p1", { title: "同じ" }),
      drawingPage("p2", { title: "同じ" }),
      testBinder("f1", "束", SLIDE, slide("s1", "一"), slide("s2", "一")),
    ]),
  ])
  const done = settle(CORE_CATALOG, rows) as Settled
  expect(done.moved).toEqual([])
  expect(done.numbered).toEqual([
    { kind: "page", id: "p2", title: "同じ 2" },
    { kind: "page", id: "s2", title: "一 2" },
  ])
})

test("読めない物のフォルダから戻るページが、ブックの中の同じ名前のページと当たれば、ブックの元の所へ戻り、並びの後の物に番号を付ける", () => {
  const rows = worldRows([testBook("b1", "B", [drawingPage("p1", { title: "A" }), md("m1", "メモ")])])
  const moved = settled(NO_MARKDOWN, rows)
  // 移っている間に、同じ名前のページがブックに増えた
  const crowded = {
    pages: [...moved.pages, drawingPage("p2", { title: "メモ" })],
    folders: moved.folders.map(f =>
      (f as { id: string }).id === "b1"
        ? { ...(f as object), lineup: [...(f as { lineup: object[] }).lineup, { kind: "page", id: "p2" }] }
        : f,
    ),
  }
  const done = settle(CORE_CATALOG, crowded, LATER) as Settled
  expect(done.returned).toEqual(["m1"])
  expect(done.numbered).toEqual([{ kind: "page", id: "p2", title: "メモ 2" }])
  const back = applied(crowded, done)
  expect(folderOf(back, "b1").lineup.map(r => r.id)).toEqual(["p1", "m1", "p2"])
  expect(folderOf(back, HOME_ID).lineup.map(r => r.id)).toEqual(["b1"])
})
