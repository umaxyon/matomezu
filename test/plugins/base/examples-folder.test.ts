// サンプルのフォルダ（base/examples/examples-folder.ts）: 書庫のツリーと書庫の検索に、作例を名乗ったページのタイプごとの行と、その下に作例の行を並べる（shownRows。機能台帳から組む）。
// タイプの行はツリーで開けるが中へは入らず、行を開くと選ぶ（開くコマンドを名乗らない）
import { expect, test } from "bun:test"
import { withSystemFolders } from "../../../web/src/core/entries"
import { type Folders, HOME_ID } from "../../../web/src/core/folders"
import { defineMessages } from "../../../web/src/core/i18n/messages"
import { openedEntry, shownPageId } from "../../../web/src/core/stage"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { EXAMPLE_COPY_OPEN, EXAMPLES_FOLDER } from "../../../web/src/plugins/base/examples"
import { typeOfRow } from "../../../web/src/plugins/base/examples/examples-folder"
import { rowsIn } from "../../../web/src/plugins/base/library/library-rows"
import { LIBRARY_SCREEN } from "../../../web/src/plugins/base/library/screen"
import { foundRowsOf } from "../../../web/src/plugins/base/library/search"
import { shownRowsIn } from "../../../web/src/plugins/base/library/shown-row-defs"
import { libraryShownFrom } from "../../../web/src/plugins/base/library/shown-rows"
import {
  LIBRARY_FOLDER,
  LIBRARY_LIST_KEPT,
  LIBRARY_PICKED,
  LIBRARY_QUERY,
} from "../../../web/src/plugins/base/library/state"
import { arrivedAt, NOT_UNFOLDABLE, treeRowsOf } from "../../../web/src/plugins/base/library/tree"
import { isEnabled, isShown } from "../../../web/src/store/commands"
import { createMatomezu } from "../../../web/src/store/create"
import { pluginKit } from "../../../web/src/store/kit"
import { pluginValueOf } from "../../../web/src/store/plugin-state"
import { worldOf } from "../../../web/src/store/world"
import { CORE_CATALOG, NAMING, newStore, sequence } from "../../support"

const FLOWCHART = "@matomezu/flowchart:flowchart"
// フローチャートのタイプの行（サンプルのフォルダの id とタイプの id。作例の id と重ならない）
const FLOWCHART_ROW = `${EXAMPLES_FOLDER.id}/${FLOWCHART}`
const BRANCH = "@matomezu/flowchart:branch"
const THREE_POINTS = "@matomezu/slide-page:three-points"

function setup() {
  const store = newStore()
  const { state } = store
  const filled = withSystemFolders(worldOf(state.getState()), CORE_CATALOG, sequence("sf"))
  if (!filled) throw new Error("no home")
  const writable = state as unknown as { setState(part: { folders: Folders }): void }
  writable.setState({ folders: filled.next.folders })
  const folder = Object.values(state.getState().folders).find(
    f => "systemFolder" in f && f.systemFolder === EXAMPLES_FOLDER.id,
  )!.id
  const shown = () => libraryShownFrom(CORE_CATALOG, [], shownRowsIn(CORE_CATALOG, state.getState(), NAMING))
  return { store, folder, shown }
}

test("サンプルのフォルダの下に、作例を名乗ったタイプの行（子の行を持つ）を並べ、ツリーで開くとその下に作例の行が並ぶ", () => {
  const { store, folder, shown } = setup()
  const s = store.state.getState()
  const rows = rowsIn(s, folder, NAMING, shown())
  const flowchart = rows.find(r => r.id === FLOWCHART_ROW)!
  // タイプの行の id からタイプを引ける。作例の行はタイプの行でない
  expect([typeOfRow(FLOWCHART_ROW), typeOfRow(BRANCH)]).toEqual([FLOWCHART, undefined])
  expect(flowchart).toMatchObject({ kind: "shownRow", childRows: true })
  expect(rowsIn(s, FLOWCHART_ROW, NAMING, shown()).map(r => [r.id, r.type])).toContainEqual([BRANCH, FLOWCHART])
  // タイプの行は中へ入らない（holds は false）が、ツリーで開ける。作例の行は開けず、選ぶとサンプルのフォルダを開いたまま選ぶ（持つ所はサンプルのフォルダ）
  const tree = treeRowsOf(s.folders, [HOME_ID, folder, FLOWCHART_ROW], false, shown())
  expect(tree.find(r => r.id === FLOWCHART_ROW)).toMatchObject({ holder: folder, holds: false, unfolded: true })
  expect(tree.find(r => r.id === BRANCH)).toMatchObject({ holder: folder, unfolded: NOT_UNFOLDABLE })
})

test("書庫の検索は、作例の行を名前で見つけ、置き場所にタイプの行の名前を出し、持つ所はサンプルのフォルダ", () => {
  const { store, shown, folder } = setup()
  const s = store.state.getState()
  const branchTitle = rowsIn(s, FLOWCHART_ROW, NAMING, shown()).find(r => r.id === BRANCH)!.title
  const found = foundRowsOf(s, branchTitle, NAMING, shown()).filter(r => r.id === BRANCH)
  expect(found.map(r => r.holder)).toEqual([folder])
  expect(found[0]!.place.at(-1)).toBe(rowsIn(s, folder, NAMING, shown()).find(r => r.id === FLOWCHART_ROW)!.title)
})

