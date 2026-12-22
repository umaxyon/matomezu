// お気に入り: favorite-add・favorite-remove（入れられる物・重ねて入れない・利用者だけ）と、指す物が完全に消えると同じ書き込みで消えること（boundEntry）、
// お気に入りのフォルダに映す行（入れた順・実のエントリを指す・ゴミ箱の中は薄い）
import { expect, test } from "bun:test"
import { USER } from "../../../web/src/core/actor"
import { readLibrary } from "../../../web/src/core/book-read"
import { backyardIdOf, type Folders, HOME_ID, TRASH_ID, UNREADABLE_ID } from "../../../web/src/core/folders"
import { performIn, type World } from "../../../web/src/core/perform-world"
import { readerOf, sourceOf } from "../../../web/src/core/record-source"
import { NOTHING_OPENED } from "../../../web/src/core/stage"
import { childrenOf } from "../../../web/src/plugins/base/library/library-rows"
import { shownListRowsOf } from "../../../web/src/plugins/base/library/shown-list-rows"
import { NO_ROW_TITLE, NOT_TITLED, shownRowsOf } from "../../../web/src/plugins/base/library/shown-row-defs"
import { NOTHING_SHOWN } from "../../../web/src/plugins/base/library/shown-rows"
import { shownBackyardsOf } from "../../../web/src/plugins/base/library/shown-under"
import { LIBRARY_FOLDER, LIBRARY_PICKED } from "../../../web/src/plugins/base/library/state"
import { WORKROOMS } from "../../../web/src/plugins/base/library/system-folders"
import { ADMIN_BOOK } from "../../../web/src/plugins/base/participant/admin-book"
import { FAVORITES_FOLDER } from "../../../web/src/plugins/favorites"
import { FAVORITE } from "../../../web/src/plugins/favorites/favorite"
import { CODEX, MANUAL, ORIGINALS } from "../../../web/src/plugins/manual"
import { PROJECT_INFO, PROJECT_INFO_FOLDER } from "../../../web/src/plugins/taskboard/release-notes/project-info"
import { pluginValueOf } from "../../../web/src/store/plugin-state"
import { roomKey, YARD, yardCtx, yardWorld } from "../../backyard"
import { DRAWING, drawingPage, SLIDE, testBinder, testBook, testPage } from "../../lineup"
import { CORE_CATALOG, libraryWith, NAMING, newStore, settleIn } from "../../support"

const ADD = "@matomezu/favorites:favorite-add"
const REMOVE = "@matomezu/favorites:favorite-remove"

function storeWithFolder() {
  const store = newStore()
  settleIn(store)
  const { perform } = store.actions
  const folder = perform("@matomezu/base:folder-create", { title: "F", into: HOME_ID })
  if (!folder.ok) throw new Error("no folder")
  return { store, perform, folder: (folder.result as { folder: string }).folder }
}

const favoritesOf = (store: ReturnType<typeof newStore>) =>
  Object.values(store.state.getState().records[FAVORITE.id] ?? {}) as { id: string; entry: string; addedAt: string }[]

test("フォルダ・ブック・ページを入れられ、同じ物は重ねて入れない。外せば消える", () => {
  const { store, perform, folder } = storeWithFolder()
  const page = store.state.getState().folders.b1!.lineup[0]!.id
  expect(perform(ADD, { entry: folder }).ok).toBe(true)
  expect(perform(ADD, { entry: "b1" }).ok).toBe(true)
  expect(perform(ADD, { entry: page }).ok).toBe(true)
  expect(perform(ADD, { entry: "b1" }).ok).toBe(false)
  expect(
    favoritesOf(store)
      .map(f => f.entry)
      .sort(),
  ).toEqual([folder, "b1", page].sort())
  expect(perform(REMOVE, { entry: "b1" }).ok).toBe(true)
  expect(perform(REMOVE, { entry: "b1" }).ok).toBe(false)
  expect(
    favoritesOf(store)
      .map(f => f.entry)
      .sort(),
  ).toEqual([folder, page].sort())
})

