// フォルダの中身の並びを読む計算: エントリの置き場所・同じ名前・バックヤードの行（動かす・ゴミ箱に出し入れするのは base。test/plugins/base/library-moves.test.ts）

import { describe, expect, test } from "bun:test"
import { aiBackyardBooksOf, canHold, isWithin, placeOf } from "../../web/src/core/entries"
import { titleClashes, withFreeTitles } from "../../web/src/core/entry-titles"
import {
  backyardIdOf,
  type Folder,
  HOME_ID,
  type HomeFolder,
  type Library,
  type PlainFolder,
  TRASH_ID,
} from "../../web/src/core/folders"
import { treeHolds } from "../../web/src/core/folders-tree"
import { movedEntry, trashedEntry } from "../../web/src/plugins/base/library/moves"
import { isMoveRefusal } from "../../web/src/plugins/base/utils/placed-entry"
import { drawingPage, SLIDE, testBinder, testBook, testPage } from "../lineup"
import { CORE_CATALOG, NAMING, worldTablesOf } from "../support"

const b1 = testBook("b1", "一", [drawingPage("p1"), testBinder("f1", "束", SLIDE, testPage(SLIDE, "s1"))])
const b2 = testBook("b2", "二", [drawingPage("p2")])
// 書庫ホーム > a（b1・フォルダ c（b2））・d（空）
const c: PlainFolder = { folderRole: "folder", id: "c", title: "c", lineup: [{ kind: "book", id: "b2" }] }
const a: PlainFolder = {
  folderRole: "folder",
  id: "a",
  title: "a",
  lineup: [
    { kind: "book", id: "b1" },
    { kind: "folder", id: "c" },
  ],
}
const d: PlainFolder = { folderRole: "folder", id: "d", title: "d", lineup: [] }
const home: HomeFolder = {
  folderRole: "home",
  id: HOME_ID,
  lineup: [
    { kind: "folder", id: "a" },
    { kind: "folder", id: "d" },
  ],
}
const world = (): Library => worldTablesOf([b1, b2], [home, a, c, d])
const moved = (t: Library, entry: string, into: string, index?: number): Library => {
  const next = movedEntry(t, entry, into, index)
  if (isMoveRefusal(next)) throw new Error(next)
  return next
}

describe("エントリの置き場所", () => {
  test("入れているフォルダと、並びの中のエントリを引く（書庫ホームと、無い物は引けない）", () => {
    const t = world()
    expect(placeOf(t.folders, "b2")).toEqual({ holder: c, ref: { kind: "book", id: "b2" } })
    expect(placeOf(t.folders, "s1")?.holder.id).toBe("f1")
    expect(placeOf(t.folders, HOME_ID)).toBeUndefined()
    expect(placeOf(t.folders, "none")).toBeUndefined()
  })

  test("自分と、何段下の物でも、中に在ると答える", () => {
    const t = world()
    expect(isWithin(t.folders, "a", "a")).toBe(true)
    expect(isWithin(t.folders, "p2", "a")).toBe(true)
    expect(isWithin(t.folders, "a", "c")).toBe(false)
    expect(isWithin(t.folders, "d", "a")).toBe(false)
  })
})