test("作例の行を開くと、その行を選ぶ（開くコマンドを名乗らないので、中身の代わりに出すビューが選んだ行を読む）", () => {
  const { store, folder } = setup()
  const { state, actions } = store
  // ステージを分けると、書庫のスクリーンが開く
  actions.command("s1", "@matomezu/base:stage-split")
  const library = state.getState().window.screens.find(s => s.def === LIBRARY_SCREEN.id)!.id
  const run = actions.command as (at: string, id: string, args: unknown) => boolean
  // 検索も出したままの一覧もやめる
  store.setPluginState(LIBRARY_QUERY.id, library, "分岐")
  store.setPluginState(LIBRARY_LIST_KEPT.id, library, folder)
  run(library, "@matomezu/base:library-entry-open", { entry: BRANCH })
  const value = (of: typeof LIBRARY_FOLDER | typeof LIBRARY_PICKED | typeof LIBRARY_QUERY | typeof LIBRARY_LIST_KEPT) =>
    pluginValueOf(state.getState().pluginValues, library, of)
  expect(value(LIBRARY_PICKED)).toBe(BRANCH)
  expect(value(LIBRARY_FOLDER)).toBe(folder)
  expect(value(LIBRARY_QUERY)).toBeUndefined()
  expect(value(LIBRARY_LIST_KEPT)).toBeUndefined()
})

test("書庫のスクリーンで作例を写すと、今日の日付フォルダにページができて、書庫を離れてそのページを開く", () => {
  const { store } = setup()
  const { state, actions } = store
  actions.command("s1", "@matomezu/base:stage-split")
  const library = state.getState().window.screens.find(s => s.def === LIBRARY_SCREEN.id)!.id
  const run = actions.command as (at: string, id: string, args: unknown) => boolean
  expect(run(library, EXAMPLE_COPY_OPEN.id, { example: BRANCH })).toBe(true)
  expect(Object.values(state.getState().pages).filter(p => p.title === "分岐")).toHaveLength(1)
  expect(state.getState().window.screens.some(s => s.def === LIBRARY_SCREEN.id)).toBe(false)
})

test("スライドの作例を写すと、新しいバインダの 1 枚目になり、そのバインダのページを開く", () => {
  const { store } = setup()
  const { state, actions } = store
  const run = actions.command as (at: string, id: string, args: unknown) => boolean
  expect(run("c1", EXAMPLE_COPY_OPEN.id, { example: THREE_POINTS })).toBe(true)
  const made = Object.values(state.getState().pages).find(p => p.type === "@matomezu/slide-page:slide")!
  const binder = Object.values(state.getState().folders).find(f => f.folderRole === "binder")!
  const opens = state
    .getState()
    .window.screens.flatMap(c => c.stages?.stages.map(t => [openedEntry(t.opened), shownPageId(t.opened)]) ?? [])
  expect(opens).toContainEqual([{ kind: "binder", id: binder.id }, made.id])
})

test("映す行の子の行へ移ると、それを持つ行もツリーで中を出す。検索の中で開くと、検索をやめてその行を選ぶ", () => {
  const { store, folder, shown } = setup()
  const { state, actions } = store
  const s = state.getState()
  expect(arrivedAt(s.folders, { id: BRANCH, holder: folder, holds: false }, [HOME_ID], shown(), false)).toEqual({
    folder,
    picked: BRANCH,
    unfolded: [HOME_ID, folder, FLOWCHART_ROW],
  })
  actions.command("s1", "@matomezu/base:stage-split")
  const library = state.getState().window.screens.find(x => x.def === LIBRARY_SCREEN.id)!.id
  const value = (of: typeof LIBRARY_QUERY | typeof LIBRARY_PICKED) =>
    pluginValueOf(state.getState().pluginValues, library, of)
  store.setPluginState(LIBRARY_QUERY.id, library, "branch")
  expect(value(LIBRARY_QUERY)).toBe("branch")
  const run = actions.command as (at: string, id: string, args: unknown) => boolean
  run(library, "@matomezu/base:library-entry-open", { entry: BRANCH })
  expect(value(LIBRARY_PICKED)).toBe(BRANCH)
  expect(value(LIBRARY_QUERY)).toBeUndefined()
})

test("作例を写すコマンドは、写せる作例にだけ出し、認可ステップが作例のタイプのページを作るのを止めていれば押せず、行っても断られる", () => {
  const { store } = setup()
  const look = (s: typeof store, example: string) => [
    isShown(s, s.state.getState(), "c1", EXAMPLE_COPY_OPEN.id, { example }),
    isEnabled(s, s.state.getState(), "c1", EXAMPLE_COPY_OPEN.id, { example }),
  ]
  expect(look(store, BRANCH)).toEqual([true, true])
  expect(look(store, "@matomezu/flowchart:none")[0]).toBe(false)
  const kit = pluginKit("@ex/no-pages", defineMessages({ noPages: { en: "No pages", ja: "ページは作らない" } }))
  const stopped = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    partial: true,
    plugins: BUILTIN,
    added: [
      kit.plugin({
        permissions: [
          kit.definePermission({ id: "no-pages", title: "noPages", aiDescription: "", denies: () => true }),
        ],
      }),
    ],
  })
  const settled = withSystemFolders(worldOf(stopped.state.getState()), stopped.catalog.core, sequence("st"))!
  ;(stopped.state as unknown as { setState(part: { folders: Folders }): void }).setState({
    folders: settled.next.folders,
  })
  expect(look(stopped, BRANCH)).toEqual([true, false])
  // 行っても、認可ステップが止める（作るページのタイプは、作例から決まる）
  expect(stopped.actions.perform("@matomezu/base:example-copy", { example: BRANCH })).toMatchObject({
    ok: false,
    reason: "denied",
  })
})
