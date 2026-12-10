// お気に入り: favorite-add・favorite-remove（入れられる物・重ねて入れない・利用者だけ）と、指す物が完全に消えると同じ書き込みで消えること（boundEntry）、
// お気に入りのフォルダに映す行（入れた順・実のエントリを指す・ゴミ箱の中は薄い）
import { expect, test } from "bun:test"
import { VISITOR } from "../../../web/src/core/actor"
import { HOME_ID, TRASH_ID } from "../../../web/src/core/folders"
import { readerOf, sourceOf } from "../../../web/src/core/record-source"
import { NOTHING_OPENED } from "../../../web/src/core/stage"
import { childrenOf } from "../../../web/src/plugins/base/library/library-rows"
import { NO_SHOWN_ROWS, NOT_TITLED, shownRowsOf } from "../../../web/src/plugins/base/library/shown-row-defs"
import { libraryShownOf, NOTHING_SHOWN } from "../../../web/src/plugins/base/library/shown-rows"
import { LIBRARY_FOLDER, LIBRARY_PICKED } from "../../../web/src/plugins/base/library/state"
import { openedFolderOf } from "../../../web/src/plugins/base/library/tree"
import { FAVORITES_FOLDER } from "../../../web/src/plugins/favorites"
import { FAVORITE } from "../../../web/src/plugins/favorites/favorite"
import { pluginValueOf } from "../../../web/src/store/plugin-state"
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

test("ビジターの窓では、お気に入りのフォルダとスクラップトレイを書庫の画面に出さず、開いても書庫ホーム。利用者の窓では出す", () => {
  const marks = (visitor: boolean) => {
    const store = newStore(visitor ? { actor: VISITOR } : {})
    settleIn(store)
    const s = store.state.getState()
    const shown = libraryShownOf(store.catalog.core, [], NO_SHOWN_ROWS, visitor)
    const home = childrenOf(s.folders, HOME_ID, shown) ?? s.folders[HOME_ID]!.lineup
    const favorites = Object.values(s.folders).find(f => "systemFolder" in f && f.systemFolder === FAVORITES_FOLDER.id)
    return {
      shown: home.map(r => s.folders[r.id]).flatMap(f => (f && "systemFolder" in f ? [f.systemFolder] : [])),
      opened: openedFolderOf(s.folders, favorites?.id ?? "", shown),
      favorites: favorites?.id,
    }
  }
  const user = marks(false)
  expect(user.shown).toContain(FAVORITES_FOLDER.id)
  expect(user.shown).toContain("@matomezu/base:scrap-tray")
  expect(user.opened).toBe(user.favorites ?? "")
  const visitor = marks(true)
  expect(visitor.shown).not.toContain(FAVORITES_FOLDER.id)
  expect(visitor.shown).not.toContain("@matomezu/base:scrap-tray")
  expect(visitor.shown).toContain("@matomezu/base:documents")
  expect(visitor.opened).toBe(HOME_ID)
})
