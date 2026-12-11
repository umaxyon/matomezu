// システムフォルダの下に映すバックヤード（library/shown-rows.ts と library-rows.ts・tree.ts・open-target.ts・search.ts・drop.ts・screen-reads.ts・open-commands.ts）:
// プロジェクト情報のシステムフォルダの直下に、バックヤード project-info のブックを実の id のまま出し、画面の上ではそのシステムフォルダの下に在るとして道を出す。
// 映したブックとその中の物は開くだけで、名前を変える・写す・ゴミ箱・掴む・中に作るは出さない

import { expect, test } from "bun:test"
import type { CommandId } from "../../../web/src/core/catalog"
import { withSystemFolders } from "../../../web/src/core/entries"
import { namingOf } from "../../../web/src/core/entry-titles"
import { backyardIdOf, HOME_ID } from "../../../web/src/core/folders"
import { systemFolderOf } from "../../../web/src/core/folders-tree"
import { draggable, droppable } from "../../../web/src/plugins/base/library/drop"
import { contentIdsOf, rowsIn } from "../../../web/src/plugins/base/library/library-rows"
import { entryPlaceOf, openTargetOf } from "../../../web/src/plugins/base/library/open-target"
import { foundRowsOf } from "../../../web/src/plugins/base/library/search"
import { NO_SHOWN_ROWS } from "../../../web/src/plugins/base/library/shown-row-defs"
import { libraryShownWithoutDesks, NOTHING_SHOWN } from "../../../web/src/plugins/base/library/shown-rows"
import { pathTo, shownFoldersOf, treeRowsOf } from "../../../web/src/plugins/base/library/tree"
import { PROJECT_INFO_FOLDER } from "../../../web/src/plugins/taskboard/release-notes/project-info"
import { isShown } from "../../../web/src/store/commands"
import { CORE_CATALOG, newStore, sequence } from "../../support"

const PROJECT_INFO = "@matomezu/taskboard:project-info"

// プロジェクトを 1 つ作り、チケットを完了してリリースノートの行を書いた書庫（プロジェクト情報のブックとリリースノートのページができる）
function setup() {
  const store = newStore({ now: () => "2026-12-03T01:00:00.000Z" })
  const { state, actions } = store
  const center = state.getState().window.screens.find(s => s.stages === undefined)?.id as string
  actions.makeScreenCurrent(center)
  // 常駐が書庫を整えたときのように、システムフォルダとプロジェクト情報のバックヤードを足す
  const start = state.getState()
  const filled = withSystemFolders(start, store.catalog.core, sequence("sf"))
  if (!filled) throw new Error("no system folders")
  const yard = backyardIdOf(PROJECT_INFO)
  store.receive(
    {
      pages: Object.values(filled.next.pages),
      folders: [
        ...Object.values(filled.next.folders),
        { folderRole: "backyard", id: yard, backyard: PROJECT_INFO, lineup: [] },
      ],
      settings: start.settings,
    },
    [],
  )
  const perform = actions.perform as (
    id: string,
    args: unknown,
    on?: { record: string },
  ) => {
    ok: boolean
    result?: unknown
  }
  const T = (id: string) => `@matomezu/taskboard:${id}`
  const project = (perform(T("project-add"), { name: "鳥の図鑑" }).result as { project: string }).project
  const ticket = (perform(T("ticket-add"), { project, name: "t", lane: "unsorted" }).result as { ticket: string })
    .ticket
  expect(perform(T("ticket-complete"), {}, { record: ticket }).ok).toBe(true)
  const written = perform(T("release-note-write"), {
    ticket,
    releaseNote: { state: "written", text: "できるようになった" },
  })
  expect(written.ok).toBe(true)
  const book = (written.result as { book: string }).book
  const folders = () => state.getState().folders
  const info = Object.values(folders()).find(f => systemFolderOf(f) === PROJECT_INFO_FOLDER.id)?.id as string
  const page = folders()[book]?.lineup[0]?.id as string
  const shown = (id: string, named?: unknown) =>
    isShown(store, state.getState(), center, `@matomezu/base:${id}` as CommandId, named)
  const other = (
    perform("@matomezu/base:book-create", { into: HOME_ID, title: "外", page: { type: "@matomezu/drawing:drawing" } })
      .result as { book: string }
  ).book
  return { store, center, folders, book, info, page, other, shown, library: () => state.getState() }
}

