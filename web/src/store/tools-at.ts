// 開いた所（ステージか、ステージを並べないスクリーン。store/dialogs.ts の openedAt）の道具: 道具の組と、今の道具と、道具を替えた窓。
// ステージはページのタイプが名指す組（core/workspace.ts）、ステージを並べないスクリーンは定義が名指す組（core/tools.ts の screenToolsOf）を使う
import type { Actor } from "../core/actor"
import type { ToolId } from "../core/catalog"
import type { CoreCatalog } from "../core/core-catalog"
import { stateRead } from "../core/def/plugin-state"
import type { ToolPlace } from "../core/def/tool"
import { splitId } from "../core/names"
import { sourceOf } from "../core/record-source"
import { askedOutermostOf, shownPageId } from "../core/stage"
import {
  hasTool,
  NO_TOOLS_ON,
  type ScreenTools,
  screenToolPlace,
  screenToolsOf,
  screenToolUsable,
  shownToolsIn,
  stageToolPlace,
  toolSetOf,
  usableToolIn,
} from "../core/tools"
import { mapBookScreenOfStage, type OpenedScreen, stageIn, stageToolOf, type WindowState } from "../core/window"
import { setTool, toolsOf, usableIn } from "../core/workspace"
import { ownedPluginState, pluginValueOf } from "./plugin-state"
import type { MatomezuState } from "./state"

type ToolState = Pick<MatomezuState, "window" | "pluginValues">

// ステージを並べないスクリーン at（無ければ undefined）
const plainScreen = (win: Pick<WindowState, "screens">, at: string): OpenedScreen | undefined =>
  win.screens.find(s => s.id === at && s.stages === undefined)

// ステージを並べないスクリーン screen で今使う道具（定義の toolsOn には、そのスクリーンの、定義の持ち主のプラグイン状態と、開いたときに渡された値を渡す）
function plainTools(catalog: CoreCatalog, state: ToolState, screen: OpenedScreen): ScreenTools | null {
  const owner = splitId(screen.def).owner ?? ""
  return screenToolsOf(
    catalog,
    screen.def,
    def => stateRead(def, pluginValueOf(state.pluginValues, screen.id, ownedPluginState(owner, def))),
    screen.props,
  )
}

// ステージを並べないスクリーン at の、今使う道具（無い所は null）
export function plainToolsAt(catalog: CoreCatalog, state: ToolState, at: string): ScreenTools | null {
  const screen = plainScreen(state.window, at)
  return screen ? plainTools(catalog, state, screen) : null
}

// 開いた所 at で使う道具の組（道具を使わない所は null）
export function toolSetAt(catalog: CoreCatalog, state: ToolState, at: string): string | null {
  const stage = stageIn(state.window, at)
  if (stage) return toolSetOf(catalog, stage)
  return plainToolsAt(catalog, state, at)?.set ?? null
}

type ToolWorldState = ToolState & Pick<MatomezuState, "books" | "pages" | "folders" | "records">

// 開いた所 at で、行う者 actor が道具を使えるか（ステージは開いている物のページで問う。ステージを並べないスクリーンは、アノテーションが対象のアクションを
// 定義の toolsOn が答えるレコードのアノテーションとして、ほかをコントロールセンター controlCenter で問う: core/tools.ts の screenToolUsable）
export function toolUsableAt(
  catalog: CoreCatalog,
  controlCenter: string,
  state: ToolWorldState,
  at: string,
  actor: Actor,
): (tool: string) => boolean {
  const stage = stageIn(state.window, at)
  if (stage) return usableIn(catalog, stage, state, actor)
  const tools = plainToolsAt(catalog, state, at)
  if (!tools) return () => false
  const source = sourceOf(state.records)
  return tool => screenToolUsable(catalog, tool, tools, controlCenter, state, source, actor)
}

// 開いた所 at で道具を問う所（道具の usable に渡す物と同じ。道具を使わないスクリーンは null）
export function toolPlaceAt(catalog: CoreCatalog, state: ToolWorldState, at: string): ToolPlace | null {
  const stage = stageIn(state.window, at)
  if (stage) {
    return stageToolPlace(askedOutermostOf(state, stage.opened) ?? null, shownPageId(stage.opened))
  }
  const tools = plainToolsAt(catalog, state, at)
  return tools ? screenToolPlace(tools) : null
}

