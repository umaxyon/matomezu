// 作業机（participant/workdesks.ts）: 今参加者がいるワークルームだけを、管理者が先・ほかは受け入れた順に並べ、ワーカーブックの実のブックを workKey で引く
import { expect, test } from "bun:test"
import type { PluginStateRead } from "../../../web/src/core/def/plugin-state"
import { namingOf } from "../../../web/src/core/entry-titles"
import { backyardIdOf, type Folder, type Folders, HOME_ID, type Pages } from "../../../web/src/core/folders"
import { readerOf, sourceOf } from "../../../web/src/core/record-source"
import type { Records } from "../../../web/src/core/records"
import { TICKETS_HISTORY } from "../../../web/src/plugins/base/library/backyards"
import { rowsIn } from "../../../web/src/plugins/base/library/library-rows"
import { entryPlaceOf } from "../../../web/src/plugins/base/library/open-target"
import { LIBRARY_PLACE_OPEN } from "../../../web/src/plugins/base/library/screen"
import { foundRowsOf } from "../../../web/src/plugins/base/library/search"
import { NO_SHOWN_ROWS } from "../../../web/src/plugins/base/library/shown-row-defs"
import {
  libraryShownFrom,
  libraryShownWithoutDesks,
  NOTHING_SHOWN,
} from "../../../web/src/plugins/base/library/shown-rows"
import { LIBRARY_APPEARANCE, LIBRARY_FOLDER, LIBRARY_UNFOLDED } from "../../../web/src/plugins/base/library/state"
import { WORKROOMS } from "../../../web/src/plugins/base/library/system-folders"
import { openedFolderOf, pathTo } from "../../../web/src/plugins/base/library/tree"
import { deskBookRowId, deskRowId, workdesksIn } from "../../../web/src/plugins/base/library/workdesk-rows"
import { ADMIN_MARK, PARTICIPANT } from "../../../web/src/plugins/base/participant"
import {
  ownBookContentsFlatOf,
  ownBookContentsFrom,
  ownBookContentsOf,
  type Workdesk,
  workdesksOf,
  workdesksReadsOf,
  workerBirdsOf,
} from "../../../web/src/plugins/base/participant/workdesks"
import { WORKROOM } from "../../../web/src/plugins/base/participant/workroom"
import { NOTE_LINE } from "../../../web/src/plugins/page-types/workroom-note/line"
import { WORKROOM_NOTE } from "../../../web/src/plugins/page-types/workroom-note/note"
import { drawingPage, testPage } from "../../lineup"
import { CORE_CATALOG } from "../../support"

const room = (id: string, name: string) => ({
  id,
  name,
  bird: "@matomezu/base:bird-kind-suzume",
  createdAt: `2026-11-0${id.length}T00:00:00Z`,
})
const joined = (id: string, workroom: string, joinedAt: string) => ({
  id,
  state: "joined",
  ai: "claude",
  model: "m",
  env: "e",
  sessionName: "",
  link: `l-${id}`,
  workroom,
  requestedAt: "2026-11-01T00:00:00Z",
  joinedAt,
})
const requested = (id: string) => ({
  id,
  state: "requested",
  ai: "claude",
  model: "m",
  env: "e",
  sessionName: "",
  link: `l-${id}`,
  requestedAt: "2026-11-01T00:00:00Z",
})

const YARD = backyardIdOf(TICKETS_HISTORY.id)
// バックヤード tickets-history に、ワークルーム r2 の作業（空きのときは、ワークルーム自身）のブック wb2 が在る書庫の表
const folders: Folders = {
  [YARD]: {
    folderRole: "backyard",
    id: YARD,
    backyard: TICKETS_HISTORY.id,
    lineup: [{ kind: "book", id: "wb2", workKey: { subject: WORKROOM.id, id: "r2" } }],
  } as Folder,
  // 管理者のブック ab
  [backyardIdOf("@matomezu/base:admin-book")]: {
    folderRole: "backyard",
    id: backyardIdOf("@matomezu/base:admin-book"),
    backyard: "@matomezu/base:admin-book",
    lineup: [{ kind: "book", id: "ab", workKey: { subject: ADMIN_MARK.id, id: "admin" } }],
  } as Folder,
}

const records = (admin?: string): Records =>
  ({
    [WORKROOM.id]: { r1: room("r1", "一"), r2: room("r2", "二"), r3: room("r3", "三"), r4: room("r4", "四") },
    [PARTICIPANT.id]: {
      p1: joined("p1", "r1", "2026-11-23T03:00:00Z"),
      p2: joined("p2", "r2", "2026-11-23T01:00:00Z"),
      p3: joined("p3", "r3", "2026-11-23T02:00:00Z"),
      p9: requested("p9"),
    },
    ...(admin ? { [ADMIN_MARK.id]: { admin: { id: "admin", workroom: admin } } } : {}),
  }) as unknown as Records

