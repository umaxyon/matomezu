// ページとフォルダの表を、行ごとの置き直す値で確かめて置き直す（base の utils/restored-tables.ts）

import { describe, expect, test } from "bun:test"
import { type Folder, HOME_ID, type Library, type PlainFolder } from "../../../web/src/core/folders"
import { treeHolds } from "../../../web/src/core/folders-tree"
import { restoredTables } from "../../../web/src/plugins/base/utils/restored-tables"
import { drawingPage, SLIDE, testBinder, testBook, testPage } from "../../lineup"
import { worldTablesOf } from "../../support"

const b1 = testBook("b1", "一", [drawingPage("p1"), testBinder("f1", "束", SLIDE, testPage(SLIDE, "s1"))])
const b2 = testBook("b2", "二", [drawingPage("p2")])
// 書庫ホーム > フォルダ old（b1・b2）
const old: PlainFolder = {
  folderRole: "folder",
  id: "old",
  title: "旧ブック",
  lineup: [
    { kind: "book", id: "b1" },
    { kind: "book", id: "b2" },
  ],
}
const home = { folderRole: "home", id: HOME_ID, lineup: [{ kind: "folder", id: "old" }] } as const
const tables = (): Library => worldTablesOf([b1, b2], [home, old])
const withFolders = (t: Library, ...folders: Folder[]): Library => ({
  pages: t.pages,
  folders: { ...t.folders, ...Object.fromEntries(folders.map(f => [f.id, f])) },
})

describe("置き直し（元に戻す）", () => {
  test("消した行を元に戻すとき、ほかがもう書き戻していれば、何も変えない", () => {
    const t = tables()
    const titled = { ...t, pages: { ...t.pages, p2: { ...t.pages.p2!, title: "a\nb\nc\nd" } } }
    const undo = { fields: { title: { text: { from: "a\nc", to: "a\nb\nc" } } } }
    expect(restoredTables(titled, { pages: { p2: undo }, folders: {} })).toBe(titled)
  })

  test("無かった行を丸ごと置く値は、違う中身の行が今在れば断る（その間の変更を、行ごと消さない）。同じ中身の行が在れば済んでいるとして飛ばす。行が無ければ置く", () => {
    const t = tables()
    const row = t.folders.b2 as Folder
    const locked = withFolders(t, { ...row, locked: true } as Folder)
    expect(restoredTables(locked, { pages: {}, folders: { b2: { set: row } } })).toBe("clash")
    const page = t.pages.p2!
    expect(restoredTables(t, { pages: { p2: { set: { ...page, title: "別" } } }, folders: {} })).toBe("clash")
    expect(restoredTables(t, { pages: { p2: { set: page } }, folders: {} })).toBe(t)
    // 同じ中身の行が、置き直す並びとは別の所に在れば、2 か所に置かずに断る
    const b1 = t.folders.b1 as Folder
    expect(
      restoredTables(t, {
        pages: { p2: { set: page } },
        folders: {
          b1: {
            fields: {
              lineup: { list: [{ id: "p2", index: b1.lineup.length, patch: { set: { kind: "page", id: "p2" } } }] },
            },
          },
        },
      }),
    ).toBe("placed-twice")
    // 行が無ければ置く（入れ先の並びも一緒に置き直す）
    const gone = restoredTables(t, {
      pages: { p2: { absent: true, was: page } },
      folders: { b2: { absent: true, was: row } },
    }) as Library
    expect(gone.folders.b2).toBeUndefined()
    const back = restoredTables(gone, {
      pages: { p2: { set: page } },
      folders: { b2: { set: row }, old: { fields: { lineup: { set: old.lineup } } } },
    }) as Library
    expect(back.folders.b2).toEqual(row)
    expect(back.pages.p2).toEqual(page)
  })

  test("置き直しても中身が何も変わらなければ、同じ表を返す", () => {
    const t = tables()
    // 無い行を無くす・表に中身の無いエントリを並びに足す（足した所は落ちる）
    expect(restoredTables(t, { pages: { nope: { absent: true, was: {} } }, folders: {} })).toBe(t)
    const lineup = [...(t.folders.b2 as Folder).lineup, { kind: "page" as const, id: "nope" }]
    expect(
      restoredTables(t, {
        pages: {},
        folders: { b2: { fields: { lineup: { set: lineup, was: (t.folders.b2 as Folder).lineup } } } },
      }),
    ).toBe(t)
  })

  test("ブックのページを置き直しても、書庫ホームとフォルダは残る", () => {
    const t = tables()
    const b2Lineup = (t.folders.b2 as Folder).lineup
    const next = restoredTables(t, {
      pages: { p2: { absent: true, was: t.pages.p2 } },
      folders: { b2: { fields: { lineup: { set: b2Lineup.filter(r => r.id !== "p2"), was: b2Lineup } } } },
    }) as Library
    expect(next.folders[HOME_ID]).toBe(t.folders[HOME_ID]!)
    expect(next.folders.old).toBe(t.folders.old!)
    expect(treeHolds(next)).toBe(true)
  })
})
