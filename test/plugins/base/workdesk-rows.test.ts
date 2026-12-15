// 作業机とその下の行（library/workdesk-rows.ts と outline.ts・tree.ts・open-target.ts）: ワークルームのフォルダの下に作業机、その下にワーカーブックとその中の物を、作業机ごとの行 id で出す。
// 行 id から実の id へ直し、古い行 id（作業机が無くなった・作業が変わった・ブックがまだ無い）は残っている一番近い上の行へ戻す

import { expect, test } from "bun:test"
import {
  backyardIdOf,
  type Folder,
  HOME_ID,
  type HomeFolder,
  type Library,
  type PlainFolder,
} from "../../../web/src/core/folders"
import { TICKETS_HISTORY } from "../../../web/src/plugins/base/library/backyards"
import { draggable, droppable } from "../../../web/src/plugins/base/library/drop"
import { rowsIn } from "../../../web/src/plugins/base/library/library-rows"
import {
  entryPlaceOf,
  NO_LIBRARY_PLACE,
  NOT_OPENED,
  openTargetOf,
} from "../../../web/src/plugins/base/library/open-target"
import { NOTHING_SHOWN } from "../../../web/src/plugins/base/library/shown-rows"
import { WORKROOMS } from "../../../web/src/plugins/base/library/system-folders"
import {
  arrivedAt,
  openedFolderOf,
  pathTo,
  shownFoldersOf,
  treeCurrentOf,
  treeRowsOf,
} from "../../../web/src/plugins/base/library/tree"
import { deskBookRowId, deskEntryRowId, deskRowId, realOf } from "../../../web/src/plugins/base/library/workdesk-rows"
import type { Workdesk } from "../../../web/src/plugins/base/participant/workdesks"
import { drawingPage, SLIDE, testBinder, testBook, testPage } from "../../lineup"
import { CORE_CATALOG, NAMING, worldTablesOf } from "../../support"

const YARD = backyardIdOf(TICKETS_HISTORY.id)
// 書庫ホーム > ワークルームのフォルダ wr。バックヤードにワーカーブック wb（p1・バインダ n1（s1））と wc（p3）
const wb = testBook("wb", "M-0133", [drawingPage("p1"), testBinder("n1", "束", SLIDE, testPage(SLIDE, "s1"))])
const wc = testBook("wc", "M-0126", [drawingPage("p3")])
const wr = {
  folderRole: "folder",
  id: "wr",
  title: "",
  systemFolder: WORKROOMS.id,
  lineup: [],
} as unknown as PlainFolder
const home: HomeFolder = { folderRole: "home", id: HOME_ID, lineup: [{ kind: "folder", id: "wr" }] }
const library = (): Library => {
  const t = worldTablesOf([wb, wc], [home, wr])
  const yard = {
    folderRole: "backyard",
    id: YARD,
    backyard: TICKETS_HISTORY.id,
    lineup: [
      { kind: "book", id: "wb", workKey: { subject: "t", id: "1" } },
      { kind: "book", id: "wc", workKey: { subject: "t", id: "2" } },
    ],
  } as Folder
  return { pages: t.pages, folders: { ...t.folders, [YARD]: yard } }
}
const desk = (room: string, book: string | undefined, title = room, own?: string, admin?: string): Workdesk => ({
  room,
  title,
  bird: "@matomezu/base:bird-kind-suzume",
  palette: "p",
  bookTitle: `${title} の机`,
  book,
  own,
  admin,
})
// r1 と r2 は同じブック wb を今の作業にし、r3 はブックがまだ無い
const shownWith = (desks: readonly Workdesk[]) => ({ ...NOTHING_SHOWN, desks })
const DESKS = [desk("r1", "wb"), desk("r2", "wb"), desk("r3", undefined)]
const folders = () => library().folders