test("システムフォルダ・書庫ホーム・ゴミ箱・ゴミ箱の中の物・無い物は入れられない", () => {
  const { store, perform, folder } = storeWithFolder()
  const system = Object.values(store.state.getState().folders).find(f => "systemFolder" in f)!.id
  perform("@matomezu/base:entry-trash", { entry: folder })
  for (const entry of [system, HOME_ID, "trash", folder, "nothing"])
    expect([entry, perform(ADD, { entry }).ok]).toEqual([entry, false])
  expect(favoritesOf(store)).toEqual([])
})

test("ゴミ箱に入れても残り、完全に消すと同じ書き込みで消える（フォルダの中のブックのページも）", () => {
  const { store, perform, folder } = storeWithFolder()
  const page = store.state.getState().folders.b1!.lineup[0]!.id
  perform("@matomezu/base:entry-move", { entry: "b1", into: folder })
  perform(ADD, { entry: folder })
  perform(ADD, { entry: page })
  perform("@matomezu/base:entry-trash", { entry: folder })
  expect(favoritesOf(store)).toHaveLength(2)
  expect(perform("@matomezu/base:entry-purge", { entries: [folder] }).ok).toBe(true)
  expect(favoritesOf(store)).toEqual([])
})

test("お気に入りのフォルダの行は入れた順で、実のエントリを指し、ゴミ箱の中の物は薄い", () => {
  const { store, perform, folder } = storeWithFolder()
  perform(ADD, { entry: "b1" })
  perform(ADD, { entry: folder })
  const s = store.state.getState()
  const read = readerOf(store.catalog.core, sourceOf(s.records), [FAVORITE.id])
  const rows = shownRowsOf(store.catalog.core, read, [], NOT_TITLED).get(FAVORITES_FOLDER.id) ?? []
  const byEntry = new Map(favoritesOf(store).map(f => [f.id, f.entry]))
  expect(rows.map(r => r.entry)).toEqual(rows.map(r => byEntry.get(r.id)))
  expect(new Set(rows.map(r => r.entry))).toEqual(new Set(["b1", folder]))
  perform("@matomezu/base:entry-trash", { entry: folder })
  const after = store.state.getState()
  const shown = { ...NOTHING_SHOWN, rows: new Map([[FAVORITES_FOLDER.id, rows]]) }
  const mark = Object.values(after.folders).find(f => "systemFolder" in f && f.systemFolder === FAVORITES_FOLDER.id)
  const children = childrenOf(after.folders, mark?.id ?? "", shown) ?? []
  const drawn = children.map(c => c.row(after, NAMING))
  expect(drawn).toHaveLength(2)
  expect(drawn.map(r => [r.points, r.away === true])).toEqual(
    rows.map(r => [r.entry === "b1" ? "book" : "folder", r.entry === folder]),
  )
})

test("右クリックのメニューで入れ、入っていれば外すだけを出す。お気に入りのフォルダの行を開くと、指す物を開く", () => {
  const { store } = storeWithFolder()
  const stages = () => store.state.getState().window.screens.flatMap(s => s.stages?.stages ?? [])
  const lib = () => store.state.getState().window.screens.find(s => s.def === "@matomezu/base:library-screen")?.id ?? ""
  store.actions.command("s1", "@matomezu/base:library-open")
  expect(store.actions.command(lib(), "@matomezu/favorites:favorite-remove-of", { entry: "b3" })).toBe(false)
  expect(store.actions.command(lib(), "@matomezu/favorites:favorite-add-of", { entry: "b3" })).toBe(true)
  expect(store.actions.command(lib(), "@matomezu/favorites:favorite-add-of", { entry: "b3" })).toBe(false)
  const [favorite] = favoritesOf(store)
  expect(favorite?.entry).toBe("b3")
  store.actions.command(lib(), "@matomezu/base:library-entry-open", { entry: favorite?.id ?? "" })
  expect(
    stages().map(st => st.opened !== NOTHING_OPENED && "outermost" in st.opened && st.opened.outermost.id),
  ).toEqual(["b3"])
  store.actions.command("s1", "@matomezu/base:library-open")
  expect(store.actions.command(lib(), "@matomezu/favorites:favorite-remove-of", { entry: "b3" })).toBe(true)
  expect(favoritesOf(store)).toEqual([])
})