const desks = (rs: Records, subjects = workdesksReadsOf(CORE_CATALOG)) =>
  workdesksOf(CORE_CATALOG, readerOf(CORE_CATALOG, sourceOf(rs), subjects), folders)

test("参加者がいるワークルームだけを、受け入れた順に並べる（空室・要求中の参加者は出さない）。管理者のワークルームは先頭", () => {
  expect(desks(records()).map(d => d.room)).toEqual(["r2", "r3", "r1"])
  expect(desks(records("r1")).map(d => d.room)).toEqual(["r1", "r2", "r3"])
  expect(desks(records("r4")).map(d => d.room)).toEqual(["r2", "r3", "r1"])
})

test("管理者の作業机だけが、管理者のブックを持つ", () => {
  expect(desks(records("r1")).map(d => [d.room, d.admin])).toEqual([
    ["r1", "ab"],
    ["r2", undefined],
    ["r3", undefined],
  ])
})

// 書庫ホーム > ワークルームのフォルダ wr。管理者のブック ab
const adminLibrary = () => ({
  folders: {
    ...folders,
    [HOME_ID]: { folderRole: "home", id: HOME_ID, lineup: [{ kind: "folder", id: "wr" }] },
    wr: { folderRole: "folder", id: "wr", systemFolder: WORKROOMS.id, lineup: [] },
    ab: { folderRole: "book", id: "ab", title: "管理者", lineup: [] },
  } as unknown as Folders,
  pages: {} as Pages,
})

test("管理者のブックは、映す作業机が無ければ（管理者を置いていない・管理者の部屋が空室）、ワークルームのフォルダの直下に実の id のまま出る", () => {
  const library = adminLibrary()
  const naming = namingOf(CORE_CATALOG, {})
  const under = (admin?: string) =>
    rowsIn(library, "wr", naming, libraryShownFrom(CORE_CATALOG, desks(records(admin)), NO_SHOWN_ROWS)).map(r => r.id)
  expect(under()).toEqual([deskRowId("r2"), deskRowId("r3"), deskRowId("r1"), "ab"])
  expect(under("r4")).toContain("ab")
  // 管理者の作業机が在れば、その下に映し、直下には出さない
  expect(under("r1")).not.toContain("ab")
  expect(pathTo(library.folders, "ab", libraryShownFrom(CORE_CATALOG, desks(records()), NO_SHOWN_ROWS))).toEqual([
    HOME_ID,
    "wr",
    "ab",
  ])
  // 直下の管理者のブックの行だけが、管理者のブックの行の印を持つ
  const rows = rowsIn(library, "wr", naming, libraryShownFrom(CORE_CATALOG, desks(records()), NO_SHOWN_ROWS))
  expect(rows.map(r => r.adminBook === true)).toEqual([false, false, false, true])
})

test("直下の管理者のブックを開いたまま管理者を置くと、管理者の作業机の下のその行へ移る（作業机の下の行を開いたまま置かなくなると、その作業机の行へ移る）", () => {
  const library = adminLibrary()
  const none = libraryShownFrom(CORE_CATALOG, desks(records()), NO_SHOWN_ROWS)
  const r1 = libraryShownFrom(CORE_CATALOG, desks(records("r1")), NO_SHOWN_ROWS)
  expect(openedFolderOf(library.folders, "ab", r1)).toEqual(deskBookRowId("r1", "admin"))
  expect(openedFolderOf(library.folders, "ab", none)).toEqual("ab")
  const atDesk = openedFolderOf(library.folders, deskBookRowId("r1", "admin"), none)
  expect(pathTo(library.folders, atDesk, none)).toEqual([HOME_ID, "wr", deskRowId("r1")])
})

test("管理者のブックは、書庫の検索に出ない（作業机の下の物は探さず、管理者のブックのバックヤードはシステムフォルダの下に映さない）", () => {
  const library = {
    folders: {
      ...folders,
      [HOME_ID]: { folderRole: "home", id: HOME_ID, lineup: [{ kind: "folder", id: "wr" }] },
      wr: { folderRole: "folder", id: "wr", systemFolder: WORKROOMS.id, lineup: [] },
      ab: { folderRole: "book", id: "ab", title: "管理者", lineup: [] },
    } as unknown as Folders,
    pages: {} as Pages,
  }
  expect(
    foundRowsOf(library, "管理者", namingOf(CORE_CATALOG, {}), libraryShownWithoutDesks(CORE_CATALOG, NO_SHOWN_ROWS)),
  ).toEqual([])
})

