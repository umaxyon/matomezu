// スクラップトレイ（物を置かせないシステムフォルダ）が名乗る、書庫の下に映す行（shownRows。レコードから組む）: ツリーと書庫の検索に、スクラップを、指すページの名前で、
// 切り抜いた新しい順に並べる。行を開くとスクラップルック（scrap-look-open）を、Delete で消す確かめ（scrap-remove-ask）を、呼んだ書庫のスクリーンに開く
import { expect, test } from "bun:test"
import type { CommandId } from "../../../web/src/core/catalog"
import { withSystemFolders } from "../../../web/src/core/entries"
import { type Folders, HOME_ID } from "../../../web/src/core/folders"
import { BUILTIN } from "../../../web/src/plugins"
import { SHOWN_ROWS_COMMANDS_CHECK } from "../../../web/src/plugins/base/library/folder-view"
import { rowsIn } from "../../../web/src/plugins/base/library/library-rows"
import { foundRowsOf } from "../../../web/src/plugins/base/library/search"
import { SHOWN_ROWS_CHECK, shownRowsIn } from "../../../web/src/plugins/base/library/shown-row-defs"
import { libraryShownOf } from "../../../web/src/plugins/base/library/shown-rows"
import { NOT_UNFOLDABLE, treeRowsOf } from "../../../web/src/plugins/base/library/tree"
import { SCRAP, SCRAP_TRAY } from "../../../web/src/plugins/base/scrap/scrap"
import { BUILTIN_UI } from "../../../web/src/plugins/ui"
import { isEnabled } from "../../../web/src/store/commands"
import { worldOf } from "../../../web/src/store/world"
import { assembleUi } from "../../../web/src/ui/plugin"
import { CORE_CATALOG, NAMING, newStore, sequence } from "../../support"

const CUT = "@matomezu/base:scrap-cut"
const AREA = { x: 10, y: 20, w: 400, h: 200 }

// 書庫ホームにシステムフォルダを足し、ページ p1 と b2-p1 からスクラップを 1 つずつ（p1 が先、b2-p1 が後）切り抜いた書庫
function setup() {
  const times = ["2026-12-06T01:00:00.000Z", "2026-12-06T02:00:00.000Z"]
  let at = 0
  const store = newStore({ now: () => times[Math.min(at, times.length - 1)]! })
  const { state, actions } = store
  const filled = withSystemFolders(worldOf(state.getState()), CORE_CATALOG, sequence("sf"))
  if (!filled) throw new Error("no home")
  // 常駐が整えた書庫と同じに、システムフォルダを持たせる（テストの書庫には無い）
  const writable = state as unknown as { setState(part: { folders: Folders }): void }
  writable.setState({ folders: filled.next.folders })
  const tray = Object.values(state.getState().folders).find(
    f => "systemFolder" in f && f.systemFolder === SCRAP_TRAY.id,
  )!.id
  const perform = actions.perform as (id: string, args: unknown) => { ok: boolean; result?: unknown }
  expect(perform(CUT, { page: "p1", area: AREA, scale: 0.5 }).ok).toBe(true)
  at = 1
  expect(perform(CUT, { page: "b2-p1", area: AREA, scale: 0.5 }).ok).toBe(true)
  const center = state.getState().window.screens.find(s => s.stages === undefined)?.id as string
  actions.makeScreenCurrent(center)
  const run = (id: string, args: unknown) =>
    (actions.command as (at: string, id: string, args: unknown) => boolean)(center, `@matomezu/base:${id}`, args)
  const shown = () => {
    const s = state.getState()
    return libraryShownOf(CORE_CATALOG, [], shownRowsIn(CORE_CATALOG, s, NAMING))
  }
  return { store, tray, run, shown, center }
}

test("スクラップトレイの下に、スクラップを切り抜いた新しい順に、指すページの「ブック名 › ページ名」で並べる（中身の無い行で、開いても中へ入らない）", () => {
  const { store, tray, shown } = setup()
  const s = store.state.getState()
  const rows = rowsIn(s, tray, NAMING, shown())
  expect(rows.map(r => r.kind)).toEqual(["shownRow", "shownRow"])
  const pageTitle = (id: string) => s.pages[id]?.title ?? ""
  expect(rows[0]!.title.endsWith(pageTitle("b2-p1"))).toBe(true)
  expect(rows[1]!.title.endsWith(pageTitle("p1"))).toBe(true)
  expect(rows[0]!.title).toContain(" › ")
  // ツリーでスクラップトレイの中を出すと、その下に並ぶ
  const tree = treeRowsOf(s.folders, [HOME_ID, tray], false, shown())
  const under = tree.filter(r => r.holder === tray)
  expect(under.map(r => [r.id, r.holds, r.unfolded])).toEqual(rows.map(r => [r.id, false, NOT_UNFOLDABLE]))
})

