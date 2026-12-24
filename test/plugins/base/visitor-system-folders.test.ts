// ビジターの窓のシステムフォルダ: 映す行がビジターに見せない種類を読むシステムフォルダ（スクラップトレイ・お気に入り）は、
// 書庫の画面（書庫ホームの直下・開いているフォルダ）にも、書庫の検索にも出さない。ゴミ箱の行も出さない。利用者の窓では出す
import { expect, test } from "bun:test"
import { VISITOR } from "../../../web/src/core/actor"
import { HOME_ID, TRASH_ID, UNREADABLE_ID } from "../../../web/src/core/folders"
import { childrenOf } from "../../../web/src/plugins/base/library/library-rows"
import { foundRowsOf } from "../../../web/src/plugins/base/library/search"
import { NO_SHOWN_ROWS } from "../../../web/src/plugins/base/library/shown-row-defs"
import { libraryShownFrom, libraryShownWithoutDesks } from "../../../web/src/plugins/base/library/shown-rows"
import { openedFolderOf, topRowsOf, treeRowsOf } from "../../../web/src/plugins/base/library/tree"
import { worldOf } from "../../../web/src/store/world"
import { CORE_CATALOG, NAMING, newStore, settleIn } from "../../support"

const SCRAP_TRAY = "@matomezu/base:scrap-tray"
const FAVORITES = "@matomezu/favorites:favorites"

function seen(visitor: boolean) {
  const store = newStore(visitor ? { actor: VISITOR } : {})
  settleIn(store)
  const s = store.state.getState()
  const catalog = store.catalog.core
  const shown = libraryShownFrom(catalog, [], NO_SHOWN_ROWS, visitor)
  const markOf = (id: string) => {
    const f = s.folders[id]
    return f && "systemFolder" in f ? f.systemFolder : undefined
  }
  const home = childrenOf(s.folders, HOME_ID, shown) ?? s.folders[HOME_ID]!.lineup
  const tray = Object.values(s.folders).find(f => markOf(f.id) === SCRAP_TRAY)!.id
  const found = (word: string) =>
    foundRowsOf(worldOf(s), word, NAMING, libraryShownWithoutDesks(catalog, NO_SHOWN_ROWS, visitor)).map(r =>
      markOf(r.id),
    )
  return {
    home: home.map(r => markOf(r.id)).filter(m => m !== undefined),
    opened: openedFolderOf(s.folders, tray, shown) === tray,
    found: [...found("scrap"), ...found("favorites")],
  }
}

test("ビジターの窓では、スクラップトレイとお気に入りのフォルダを書庫ホームの直下に並べず、開いても書庫ホーム、検索にも出さない", () => {
  const user = seen(false)
  expect(user.home).toEqual(expect.arrayContaining([SCRAP_TRAY, FAVORITES, "@matomezu/base:documents"]))
  expect(user.opened).toBe(true)
  expect(user.found).toEqual(expect.arrayContaining([SCRAP_TRAY, FAVORITES]))
  const visitor = seen(true)
  expect(visitor.home).toContain("@matomezu/base:documents")
  expect(visitor.home).not.toContain(SCRAP_TRAY)
  expect(visitor.home).not.toContain(FAVORITES)
  expect(visitor.opened).toBe(false)
  expect(visitor.found).not.toContain(SCRAP_TRAY)
  expect(visitor.found).not.toContain(FAVORITES)
})

test("ビジターの窓のツリーには、ゴミ箱の行を出さない（描く行も、キーで移る行も）。ゴミ箱を開いていた値なら、書庫ホームを開く", () => {
  const { [TRASH_ID]: _, ...folders } = newStore().state.getState().folders // 常駐は、ビジターの窓にゴミ箱の行を渡さない
  const shown = (visitor: boolean) => libraryShownWithoutDesks(CORE_CATALOG, NO_SHOWN_ROWS, visitor)
  const ids = (visitor: boolean) => topRowsOf(true, shown(visitor)).map(r => r.id)
  expect(ids(true)).toEqual([HOME_ID, UNREADABLE_ID])
  expect(ids(false)).toEqual([HOME_ID, TRASH_ID, UNREADABLE_ID])
  expect(treeRowsOf(folders, [], false, shown(true)).map(r => r.id)).toEqual([HOME_ID])
  expect(openedFolderOf(folders, TRASH_ID, shown(true))).toBe(HOME_ID)
})