test("ゴミ箱の中の物を指す行を開くと、ツリーでその物へ移る。ゴミ箱を空にすると行は消える", () => {
  const { store, folder } = storeWithFolder()
  const lib = () => store.state.getState().window.screens.find(s => s.def === "@matomezu/base:library-screen")?.id ?? ""
  store.actions.perform(ADD, { entry: folder })
  store.actions.perform("@matomezu/base:entry-trash", { entry: folder })
  store.actions.command("s1", "@matomezu/base:library-open")
  const [favorite] = favoritesOf(store)
  expect(store.actions.command(lib(), "@matomezu/base:library-entry-open", { entry: favorite?.id ?? "" })).toBe(true)
  const value = (of: typeof LIBRARY_FOLDER | typeof LIBRARY_PICKED) =>
    pluginValueOf(store.state.getState().pluginValues, lib(), of)
  expect([value(LIBRARY_FOLDER), value(LIBRARY_PICKED)]).toEqual([TRASH_ID, folder])
  expect(store.actions.perform("@matomezu/base:trash-empty", {}).ok).toBe(true)
  expect(favoritesOf(store)).toEqual([])
})

test("書庫に映していないバックヤードの中の物は入れられない", () => {
  const world = yardWorld()
  const add = (entry: string) => performIn(world, ADD, { entry }, undefined, yardCtx(USER))
  expect(add("b1").ok).toBe(false)
  expect(add("p1").ok).toBe(false)
})

test("書庫のシステムフォルダの下に映すバックヤードの中の物は、ブック・ページ・バインダとも入れられ、一覧ではそのフォルダに在る。管理者のブックは入れられない", () => {
  // バックヤード backyard に b1 を置き、それを映すシステムフォルダ shown（印は mark）を書庫ホームに置いた状態
  const yardOf = (backyard: string, mark: string): World => {
    const w = yardWorld()
    const id = backyardIdOf(backyard)
    const { [YARD]: _, ...rest } = w.folders
    const book = testBook("b1", "r1", [drawingPage("p1"), testBinder("bi", "bi", DRAWING, drawingPage("p2"))])
    const library = libraryWith([book])
    const folders: Folders = {
      ...rest,
      ...library.folders,
      [HOME_ID]: { folderRole: "home", id: HOME_ID, lineup: [{ kind: "folder", id: "shown" }] },
      shown: { folderRole: "folder", id: "shown", systemFolder: mark, lineup: [] },
      [id]: { folderRole: "backyard", id, backyard, lineup: [{ kind: "book", id: "b1", workKey: roomKey("r1") }] },
    }
    return { ...w, pages: library.pages, folders }
  }
  const add = (backyard: string, mark: string, entry: string) =>
    performIn(yardOf(backyard, mark), ADD, { entry }, undefined, yardCtx(USER)).ok
  for (const [backyard, mark] of [
    [ORIGINALS.id, "@matomezu/manual:manuals"],
    [PROJECT_INFO.id, PROJECT_INFO_FOLDER.id],
  ] as const)
    for (const entry of ["b1", "p1", "bi", "p2"]) expect(add(backyard, mark, entry)).toBe(true)
  for (const entry of ["b1", "p1"]) expect(add(ADMIN_BOOK.id, WORKROOMS.id, entry)).toBe(false)

  const shown = {
    ...NOTHING_SHOWN,
    backyards: shownBackyardsOf(CORE_CATALOG),
    rows: new Map([[FAVORITES_FOLDER.id, [{ id: "f1", title: NO_ROW_TITLE, entry: "p1" }]]]),
  }
  const w = yardOf(ORIGINALS.id, "@matomezu/manual:manuals")
  const folders: Folders = {
    ...w.folders,
    fav: { folderRole: "folder", id: "fav", systemFolder: FAVORITES_FOLDER.id, lineup: [] },
  }
  const [row] = shownListRowsOf({ pages: w.pages, folders }, FAVORITES_FOLDER.id, NAMING, shown)
  expect(row?.holder).toBe("b1")
  expect(row?.path.map(p => p.id)).toEqual(["shown", "b1"])
})