describe("同じ名前", () => {
  const named = (id: string, title: string, lineup: PlainFolder["lineup"] = []): PlainFolder => ({
    folderRole: "folder",
    id,
    title,
    lineup,
  })
  const withRows = (t: Library, ...rows: Folder[]): Library => ({
    pages: t.pages,
    folders: { ...t.folders, ...Object.fromEntries(rows.map(r => [r.id, r])) },
  })

  test("書庫ホームとフォルダの直下で、種類をまたいで名前が重なったフォルダを挙げる。重ならなければ挙げない", () => {
    const t = world()
    expect(titleClashes(t, NAMING)).toEqual([])
    // フォルダ d の名前を、同じ書庫ホームの直下のフォルダ a と同じにする
    expect(titleClashes(withRows(t, { ...d, title: "a" }), NAMING)).toEqual([HOME_ID])
    // ブック b1（名前「一」）と同じフォルダ a の直下のフォルダ c を、同じ名前にする
    expect(titleClashes(withRows(t, { ...c, title: "一" }), NAMING)).toEqual(["a"])
    // 別のフォルダの物とは重ならない
    expect(titleClashes(withRows(t, { ...d, title: "c" }), NAMING)).toEqual([])
  })

  test("ゴミ箱の直下は同じ名前を許し、ゴミ箱の中のフォルダの直下は数える。ブックの中で重なれば、そのブックを挙げる", () => {
    const t = world()
    const at = "2026-11-18T00:00:00.000Z"
    const binned = trashedEntry(trashedEntry(withRows(t, { ...d, title: "a" }), "a", at) as Library, "d", at) as Library
    expect(titleClashes(binned, NAMING)).toEqual([])
    const inTrash = withRows(binned, { ...c, title: "一" })
    expect(titleClashes(inTrash, NAMING)).toEqual(["a"])
    expect(titleClashes(moved(t, "p2", "b1"), NAMING)).toEqual(["b1"])
  })

  describe("名前の重なりに番号を付ける（withFreeTitles）", () => {
    const titles = (t: Library, folder: string) =>
      t.folders[folder]?.lineup.map(r =>
        r.kind === "page" ? t.pages[r.id]?.title : (t.folders[r.id] as { title?: string }).title,
      )
    const homeWith = (t: Library, ...rows: PlainFolder[]): Library =>
      withRows(t, ...rows, {
        ...home,
        lineup: [...home.lineup, ...rows.map(r => ({ kind: "folder" as const, id: r.id }))],
      })

    test("並びの先の物が名前を残し、後の物に、ほかの物の名前とも重ならない番号を付ける。付けたあとは重なりが無く、2 回目は何も変えない", () => {
      // 書庫ホーム: a・d・x「a」・y「a 2」
      const t = homeWith(world(), named("x", "a"), named("y", "a 2"))
      const { next, freed } = withFreeTitles(t, NAMING)
      expect(titles(next, HOME_ID)).toEqual(["a", "d", "a 3", "a 2"])
      expect(freed).toEqual([{ kind: "folder", id: "x", title: "a 3" }])
      expect(titleClashes(next, NAMING)).toEqual([])
      expect(withFreeTitles(next, NAMING)).toEqual({ next, freed: [] })
    })

    test("ブックの中・ゴミ箱の中のフォルダの直下も直し、ゴミ箱の直下は直さない。重ならなければ書庫のまま", () => {
      const t = world()
      expect(withFreeTitles(t, NAMING).next).toBe(t)
      const inBook = moved(t, "p2", "b1")
      const pages = withFreeTitles(inBook, NAMING).next
      expect(titleClashes(pages, NAMING)).toEqual([])
      const at = "2026-11-18T00:00:00.000Z"
      const binned = trashedEntry(
        trashedEntry(withRows(t, { ...d, title: "a" }), "a", at) as Library,
        "d",
        at,
      ) as Library
      const inTrash = withRows(binned, { ...c, title: "一" })
      const fixed = withFreeTitles(inTrash, NAMING)
      expect(fixed.freed).toEqual([{ kind: "folder", id: "c", title: "一 2" }])
      expect(titles(fixed.next, TRASH_ID)).toEqual(["a", "a"])
    })

    test("ロックの掛かった物にも番号を付ける", () => {
      const t = homeWith(world(), { ...named("x", "a"), locked: true } as unknown as PlainFolder)
      expect(withFreeTitles(t, NAMING).freed).toEqual([{ kind: "folder", id: "x", title: "a 2" }])
    })
  })
})

describe("バックヤード", () => {
  const TICKETS = "@matomezu/base:tickets-history"
  const YARD = backyardIdOf(TICKETS)
  // 書庫ホーム > a（b1・c（b2））・d、バックヤード（b3）
  const b3 = testBook("b3", "三", [drawingPage("p3")])
  const yarded = (): Library => {
    const t = worldTablesOf([b1, b2, b3], [home, a, c, d])
    const yard: Folder = {
      folderRole: "backyard",
      id: YARD,
      backyard: TICKETS,
      lineup: [{ kind: "book", id: "b3", workKey: { subject: "t", id: "3" } }],
    }
    return { pages: t.pages, folders: { ...t.folders, [YARD]: yard } }
  }

  test("どのフォルダにも入らない一番上のフォルダで、ブックだけを持ち、木の決まりを守る", () => {
    expect(treeHolds(yarded())).toBe(true)
    const yard = yarded().folders[YARD] as Folder
    expect(["book", "folder", "binder", "page"].map(k => canHold(yard, k as never))).toEqual([
      true,
      false,
      false,
      false,
    ])
    const inHome = yarded()
    const homed = {
      ...inHome.folders[HOME_ID],
      lineup: [...(inHome.folders[HOME_ID] as HomeFolder).lineup, { kind: "folder", id: YARD }],
    }
    expect(treeHolds({ pages: inHome.pages, folders: { ...inHome.folders, [HOME_ID]: homed as HomeFolder } })).toBe(
      false,
    )
  })

  test("AI に見せると名乗ったバックヤードのブックだけを、id とページの数でレコードの物として引く（read_records の全文に添える物）", () => {
    const t = yarded()
    expect(aiBackyardBooksOf(CORE_CATALOG, t, { subject: "t", id: "3" })).toEqual([
      { backyard: TICKETS, book: "b3", pages: 1 },
    ])
    expect(aiBackyardBooksOf(CORE_CATALOG, t, { subject: "t", id: "9" })).toEqual([])
    const unshown = { ...CORE_CATALOG, backyards: new Map([[TICKETS, { id: TICKETS }]]) }
    expect(aiBackyardBooksOf(unshown, t, { subject: "t", id: "3" })).toEqual([])
  })
})

test("バックヤードの直下のブックは、名前が重なってよい（番号を付けない）", () => {
  const TICKETS = "@matomezu/base:tickets-history"
  const YARD = backyardIdOf(TICKETS)
  const t = worldTablesOf([b1, testBook("b4", "一", [drawingPage("p4")])], [home, a, c, d])
  const yard: Folder = {
    folderRole: "backyard",
    id: YARD,
    backyard: TICKETS,
    lineup: [
      { kind: "book", id: "b1", workKey: { subject: "t", id: "1" } },
      { kind: "book", id: "b4", workKey: { subject: "t", id: "4" } },
    ],
  }
  const lib: Library = { pages: t.pages, folders: { ...t.folders, [YARD]: yard } }
  expect(titleClashes(lib, NAMING)).toEqual([])
  expect(withFreeTitles(lib, NAMING).freed).toEqual([])
})
