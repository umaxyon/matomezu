// お気に入り: favorite-add・favorite-remove（入れられる物・重ねて入れない・利用者だけ）と、指す物が完全に消えると同じ書き込みで消えること（boundEntry）、
// お気に入りのフォルダに映す行（入れた順・実のエントリを指す・ゴミ箱の中は薄い）
import { expect, test } from "bun:test"
import { USER } from "../../../web/src/core/actor"
import { type Folders, HOME_ID, TRASH_ID, UNREADABLE_ID } from "../../../web/src/core/folders"
import { performIn } from "../../../web/src/core/perform-world"
import { readerOf, sourceOf } from "../../../web/src/core/record-source"
import { NOTHING_OPENED } from "../../../web/src/core/stage"
import { childrenOf } from "../../../web/src/plugins/base/library/library-rows"
import { shownListRowsOf } from "../../../web/src/plugins/base/library/shown-list-rows"
import { NOT_TITLED, shownRowsOf } from "../../../web/src/plugins/base/library/shown-row-defs"
import { NOTHING_SHOWN } from "../../../web/src/plugins/base/library/shown-rows"
import { LIBRARY_FOLDER, LIBRARY_LISTED, LIBRARY_PICKED } from "../../../web/src/plugins/base/library/state"
import { shownFolderOf } from "../../../web/src/plugins/base/library/tree"
import { FAVORITES_FOLDER } from "../../../web/src/plugins/favorites"
import { FAVORITE } from "../../../web/src/plugins/favorites/favorite"
import { pluginValueOf } from "../../../web/src/store/plugin-state"
import { yardCtx, yardWorld } from "../../backyard"
import { NAMING, newStore, settleIn } from "../../support"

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
  const rows = shownRowsOf(store.catalog.core, read, NOT_TITLED).get(FAVORITES_FOLDER.id) ?? []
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

test("バックヤードの中の物は入れられない", () => {
  const world = yardWorld()
  const add = (entry: string) => performIn(world, ADD, { entry }, undefined, yardCtx(USER))
  expect(add("b1").ok).toBe(false)
  expect(add("p1").ok).toBe(false)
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

test("映す行の一覧の行は、指す物の id・名前・置き場所で、ゴミ箱の中は薄く、書庫に無い物は読めない物のフォルダが持つ", () => {
  const { store, perform, folder } = storeWithFolder()
  const made = perform("@matomezu/base:book-create", { title: "中のブック", into: folder })
  if (!made.ok) throw new Error("no book")
  const inner = (made.result as { book: string }).book
  perform(ADD, { entry: inner })
  perform(ADD, { entry: folder })
  perform(ADD, { entry: "b3" })
  perform("@matomezu/base:entry-trash", { entry: folder })
  const s = store.state.getState()
  const read = readerOf(store.catalog.core, sourceOf(s.records), [FAVORITE.id])
  const rows = shownRowsOf(store.catalog.core, read, NOT_TITLED).get(FAVORITES_FOLDER.id) ?? []
  const shown = { ...NOTHING_SHOWN, rows: new Map([[FAVORITES_FOLDER.id, rows]]) }
  // b3 を書庫の表から除く（読めない物のフォルダへ移ったときと同じく、書庫に無い）
  const home = s.folders[HOME_ID]!
  const folders = Object.fromEntries(
    Object.entries({ ...s.folders, [HOME_ID]: { ...home, lineup: home.lineup.filter(r => r.id !== "b3") } }).filter(
      ([id]) => id !== "b3",
    ),
  ) as Folders
  const listed = shownListRowsOf({ pages: s.pages, folders }, FAVORITES_FOLDER.id, NAMING, shown)
  expect(listed.map(r => [r.id, r.kind, r.path.map(f => f.id), r.away === true, r.readable, r.holder])).toEqual([
    [inner, "book", [TRASH_ID, folder], true, true, folder],
    [folder, "folder", [TRASH_ID], true, true, TRASH_ID],
    ["b3", "shownRow", [], true, false, UNREADABLE_ID],
  ])
  expect(listed.map(r => r.shownRow)).toEqual(rows.map(r => r.id))
})

test("お気に入りの一覧を出したまま（LIBRARY_LISTED）でも、フォルダを指す行を開くと、一覧をやめてそのフォルダの中身を出す。フォルダの木で移るだけなら出したまま", () => {
  const { store, folder } = storeWithFolder()
  const lib = () => store.state.getState().window.screens.find(s => s.def === "@matomezu/base:library-screen")?.id ?? ""
  store.actions.perform(ADD, { entry: folder })
  store.actions.perform(ADD, { entry: "b3" })
  store.actions.command("s1", "@matomezu/base:library-open")
  const s = store.state.getState()
  const mark = Object.values(s.folders).find(f => "systemFolder" in f && f.systemFolder === FAVORITES_FOLDER.id)!.id
  // 出したままにしているシステムフォルダ（値が無ければ undefined）
  const listed = () => pluginValueOf(store.state.getState().pluginValues, lib(), LIBRARY_LISTED)
  const contents = () => {
    const now = store.state.getState()
    return shownFolderOf(
      now.folders,
      pluginValueOf(now.pluginValues, lib(), LIBRARY_FOLDER) ?? HOME_ID,
      listed(),
      NOTHING_SHOWN,
    )
  }
  store.setPluginState(LIBRARY_FOLDER.id, lib(), HOME_ID)
  store.setPluginState(LIBRARY_LISTED.id, lib(), mark)
  expect(contents()).toBe(mark)
  // ゴミ箱の中の物を指す行を開いて、フォルダの木でその物へ移るだけなら、一覧は出したまま
  store.actions.perform("@matomezu/base:entry-trash", { entry: "b3" })
  const trashed = favoritesOf(store).find(f => f.entry === "b3")!.id
  store.actions.command(lib(), "@matomezu/base:library-entry-open", { entry: trashed })
  expect([pluginValueOf(store.state.getState().pluginValues, lib(), LIBRARY_FOLDER), contents()]).toEqual([
    TRASH_ID,
    mark,
  ])
  // フォルダを開くと、一覧をやめてそのフォルダの中身
  store.actions.command(lib(), "@matomezu/base:library-entry-open", { entry: folder })
  expect([listed(), contents()]).toEqual([undefined, folder])
})

test("出したままにしたシステムフォルダが無くなれば、開いているフォルダの中身を出す", () => {
  const { store } = storeWithFolder()
  const { folders } = store.state.getState()
  expect(shownFolderOf(folders, HOME_ID, "no-such-folder", NOTHING_SHOWN)).toBe(HOME_ID)
})
