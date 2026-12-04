// 開いた所の道具の組: ステージはページのタイプが名指す組（スクリーンの組と toolsOn は screen-tools.test.ts）。道具を替えた窓
import { expect, test } from "bun:test"
import type { CoreCatalog } from "../../web/src/core/core-catalog"
import { recentPlainScreen } from "../../web/src/plugins/base/window/recent-plain"
import { CONTROL_CENTER_SCREEN } from "../../web/src/plugins/control-center/control-center"
import { setToolAt, toolSetAt } from "../../web/src/store/tools-at"
import { CORE_CATALOG, newStore } from "../support"

const SET = "@matomezu/base:select-bird"
const BIRD = "@matomezu/base:bird"

// コントロールセンターが、いつも選択と鳥の組を使う機能台帳
function withBoard(catalog: CoreCatalog): CoreCatalog {
  const def = { ...CONTROL_CENTER_SCREEN, tools: SET }
  return { ...catalog, screens: new Map([...catalog.screens, [def.id, def as never]]) }
}

test("ステージはページのタイプの組。無い所は無し。道具を替えると、そのスクリーンだけが覚え、組に無い道具には替えない", () => {
  const store = newStore()
  const catalog = withBoard(CORE_CATALOG)
  const center = recentPlainScreen(store.state.getState().window)!.id
  expect(toolSetAt(CORE_CATALOG, store.state.getState(), "s1")).not.toBeNull()
  expect(toolSetAt(CORE_CATALOG, store.state.getState(), "nowhere")).toBeNull()
  const win = setToolAt(catalog, store.state.getState(), center, BIRD)
  expect(win.screens.find(s => s.id === center)?.tools).toEqual({ [SET]: BIRD })
  expect(setToolAt(catalog, store.state.getState(), center, "@matomezu/tree:edit")).toBe(store.state.getState().window)
})