test("ワークルームのフォルダの下に作業机、その下にワーカーブック（まだ無ければ、中の無い行）、その下に中の物を、作業机ごとの id で出す", () => {
  const l = library()
  expect(rowsIn(l, "wr", NAMING, shownWith(DESKS)).map(r => [r.id, r.title, r.desk?.bird])).toEqual([
    [deskRowId("r1"), "r1", "@matomezu/base:bird-kind-suzume"],
    [deskRowId("r2"), "r2", "@matomezu/base:bird-kind-suzume"],
    [deskRowId("r3"), "r3", "@matomezu/base:bird-kind-suzume"],
  ])
  expect(rowsIn(l, deskRowId("r1"), NAMING, shownWith(DESKS))).toMatchObject([
    { id: deskBookRowId("r1"), kind: "book", title: "M-0133" },
  ])
  expect(rowsIn(l, deskRowId("r3"), NAMING, shownWith(DESKS))).toMatchObject([
    { id: deskBookRowId("r3"), title: "r3 の机", readable: true, nothingIn: true },
  ])
  // 同じ実のブックでも、作業机ごとに別の id
  expect(rowsIn(l, deskBookRowId("r1"), NAMING, shownWith(DESKS)).map(r => r.id)).toEqual([
    deskEntryRowId("r1", "p1"),
    deskEntryRowId("r1", "n1"),
  ])
  expect(rowsIn(l, deskBookRowId("r2"), NAMING, shownWith(DESKS)).map(r => r.id)).toEqual([
    deskEntryRowId("r2", "p1"),
    deskEntryRowId("r2", "n1"),
  ])
  expect(rowsIn(l, deskEntryRowId("r1", "n1"), NAMING, shownWith(DESKS)).map(r => r.id)).toEqual([
    deskEntryRowId("r1", "s1"),
  ])
  // 作業机が無ければ、ワークルームのフォルダは空
  expect(rowsIn(l, "wr", NAMING, NOTHING_SHOWN)).toEqual([])
})

test("作業中の作業机は、ワーカーブックの下にワークルーム自身のブックも出し、その中の物は別の id で出す。映さなくなった行は作業机に戻す", () => {
  const l = library()
  const working = [desk("r1", "wb", "r1", "wc")]
  expect(rowsIn(l, deskRowId("r1"), NAMING, shownWith(working))).toMatchObject([
    { id: deskBookRowId("r1"), kind: "book", title: "M-0133" },
    { id: deskBookRowId("r1", "own"), kind: "book", title: "M-0126" },
  ])
  expect(rowsIn(l, deskBookRowId("r1", "own"), NAMING, shownWith(working)).map(r => r.id)).toEqual([
    deskEntryRowId("r1", "p3", "own"),
  ])
  const f = folders()
  expect(pathTo(f, deskEntryRowId("r1", "p3", "own"), shownWith(working))).toEqual([
    HOME_ID,
    "wr",
    deskRowId("r1"),
    deskBookRowId("r1", "own"),
    deskEntryRowId("r1", "p3", "own"),
  ])
  const open = (id: string, kind: "book" | "page") => openTargetOf(f, { id, kind, readable: true }, shownWith(working))
  expect(open(deskBookRowId("r1", "own"), "book")).toEqual({ to: "book", book: "wc" })
  expect(open(deskEntryRowId("r1", "p3", "own"), "page")).toEqual({ to: "book", book: "wc", page: "p3" })
  expect(entryPlaceOf(f, "wc", () => shownWith(working))).toMatchObject({ picked: deskBookRowId("r1", "own") })
  // 作業が終わってワークルーム自身のブックがワーカーブックになれば、下の行は作業机に戻す
  expect(openedFolderOf(f, deskEntryRowId("r1", "p3", "own"), shownWith(DESKS))).toBe(deskRowId("r1"))
})

