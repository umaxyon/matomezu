// 開いた所の道具の組: ステージはページのタイプが、ステージを並べないスクリーンは定義が名指す組（toolsOn が NO_RECORD と答えれば無し）
import { expect, test } from "bun:test"
import { type Actor, VISITOR } from "../../web/src/core/actor"
import type { CoreCatalog } from "../../web/src/core/core-catalog"
import { NO_RECORD } from "../../web/src/core/records"
import { BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { recentPlainScreen } from "../../web/src/plugins/base/window/recent-plain"
import { CONTENT_AREA, CONTROL_CENTER_SCREEN } from "../../web/src/plugins/control-center/control-center"
import { LIBRARY_AREA, PROJECTS_AREA } from "../../web/src/plugins/control-center/slots"
import { setToolAt, toolAt, toolSetAt } from "../../web/src/store/tools-at"
import { CORE_CATALOG, newStore } from "../support"

const SET = "@matomezu/base:select-bird"
const BIRD = "@matomezu/base:bird"

// コントロールセンターが、プロジェクトの表示のときだけ組を使う機能台帳
function withBoard(catalog: CoreCatalog): CoreCatalog {
  const def = {
    ...CONTROL_CENTER_SCREEN,
    tools: SET,
    toolsOn: (read: (d: typeof CONTENT_AREA) => unknown) =>
      (read(CONTENT_AREA) ?? PROJECTS_AREA) === PROJECTS_AREA
        ? { kind: "@matomezu/taskboard:project", id: "p1" }
        : NO_RECORD,
  }
  return { ...catalog, screens: new Map([...catalog.screens, [def.id, def as never]]) }
}

test("開いた所の道具の組と、道具を替えた窓", () => {
  const store = newStore()
  const catalog = withBoard(CORE_CATALOG)
  const center = recentPlainScreen(store.state.getState().window)!.id
  const at = (id: string) => toolSetAt(catalog, store.state.getState(), id)
  // ページを開いたステージは、ページのタイプの組
  expect(at("s1")).not.toBeNull()
  expect(at("s1")).toBe(toolSetAt(CORE_CATALOG, store.state.getState(), "s1"))
  // 名指したスクリーンはその組、名指さないスクリーンと無い所は無し
  expect(at(center)).toBe(SET)
  expect(toolSetAt(CORE_CATALOG, store.state.getState(), center)).toBeNull()
  expect(at("nowhere")).toBeNull()
  // toolsOn が、そのスクリーンの持ち主のプラグイン状態から、今は問うレコードが無いと答える
  store.setPluginState(CONTENT_AREA.id, center, LIBRARY_AREA)
  expect(at(center)).toBeNull()
  store.setPluginState(CONTENT_AREA.id, center, PROJECTS_AREA)
  expect(at(center)).toBe(SET)
  // スクリーンの道具を替えると、そのスクリーンだけが覚える。組に無い道具には替えない
  const win = setToolAt(catalog, store.state.getState(), center, BIRD)
  expect(win.screens.find(s => s.id === center)?.tools).toEqual({ [SET]: BIRD })
  expect(setToolAt(catalog, store.state.getState(), center, "@matomezu/tree:edit")).toBe(store.state.getState().window)
})

test("ステージを並べないスクリーンの今の道具: ビジターの窓では鳥を使えない", () => {
  const store = newStore()
  const catalog = withBoard(CORE_CATALOG)
  const center = recentPlainScreen(store.state.getState().window)!.id
  store.setPluginState(CONTENT_AREA.id, center, PROJECTS_AREA)
  const state = { ...store.state.getState(), window: setToolAt(catalog, store.state.getState(), center, BIRD) }
  const tool = (actor: Actor) => toolAt(catalog, BUILTIN_CONTROL_CENTER, state, center, actor)
  expect(tool(VISITOR)).not.toBe(BIRD)
})