// 開いた所 at の、道具を並べて見せる所に出す道具と、そのうち組が自分で並べた道具の数（道具を使わない所は null。core/tools.ts の shownToolsIn）
export function shownToolsAt(
  catalog: CoreCatalog,
  state: ToolWorldState,
  at: string,
): { tools: readonly ToolId[]; own: number } | null {
  const set = toolSetAt(catalog, state, at)
  const place = toolPlaceAt(catalog, state, at)
  return set && place ? shownToolsIn(catalog, set, place, state, sourceOf(state.records)) : null
}

// 開いた所 at の今の道具（道具を使わない所や、使える道具が無ければ null）
export function toolAt(
  catalog: CoreCatalog,
  controlCenter: string,
  state: ToolWorldState,
  at: string,
  actor: Actor,
): ToolId | null {
  if (stageIn(state.window, at)) return stageToolOf(catalog, state.window, at, state, actor)
  const screen = plainScreen(state.window, at)
  const tools = screen ? plainTools(catalog, state, screen) : null
  if (!screen || !tools) return null
  return usableToolIn(catalog, toolsOf(screen), tools.set, toolUsableAt(catalog, controlCenter, state, at, actor))
}

// 開いた所 at の道具の組の道具を tool に替えた窓（組に無い道具には替えない。ステージは workspace の setTool）
export function setToolAt(catalog: CoreCatalog, state: ToolState, at: string, tool: string): WindowState {
  const win = state.window
  if (stageIn(win, at)) return mapBookScreenOfStage(win, at, s => setTool(catalog, s, at, tool))
  const screen = plainScreen(win, at)
  const set = screen ? plainTools(catalog, state, screen)?.set : undefined
  if (!screen || !set || !hasTool(catalog, set, tool) || toolsOf(screen)[set] === tool) return win
  const next = { ...screen, tools: { ...toolsOf(screen), [set]: tool } }
  return { ...win, screens: win.screens.map(s => (s === screen ? next : s)) }
}

// 開いた所 at から開いたダイアログの中で、行う者 actor が道具を使えるか: 組と道具の定義の usable は開いた所の物で問い（スクリーンの定義は、開いた所を並べるスクリーンの物）、
// 行うアクションは、開いた所のページやレコードでなく、スクリーンから呼ぶコマンドと同じにコントロールセンター controlCenter で問う
// （ダイアログの中の伝言は画面レコードに付き、ページに掛かった編集ロックなどには止められない）
export function dialogToolUsable(
  catalog: CoreCatalog,
  controlCenter: string,
  state: ToolWorldState,
  at: string,
  actor: Actor,
): (tool: string) => boolean {
  const set = toolSetAt(catalog, state, at)
  const screen = screenAt(state.window, at)
  if (!set || !screen) return () => false
  const tools: ScreenTools = { set, on: NO_TOOLS_ON, def: screen.def, props: screen.props }
  const source = sourceOf(state.records)
  return tool => screenToolUsable(catalog, tool, tools, controlCenter, state, source, actor)
}

// 開いた所 at から開いたダイアログの中の今の道具（開いた所が覚えている道具を、dialogToolUsable で問う。使える道具が無ければ null）
export function dialogToolNow(
  catalog: CoreCatalog,
  controlCenter: string,
  state: ToolWorldState,
  at: string,
  actor: Actor,
): ToolId | null {
  const set = toolSetAt(catalog, state, at)
  const screen = screenAt(state.window, at)
  if (!set || !screen) return null
  return usableToolIn(catalog, toolsOf(screen), set, dialogToolUsable(catalog, controlCenter, state, at, actor))
}

// 開いた所 at を並べるスクリーン（ステージならそれを並べるブックスクリーン。無ければ undefined）
const screenAt = (win: WindowState, at: string): OpenedScreen | undefined =>
  win.screens.find(s => s.id === at || s.stages?.stages.some(st => st.id === at))
