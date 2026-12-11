// 映す行の一覧（ShownRowsList）: 書庫のエントリを指す映す行の一覧の行（shownListRowsOf）と、一覧を出したままにするシステムフォルダ（LIBRARY_LIST_KEPT）
import { expect, test } from "bun:test"
import { type Folders, HOME_ID, TRASH_ID, UNREADABLE_ID } from "../../../web/src/core/folders"
import { shownListRowsOf } from "../../../web/src/plugins/base/library/shown-list-rows"
import { NOTHING_SHOWN } from "../../../web/src/plugins/base/library/shown-rows"
import { LIBRARY_FOLDER, LIBRARY_LIST_KEPT } from "../../../web/src/plugins/base/library/state"
import { shownFolderOf } from "../../../web/src/plugins/base/library/tree"
import { pluginValueOf } from "../../../web/src/store/plugin-state"
import { NAMING, newStore, settleIn } from "../../support"

const TRAY = "@matomezu/base:scrap-tray"

function storeWithFolder() {
  const store = newStore()
  settleIn(store)
  const { perform } = store.actions
  const made = perform("@matomezu/base:folder-create", { title: "F", into: HOME_ID })
  if (!made.ok) throw new Error("no folder")
  const folder = (made.result as { folder: string }).folder
  const book = perform("@matomezu/base:book-create", { title: "中のブック", into: folder })
  if (!book.ok) throw new Error("no book")
  return { store, perform, folder, inner: (book.result as { book: string }).book }
}

const systemFolderOf = (folders: Folders, mark: string) =>
  Object.values(folders).find(f => "systemFolder" in f && f.systemFolder === mark)?.id ?? ""

test("物を指す映す行の一覧の行は、指す物の id・種類・置き場所で、ゴミ箱の中は薄く、書庫に無い物は読めない物のフォルダが持つ", () => {
  const { store, perform, folder, inner } = storeWithFolder()
  perform("@matomezu/base:entry-trash", { entry: folder })
  const rows = [
    { id: "r1", title: "", entry: inner },
    { id: "r2", title: "", entry: folder },
    { id: "r3", title: "", entry: "b3" },
  ]
  const shown = { ...NOTHING_SHOWN, rows: new Map([[TRAY, rows]]) }
  const s = store.state.getState()
  // b3 を書庫の表から除く（読めない物のフォルダへ移ったときと同じく、書庫に無い）
  const home = s.folders[HOME_ID]!
  const folders = Object.fromEntries(
    Object.entries({ ...s.folders, [HOME_ID]: { ...home, lineup: home.lineup.filter(r => r.id !== "b3") } }).filter(
      ([id]) => id !== "b3",
    ),
  ) as Folders
  const listed = shownListRowsOf({ pages: s.pages, folders }, TRAY, NAMING, shown)
  expect(listed.map(r => [r.id, r.kind, r.path.map(f => f.id), r.away === true, r.readable, r.holder])).toEqual([
    [inner, "book", [TRASH_ID, folder], true, true, folder],
    [folder, "folder", [TRASH_ID], true, true, TRASH_ID],
    ["b3", "shownRow", [], true, false, UNREADABLE_ID],
  ])
  expect(listed.map(r => r.shownRow)).toEqual(["r1", "r2", "r3"])
  expect(listed.map(r => r.arrival)).toEqual([
    { id: inner, holder: folder, holds: true },
    { id: folder, holder: TRASH_ID, holds: true },
    { id: UNREADABLE_ID, holder: UNREADABLE_ID, holds: true },
  ])
})

test("一覧を出したまま（LIBRARY_LIST_KEPT）なら中身の一覧にそのシステムフォルダを出し、フォルダを開くと一覧をやめてその中身を出す", () => {
  const { store, folder } = storeWithFolder()
  store.actions.command("s1", "@matomezu/base:library-open")
  const lib = () => store.state.getState().window.screens.find(s => s.def === "@matomezu/base:library-screen")?.id ?? ""
  const tray = systemFolderOf(store.state.getState().folders, TRAY)
  const kept = () => pluginValueOf(store.state.getState().pluginValues, lib(), LIBRARY_LIST_KEPT)
  const contents = () => {
    const now = store.state.getState()
    return shownFolderOf(
      now.folders,
      pluginValueOf(now.pluginValues, lib(), LIBRARY_FOLDER) ?? HOME_ID,
      kept(),
      NOTHING_SHOWN,
    )
  }
  store.setPluginState(LIBRARY_FOLDER.id, lib(), HOME_ID)
  store.setPluginState(LIBRARY_LIST_KEPT.id, lib(), tray)
  expect(contents()).toBe(tray)
  // フォルダを開くと、一覧をやめてその中身
  store.actions.command(lib(), "@matomezu/base:library-entry-open", { entry: folder })
  expect([kept(), contents()]).toEqual([undefined, folder])
})

test("出したままにしたシステムフォルダが無くなれば、開いているフォルダの中身を出す", () => {
  const { folders } = newStore().state.getState()
  expect(shownFolderOf(folders, HOME_ID, "no-such-folder", NOTHING_SHOWN)).toBe(HOME_ID)
})