test("ワーカーブックは workKey でバックヤードから引き、まだ無ければ book が無い。名前はワークルームの名前と鳥の元の配色", () => {
  const [r2, r3] = desks(records())
  expect(r2).toMatchObject({
    room: "r2",
    title: "二",
    bird: "@matomezu/base:bird-kind-suzume",
    bookTitle: "二",
    book: "wb2",
  })
  expect(r2?.palette).not.toBe("")
  expect(r3).toMatchObject({ room: "r3", book: undefined })
})

test("読む種類に参加者が無ければ、作業机は無い（宣言した種類だけを読む）", () => {
  expect(desks(records(), [WORKROOM.id])).toEqual([])
})

test("書庫アピアランスは、宣言した種類のレコードから作業机を出し、作業机の下で見せているフォルダを実の id で答える", () => {
  // 書庫ホーム > ワークルームのフォルダ wr。バックヤードに wb2
  const library = {
    ...folders,
    [HOME_ID]: { folderRole: "home", id: HOME_ID, lineup: [{ kind: "folder", id: "wr" }] },
    wr: { folderRole: "folder", id: "wr", systemFolder: WORKROOMS.id, lineup: [] },
    wb2: { folderRole: "book", id: "wb2", title: "二", lineup: [] },
  } as unknown as Folders
  const shown = (opened: string, rs: Records) =>
    LIBRARY_APPEARANCE.shownFolders(
      library,
      (<S>(def: { id: string }) =>
        (def.id === LIBRARY_FOLDER.id ? opened : def.id === LIBRARY_UNFOLDED.id ? [] : undefined) as
          | S
          | undefined) as PluginStateRead,
      readerOf(CORE_CATALOG, sourceOf(rs), LIBRARY_APPEARANCE.readsSubjects?.(CORE_CATALOG) ?? []),
      CORE_CATALOG,
    )
  expect(shown(deskBookRowId("r2"), records())).toContain("wb2")
  // 作業机が無ければ（参加者がいなければ）、作業机の下の行は見せていない
  expect(shown(deskBookRowId("r2"), {} as Records)).not.toContain("wb2")
})

test("ワークルーム自身のワーカーブックの消える物: ノートのページに結んだ行の数と、ほかのページの数（バインダーの中も数える。ブックが無ければどちらも 0）", () => {
  const YARD = backyardIdOf(TICKETS_HISTORY.id)
  const folders = {
    [YARD]: {
      folderRole: "backyard",
      id: YARD,
      backyard: TICKETS_HISTORY.id,
      lineup: [
        { kind: "book", id: "own", workKey: { subject: WORKROOM.id, id: "r1" } },
        { kind: "book", id: "tk", workKey: { subject: "@matomezu/taskboard:ticket", id: "r1" } },
      ],
    },
    own: {
      folderRole: "book",
      id: "own",
      title: "own",
      lineup: [
        { kind: "page", id: "p1" },
        { kind: "binder", id: "d1" },
        { kind: "page", id: "wn" },
      ],
    },
    d1: { folderRole: "binder", id: "d1", title: "d", lineup: [{ kind: "page", id: "p2" }] },
    tk: { folderRole: "book", id: "tk", title: "tk", lineup: [{ kind: "page", id: "p3" }] },
  } as unknown as Folders
  const pages = {
    p1: drawingPage("p1"),
    p2: drawingPage("p2"),
    wn: { ...testPage(WORKROOM_NOTE.id, "wn"), which: "workroom" },
  } as unknown as Pages
  const line = (id: string, page: string) => ({ id, workroom: "r1", page, text: "x", at: "2026-12-01T00:00:00.000Z" })
  const records = {
    [NOTE_LINE.id]: { l1: line("l1", "wn"), l2: line("l2", "wn"), l3: line("l3", "gone") },
  } as unknown as Records
  // 行の名前は、ノートのページのタイプが名乗った名前（workroomPageLines）
  const name = WORKROOM_NOTE.workroomPageLines
  expect(ownBookContentsOf(CORE_CATALOG, { folders, pages, records }, "r1")).toEqual({
    lines: [{ name, count: 2 }],
    pages: 2,
  })
  // ノートのページに行が無くても、その名前を 0 で出す
  expect(ownBookContentsOf(CORE_CATALOG, { folders, pages, records: {} }, "r1")).toEqual({
    lines: [{ name, count: 0 }],
    pages: 2,
  })
  expect(ownBookContentsOf(CORE_CATALOG, { folders, pages, records }, "r2")).toEqual({ lines: [], pages: 0 })
  // 画面が比べる平らな並びから戻すと同じ物になり、どの数も 0 なら消える物は無い
  const flat = ownBookContentsFlatOf(CORE_CATALOG, { folders, pages, records }, "r1")
  expect(ownBookContentsFrom(flat)).toEqual({ lines: [{ name, count: 2 }], pages: 2 })
  expect(ownBookContentsFrom([name, 0, 0])).toBeUndefined()
  expect(ownBookContentsFrom([0])).toBeUndefined()
  expect(ownBookContentsFrom([name, 0, 1])).toEqual({ lines: [{ name, count: 0 }], pages: 1 })
})