test("管理者の作業机は、ワーカーブック（作業中ならワークルーム自身のブック）の下に管理者のブックを出し、その中の物は別の id で出す。管理者でなくなれば作業机に戻す", () => {
  const l = library()
  const admin = [desk("r1", "wb", "r1", undefined, "wc")]
  expect(rowsIn(l, deskRowId("r1"), NAMING, shownWith(admin))).toMatchObject([
    { id: deskBookRowId("r1"), kind: "book", title: "M-0133" },
    { id: deskBookRowId("r1", "admin"), kind: "book", title: "M-0126" },
  ])
  expect(rowsIn(l, deskRowId("r1"), NAMING, shownWith([desk("r1", "wb", "r1", "wb2", "wc")])).map(r => r.id)).toEqual([
    deskBookRowId("r1"),
    deskBookRowId("r1", "own"),
    deskBookRowId("r1", "admin"),
  ])
  expect(rowsIn(l, deskBookRowId("r1", "admin"), NAMING, shownWith(admin)).map(r => r.id)).toEqual([
    deskEntryRowId("r1", "p3", "admin"),
  ])
  const f = folders()
  const open = (id: string, kind: "book" | "page") => openTargetOf(f, { id, kind, readable: true }, shownWith(admin))
  expect(open(deskBookRowId("r1", "admin"), "book")).toEqual({ to: "book", book: "wc" })
  expect(open(deskEntryRowId("r1", "p3", "admin"), "page")).toEqual({ to: "book", book: "wc", page: "p3" })
  expect(entryPlaceOf(f, "wc", () => shownWith(admin))).toMatchObject({ picked: deskBookRowId("r1", "admin") })
  expect(openedFolderOf(f, deskEntryRowId("r1", "p3", "admin"), shownWith(DESKS))).toBe(deskRowId("r1"))
})

test("パンくずと開く先は、実の物で決める（ブックがまだ無いワーカーブック・無くなった作業机は開かない）", () => {
  const f = folders()
  expect(pathTo(f, deskEntryRowId("r2", "s1"), shownWith(DESKS))).toEqual([
    HOME_ID,
    "wr",
    deskRowId("r2"),
    deskBookRowId("r2"),
    deskEntryRowId("r2", "n1"),
    deskEntryRowId("r2", "s1"),
  ])
  const open = (id: string, kind: "folder" | "book" | "page" | "binder") =>
    openTargetOf(f, { id, kind, readable: true }, shownWith(DESKS))
  expect(open(deskRowId("r1"), "folder")).toEqual({ to: "folder", folder: deskRowId("r1") })
  expect(open(deskBookRowId("r1"), "book")).toEqual({ to: "book", book: "wb" })
  expect(open(deskEntryRowId("r1", "p1"), "page")).toEqual({ to: "book", book: "wb", page: "p1" })
  expect(open(deskBookRowId("r3"), "book")).toBe(NOT_OPENED)
  expect(open(deskRowId("r9"), "folder")).toBe(NOT_OPENED)
  expect(realOf(DESKS, f, deskEntryRowId("r1", "s1"))).toBe("s1")
  expect(realOf(DESKS, f, deskRowId("r1"))).toBe(deskRowId("r1"))
})

test("古い行 id は、残っている一番近い上の行に戻す: 作業が変わったら作業机のワーカーブック、作業机が無くなったらワークルームのフォルダ", () => {
  const f = folders()
  expect(openedFolderOf(f, deskEntryRowId("r1", "n1"), shownWith(DESKS))).toBe(deskEntryRowId("r1", "n1"))
  // r1 の作業が wc に変わった: n1 は今のワーカーブックの中に無い
  const changed = [desk("r1", "wc"), desk("r2", "wb")]
  expect(openedFolderOf(f, deskEntryRowId("r1", "n1"), shownWith(changed))).toBe(deskBookRowId("r1"))
  expect(rowsIn(library(), deskBookRowId("r1"), NAMING, shownWith(changed)).map(r => r.id)).toEqual([
    deskEntryRowId("r1", "p3"),
  ])
  // ブックがまだ無いワーカーブックは開けないので、作業机
  expect(openedFolderOf(f, deskBookRowId("r3"), shownWith(DESKS))).toBe(deskRowId("r3"))
  // 作業机が無くなった
  expect(openedFolderOf(f, deskBookRowId("r9"), shownWith(DESKS))).toBe("wr")
})