test("配布元の登録が無くて隠れている原本の中の物を指す行は出さず、登録が戻れば同じ順で出る。読めない物のフォルダへ移った物の行は残る", () => {
  const yard = backyardIdOf(ORIGINALS.id)
  const book = testBook("b1", "Guide", [drawingPage("p1"), testBinder("bi", "bi", SLIDE, testPage(SLIDE, "p2"))])
  const library = libraryWith([book])
  const readWith = (value: string) =>
    readLibrary(
      CORE_CATALOG,
      Object.values(library.pages),
      [
        ...Object.values(library.folders).filter(f => f.id !== HOME_ID),
        { folderRole: "home", id: HOME_ID, lineup: [] },
        {
          folderRole: "backyard",
          id: yard,
          backyard: ORIGINALS.id,
          lineup: [{ kind: "book", id: "b1", workKey: { subject: MANUAL.id, id: value } }],
        },
      ],
      { window: true },
    )
  const entries = ["p2", "moved", "b1", "bi", "p1"]
  const records = {
    [FAVORITE.id]: Object.fromEntries(
      entries.map((entry, i) => [`f${i}`, { id: `f${i}`, entry, addedAt: `2026-12-22T00:00:0${i}.000Z` }]),
    ),
  }
  const read = readerOf(CORE_CATALOG, sourceOf(records), [FAVORITE.id])
  const rowsWith = (value: string) =>
    shownRowsOf(CORE_CATALOG, read, readWith(value).catalogHidden)
      .get(FAVORITES_FOLDER.id)
      ?.map(r => r.entry)
  expect(readWith(CODEX.id).warnings).toEqual([])
  expect(readWith(CODEX.id).library.folders.b1).toBeDefined()
  expect(rowsWith(CODEX.id)).toEqual(entries)
  expect(readWith("gone:guide").library.folders.b1).toBeUndefined()
  expect([...readWith("gone:guide").catalogHidden].sort()).toEqual(["b1", "bi", "bi-bg", "p1", "p2"])
  expect(rowsWith("gone:guide")).toEqual(["moved"])
})

test("書庫に無い物（読めない物のフォルダへ移った物）を指す行を開くと、読めない物のフォルダへ移る", () => {
  const { store } = storeWithFolder()
  const lib = () => store.state.getState().window.screens.find(s => s.def === "@matomezu/base:library-screen")?.id ?? ""
  store.actions.perform(ADD, { entry: "b3" })
  const home = store.state.getState().folders[HOME_ID]!
  // 書庫の表から b3 を除く（読めない物のフォルダへ移ったときと同じく、書庫に無い）
  const folders = store.state.getState().folders
  const writable = store.state as unknown as { setState(part: { folders: Folders }): void }
  writable.setState({
    folders: Object.fromEntries(
      Object.entries({ ...folders, [HOME_ID]: { ...home, lineup: home.lineup.filter(r => r.id !== "b3") } }).filter(
        ([id]) => id !== "b3",
      ),
    ) as Folders,
  })
  store.actions.command("s1", "@matomezu/base:library-open")
  const byEntry = (entry: string) => favoritesOf(store).find(f => f.entry === entry)?.id ?? ""
  expect(store.actions.command(lib(), "@matomezu/base:library-entry-open", { entry: byEntry("b3") })).toBe(true)
  expect(pluginValueOf(store.state.getState().pluginValues, lib(), LIBRARY_FOLDER)).toBe(UNREADABLE_ID)
})

test("お気に入りのフォルダの行で Delete を押すと、お気に入りから外れる（元の物は残る）", () => {
  const { store } = storeWithFolder()
  store.actions.perform(ADD, { entry: "b2" })
  store.actions.command("s1", "@matomezu/base:library-open")
  const lib = store.state.getState().window.screens.find(s => s.def === "@matomezu/base:library-screen")?.id ?? ""
  const [favorite] = favoritesOf(store)
  expect(store.actions.command(lib, "@matomezu/base:library-entry-trash", { entry: favorite?.id ?? "" })).toBe(true)
  expect(favoritesOf(store)).toEqual([])
  expect(store.state.getState().folders.b2).toBeDefined()
})