test("ワーカーブックの鳥: ワークルーム自身のブックはそのワークルーム（参加者がいなくても）、作業のブックはそれを映している作業机のワークルーム、ほかのブックは無し", () => {
  const desk = (room: string, book: string | undefined): Workdesk => ({
    room,
    title: room,
    bird: "@matomezu/base:bird-kind-inko",
    palette: "p",
    bookTitle: "",
    book,
    own: undefined,
    admin: undefined,
  })
  const yard = {
    ...folders,
    [YARD]: {
      ...(folders[YARD] as Folder),
      lineup: [
        { kind: "book", id: "wb2", workKey: { subject: WORKROOM.id, id: "r2" } },
        { kind: "book", id: "wt", workKey: { subject: "ticket", id: "t1" } },
      ],
    } as Folder,
  }
  const rooms = [room("r2", "二")] as never
  const names = (book: string, desks: readonly Workdesk[]) =>
    workerBirdsOf(CORE_CATALOG, yard, book, desks, rooms).map(b => b.title)
  expect(names("wb2", [])).toEqual(["二"])
  expect(names("wt", [])).toEqual([])
  expect(names("wt", [desk("r1", "wt")])).toEqual(["r1"])
  expect(names("wt", [desk("r1", "wt"), desk("r3", "x"), desk("r4", "wt")])).toEqual(["r1", "r4"])
  expect(names("plain", [desk("r1", "plain")])).toEqual([])
})

test("置き場所を書庫で開く（library-place-open）: ワーカーブックは映している作業机の下へ行く。バックヤードの外の物では作業机を出さない（レコードを読まない）", () => {
  // 書庫ホームにブック nb。バックヤードに wb2
  const library = {
    ...folders,
    [HOME_ID]: { folderRole: "home", id: HOME_ID, lineup: [{ kind: "book", id: "nb" }] },
    nb: { folderRole: "book", id: "nb", title: "ふつう", lineup: [] },
    wb2: { folderRole: "book", id: "wb2", title: "二", lineup: [] },
  } as unknown as Folders
  const read = readerOf(CORE_CATALOG, sourceOf(records()), LIBRARY_PLACE_OPEN.readsSubjects?.(CORE_CATALOG) ?? [])
  const subjects: string[] = []
  const counted = {
    record: (subject: string, id: string) => {
      subjects.push(subject)
      return read.record(subject, id)
    },
    find: (subject: string, where: Parameters<typeof read.find>[1]) => {
      subjects.push(subject)
      return read.find(subject, where)
    },
  }
  const accepts = (entry: string) =>
    LIBRARY_PLACE_OPEN.accepts?.({ catalog: CORE_CATALOG, read: counted, folders: library } as never, { entry })
  expect(accepts("nb")).toBe(true)
  expect(subjects).toEqual([])
  expect(accepts("wb2")).toBe(true)
  expect(subjects).toContain(PARTICIPANT.id)
  expect(entryPlaceOf(library, "wb2", () => ({ ...NOTHING_SHOWN, desks: desks(records()) }))).toMatchObject({
    folder: deskRowId("r2"),
    picked: deskBookRowId("r2"),
  })
})

test("書庫の画面の作業机（workdesksIn）: 同じレコードと書庫の表からは出し直さず同じ並びを返し、レコードが変われば出し直す", () => {
  const rs = records()
  const first = workdesksIn(CORE_CATALOG, { records: rs, folders })
  expect(workdesksIn(CORE_CATALOG, { records: rs, folders })).toBe(first)
  const next = workdesksIn(CORE_CATALOG, { records: records("r1"), folders })
  expect(next).not.toBe(first)
  expect(next.map(d => d.room)).toEqual(["r1", "r2", "r3"])
})