test("ツリーは中を出した作業机とその下を並べ、見せているフォルダは実の id で答える。行へ移ると、作業机までの道を開く", () => {
  const f = folders()
  const unfolded = [HOME_ID, "wr", deskRowId("r1"), deskBookRowId("r1")]
  expect(treeRowsOf(f, unfolded, false, shownWith(DESKS)).map(r => [r.id, r.holds, r.unfolded])).toEqual([
    [HOME_ID, true, true],
    ["wr", true, true],
    [deskRowId("r1"), true, true],
    [deskBookRowId("r1"), true, true],
    [deskEntryRowId("r1", "p1"), false, "not-unfoldable"],
    [deskEntryRowId("r1", "n1"), true, false],
    [deskRowId("r2"), true, false],
    [deskRowId("r3"), true, false],
    ["library-trash", true, "not-unfoldable"],
  ])
  expect(shownFoldersOf(f, deskEntryRowId("r1", "n1"), unfolded, shownWith(DESKS))).toEqual(["n1", HOME_ID, "wr", "wb"])
  expect(treeCurrentOf(f, deskBookRowId("r1"), deskEntryRowId("r1", "p1"), shownWith(DESKS))).toBe(
    deskEntryRowId("r1", "p1"),
  )
  expect(treeCurrentOf(f, deskBookRowId("r1"), deskEntryRowId("r1", "n1"), shownWith(DESKS))).toBe(deskBookRowId("r1"))
  const arrived = arrivedAt(
    f,
    { id: deskEntryRowId("r2", "s1"), holder: deskEntryRowId("r2", "n1"), holds: false },
    [HOME_ID],
    shownWith(DESKS),
    false,
  )
  expect(arrived).toEqual({
    folder: deskEntryRowId("r2", "n1"),
    picked: deskEntryRowId("r2", "s1"),
    unfolded: [HOME_ID, "wr", deskRowId("r2"), deskBookRowId("r2"), deskEntryRowId("r2", "n1")],
  })
})

test("作業机の下の行の id は書庫の表に当たらないので、掴めず、落とす先にもならない（行の id をアクションに渡さない）", () => {
  // 書庫ホームに、動かせるブック bx とフォルダ fx を足した書庫
  const base = library()
  const bx = worldTablesOf([testBook("bx", "BX", [drawingPage("px")])], [])
  const l: Library = {
    pages: { ...base.pages, ...bx.pages },
    folders: {
      ...base.folders,
      ...bx.folders,
      fx: { folderRole: "folder", id: "fx", title: "FX", lineup: [] } as unknown as Folder,
      [HOME_ID]: {
        ...home,
        lineup: [...home.lineup, { kind: "folder", id: "fx" }, { kind: "book", id: "bx" }],
      } as Folder,
    },
  }
  expect(draggable(l.folders, "bx")).toBe(true)
  expect(droppable(CORE_CATALOG, l, "bx", { to: "folder", into: "fx" })).toBe(true)
  for (const id of [deskRowId("r1"), deskBookRowId("r1"), deskEntryRowId("r1", "p1")]) {
    expect(draggable(l.folders, id)).toBe(false)
    expect(droppable(CORE_CATALOG, l, "bx", { to: "folder", into: id })).toBe(false)
  }
})

test("ワーカーブックの書庫の上の置き場所は、それを映している作業机（2 つあれば先頭）の下のブックの行。作業机に映っていないワーカーブックには無い", () => {
  const f = folders()
  expect(entryPlaceOf(f, "wb", () => shownWith(DESKS))).toEqual({
    folder: deskRowId("r1"),
    picked: deskBookRowId("r1"),
    path: [HOME_ID, "wr", deskRowId("r1")],
  })
  expect(entryPlaceOf(f, "wc", () => shownWith(DESKS))).toBe(NO_LIBRARY_PLACE)
  expect(entryPlaceOf(f, "wb", () => NOTHING_SHOWN)).toBe(NO_LIBRARY_PLACE)
})