const SHOWN = libraryShownWithoutDesks(CORE_CATALOG, NO_SHOWN_ROWS)
const NAMING = namingOf(CORE_CATALOG, {})

test("プロジェクト情報のシステムフォルダの直下に、映すバックヤードのブックを実の id のまま出す（映さなければ空）", () => {
  const { library, info, book } = setup()
  expect(rowsIn(library(), info, NAMING, SHOWN)).toMatchObject([{ kind: "book", id: book, title: "鳥の図鑑" }])
  expect(contentIdsOf(library().folders, [], info, SHOWN)).toEqual([book])
  expect(rowsIn(library(), info, NAMING, NOTHING_SHOWN)).toEqual([])
})

test("映したブックは、画面の上ではシステムフォルダの下に在る: パンくず・ツリー・見せているフォルダ・書庫の上の置き場所", () => {
  const { folders, info, book, page } = setup()
  expect(pathTo(folders(), book, SHOWN)).toEqual([HOME_ID, info, book])
  const unfolded = [HOME_ID, info, book]
  const tree = treeRowsOf(folders(), unfolded, false, SHOWN).map(r => [r.id, r.holder])
  expect(tree).toContainEqual([book, info])
  expect(tree).toContainEqual([page, book])
  expect(shownFoldersOf(folders(), book, unfolded, SHOWN)).toEqual([book, HOME_ID, info])
  expect(entryPlaceOf(folders(), book, () => SHOWN)).toEqual({ folder: info, picked: book, path: [HOME_ID, info] })
  // 映さなければ、書庫の上に置き場所は無い
  expect(entryPlaceOf(folders(), book, () => NOTHING_SHOWN)).toBe("none")
  // 開くとブックを窓に出す
  expect(openTargetOf(folders(), { id: book, kind: "book", readable: true }, SHOWN)).toEqual({ to: "book", book })
})

test("書庫の検索は、映したブックとその中も探す", () => {
  const { library, info, book } = setup()
  expect(foundRowsOf(library(), "鳥の図鑑", NAMING, SHOWN)).toMatchObject([{ id: book, holder: info }])
  expect(foundRowsOf(library(), "鳥の図鑑", NAMING, NOTHING_SHOWN)).toEqual([])
})

test("映したブックとその中の物は開くだけ: 掴めず、名前を変える・写す・ゴミ箱・消す・中に作るは出さない。映したブックへは落とせない", () => {
  const { library, folders, book, page, other, shown } = setup()
  for (const id of [book, page]) {
    expect(draggable(folders(), id)).toBe(false)
    for (const command of [
      "library-entry-rename",
      "library-entry-duplicate",
      "library-entry-trash",
      "library-entry-remove",
      "library-book-new",
      "library-page-new",
    ])
      expect([id, command, shown(command, { entry: id, pressed: { x: 0, y: 0 } })]).toEqual([id, command, false])
    expect(shown("library-entry-open", { entry: id })).toBe(true)
  }
  expect(shown("library-page-new", { folder: book, pressed: { x: 0, y: 0 } })).toBe(false)
  // 書庫ホームの直下のブックは掴めるが、映したブックへは落とせない（システムフォルダそのものへは、認可ステップ holds-nothing が断る）
  expect(draggable(folders(), other)).toBe(true)
  expect(droppable(CORE_CATALOG, library(), other, { to: "folder", into: book })).toBe(false)
})

test("AI も、プロジェクト情報のシステムフォルダと映したブックへは、物を動かせず作れない", () => {
  const { store, info, book, other } = setup()
  const perform = store.actions.perform as (id: string, args: unknown) => { ok: boolean }
  const drawing = { type: "@matomezu/drawing:drawing" }
  for (const into of [info, book]) {
    expect([into, perform("@matomezu/base:entry-move", { entry: other, into }).ok]).toEqual([into, false])
    expect([into, perform("@matomezu/base:book-create", { into, title: "入れる", page: drawing }).ok]).toEqual([
      into,
      false,
    ])
  }
  expect(perform("@matomezu/base:folder-create", { into: info, title: "入れる" }).ok).toBe(false)
})