test("書庫の検索は、スクラップの行を名前で見つけ、スクラップトレイを持つ所として示す", () => {
  const { store, tray, shown } = setup()
  const s = store.state.getState()
  const [newest] = rowsIn(s, tray, NAMING, shown())
  const found = foundRowsOf(s, newest!.title, NAMING, shown()).filter(r => r.kind === "shownRow")
  expect(found.map(r => [r.id, r.holder])).toEqual([[newest!.id, tray]])
})

test("スクラップの行を開くと、置く先のステージが無ければ書庫のスクリーンに見るだけのスクラップルックを開き、Delete で消す確かめを開く", () => {
  const { store, tray, run, shown, center } = setup()
  const [newest] = rowsIn(store.state.getState(), tray, NAMING, shown())
  const record = newest!.id
  run("library-entry-open", { entry: record })
  expect(store.state.getState().dialog).toMatchObject({
    id: "@matomezu/base:scrap-look",
    args: { record, places: false },
  })
  // Delete（ゴミ箱に入れる）は、名乗った消すコマンドを今押せるので受ける
  const enabled = (id: string) =>
    isEnabled(store, store.state.getState(), center, `@matomezu/base:${id}` as CommandId, { entry: record })
  expect(enabled("library-entry-trash")).toBe(true)
  run("library-entry-trash", { entry: record })
  expect(store.state.getState().dialog).toMatchObject({ id: "@matomezu/base:scrap-remove", args: { record } })
})

test("shownRows を名乗れるのは、物を置かせないシステムフォルダ（でなければ E099）で、読む種類が機能台帳に在る物（無ければ E144）だけ", () => {
  expect(SHOWN_ROWS_CHECK(CORE_CATALOG).map(p => p.code)).toEqual([])
  const named = (reads?: string) => ({ ...(reads ? { reads } : {}), rowsOf: () => [], open: "o" })
  const systemFolders = new Map([
    ["t:holds", { id: "t:holds", shownRows: named(SCRAP.id) }],
    ["t:unknown", { id: "t:unknown", holdsNothing: true, shownRows: named("t:none") }],
    ["t:fine", { id: "t:fine", holdsNothing: true, shownRows: named(SCRAP.id) }],
    // レコードを読まない（機能台帳から組む）行
    ["t:catalog", { id: "t:catalog", holdsNothing: true, shownRows: named() }],
  ])
  const catalog = { ...CORE_CATALOG, systemFolders } as unknown as typeof CORE_CATALOG
  expect(SHOWN_ROWS_CHECK(catalog).map(p => [p.code, p.params])).toEqual([
    ["E099", { id: "t:holds" }],
    ["E144", { id: "t:unknown", subject: "t:none" }],
  ])
})

test("shownRows が名指す開く・消すコマンドは、名乗ったプラグインのスクリーンから呼ぶコマンド（でなければ E145）で、開くコマンドはビジターに見せる物（でなければ E146）。名指さなければ確かめない", () => {
  expect(SHOWN_ROWS_COMMANDS_CHECK(BUILTIN, assembleUi(BUILTIN_UI)).map(p => p.code)).toEqual([])
  const named = (open?: string, remove?: string) => ({
    id: "t:f",
    holdsNothing: true,
    shownRows: { reads: SCRAP.id, rowsOf: () => [], ...(open ? { open } : {}), ...(remove ? { remove } : {}) },
  })
  const plugin = (folder: ReturnType<typeof named>) => ({
    id: "t",
    commands: [
      { id: "t:look", from: "screen", shownToVisitors: true },
      { id: "t:hidden", from: "screen" },
      { id: "t:stage", from: "stage", shownToVisitors: true },
      { id: "t:both", from: "stage", shownToVisitors: true, onScreen: {} },
    ],
    systemFolders: [folder],
  })
  const check = (folder: ReturnType<typeof named>) =>
    SHOWN_ROWS_COMMANDS_CHECK([plugin(folder)] as never, assembleUi(BUILTIN_UI)).map(p => [p.code, p.params])
  expect(check(named("t:look", "t:hidden"))).toEqual([])
  // スクリーンで呼ばれたときの定義（onScreen）を持つステージのコマンドも、スクリーンから呼ぶコマンドとして数える
  expect(check(named("t:both"))).toEqual([])
  expect(check(named("t:stage", "t:gone"))).toEqual([
    ["E145", { id: "t:f", command: "t:stage" }],
    ["E145", { id: "t:f", command: "t:gone" }],
  ])
  expect(check(named("t:hidden"))).toEqual([["E146", { id: "t:f", command: "t:hidden" }]])
  expect(check(named())).toEqual([])
})
