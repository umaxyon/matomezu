// 道具（core/def/tool.ts）の組と、今の道具。今の道具は組ごとにスクリーン（core/window.ts の OpenedScreen の tools）が持つので、
// 同じ組を使うステージどうしは、開いているブックやそのタイプが違っても同じ道具になる。道具の組は、ステージではページのタイプが、ステージを並べないスクリーンではスクリーンの定義が名指す。
// 道具の行うアクション（performs）がどれも認可ステップに止められるか、道具の usable が使えない・その所には無いと答える所では、その道具は使えず、組の使える道具を使う（覚えている道具は変えない）。
// その所には無いと答えた道具は、道具を並べて見せる所に出さない（shownToolsIn）

import type { Actor } from "./actor"
import { NO_BOOK } from "./book"
import type { ToolId } from "./catalog"
import { type CoreCatalog, pageType } from "./core-catalog"
import { NO_CONTROL_CENTER } from "./def/action"
import type { PluginStateRead } from "./def/plugin-state"
import { TOOLS_ON_CONTROL_CENTER, type ToolsOn } from "./def/screen-def"
import { TOOL_ABSENT, TOOL_USABLE, type ToolDef, type ToolPlace, type ToolSetDef, type ToolUsability } from "./def/tool"
import { fail } from "./errors"
import type { Library } from "./folders"
import { libraryWithoutHiddenOf } from "./hidden-library"
import { type AskedOutermost, actionQuery, deniedBy, inspect, type Query, refusedToVisitor } from "./inspect"
import type { LibraryAndBooks } from "./library"
import { type RecordSource, readerOf, SOURCE } from "./record-source"
import { NO_RECORD, type Records } from "./records"
import { annotationHolderAsked } from "./refs"
import { NO_PAGE, openedPage, type Stage } from "./stage"

// 組ごとの今の道具（替えたことの無い組は持たず、組の初めの道具を使う）。鍵は組の id、値は道具の id
export type Tools = Readonly<Record<string, string>>

const setOf = (catalog: CoreCatalog, id: string): ToolSetDef => catalog.toolSets.get(id) ?? fail("E114", { id })

// ステージの見え方の tool の、道具が無い（ページのタイプが道具を使わない・使える道具が無い）ときの値
export const NO_TOOL = "none"
export const NO_TOOL_SET = "none" // 道具を使わない所の、道具の組

// 道具の定義
export const toolDef = (catalog: CoreCatalog, id: string): ToolDef => catalog.tools.get(id) ?? fail("E115", { id })

// ステージで使う道具の組の id（ページを開いていないか、開いているページのタイプが道具を使わなければ null）
export function toolSetOf(catalog: CoreCatalog, stage: Pick<Stage, "opened">): string | null {
  const page = openedPage(stage.opened)
  return page === NO_PAGE ? null : (pageType(catalog, page.type).tools ?? null)
}

// ScreenTools の on の、定義が toolsOn を持たないときの値（どのアクションもコントロールセンターで問う）
export const NO_TOOLS_ON = "none"

// ステージを並べないスクリーンの道具: 組 set と、使えるかを問うレコード on と、スクリーンの定義 def と開いたときに渡された値 props
export interface ScreenTools {
  set: string
  on: ToolsOn | typeof NO_TOOLS_ON
  def: string
  props: unknown
}

// ステージを並べないスクリーン（定義 def、開いたときに渡された値 props）で今使う道具（定義が組を名指さないか、toolsOn が NO_RECORD と答えれば null）。
// read は、そのスクリーンの、定義の持ち主のプラグイン状態を読む
export function screenToolsOf(
  catalog: CoreCatalog,
  def: string,
  read: PluginStateRead,
  props: unknown,
): ScreenTools | null {
  const screen = catalog.screens.get(def)
  if (screen?.tools === undefined || screen.stages) return null
  if (!screen.toolsOn) return { set: screen.tools, on: NO_TOOLS_ON, def, props }
  const on = screen.toolsOn(read, props as never)
  if (on === NO_RECORD) return null
  return { set: screen.tools, on: on === TOOLS_ON_CONTROL_CENTER ? NO_TOOLS_ON : on, def, props }
}

// 組の道具（回す順。組の道具があることは台帳アセンブルが確かめるので、表の道具の id として返す）
export const toolsIn = (catalog: CoreCatalog, set: string): readonly ToolId[] =>
  setOf(catalog, set).tools as readonly ToolId[]

// 組の今の道具（組に無い道具を覚えていれば、組の初めの道具）
export function toolIn(catalog: CoreCatalog, tools: Tools, set: string): ToolId {
  const order = toolsIn(catalog, set)
  return order.find(id => id === tools[set]) ?? order[0] ?? fail("E114", { id: set })
}

// 道具を使えるかを決める物: 開けるブック・書庫と、認可ステップが readsSubjects で読むレコード（参加中の AI など）
export type ToolWorld = LibraryAndBooks & { records: Records }

// 道具を、開いている物 on（ブックか、ブックの外のページ。core/stage.ts の askedOutermostOf）のページ page で使えるか: usable が使えると答え、
// 行うアクションが無いか、どれかを認可ステップが止めず、ビジターの窓なら行える（何も開いていなければ、usable の答え）。認可ステップには source のレコードを読ませる。
// 道具が行うのはブック・ページ・アノテーションが対象のアクションなので、コントロールセンターは問わない
export function toolUsable(
  catalog: CoreCatalog,
  tool: string,
  on: AskedOutermost | null,
  page: string | null,
  library: Library,
  source: RecordSource,
  actor: Actor,
): boolean {
  const def = toolDef(catalog, tool)
  if (!pluginUsable(catalog, def, stageToolPlace(on, page ?? NO_PAGE), library, source)) return false
  const performs = def.performs ?? []
  if (!on || performs.length === 0) return true
  const asked = { controlCenter: NO_CONTROL_CENTER, [SOURCE]: source }
  return performs.some(action => {
    const answer = inspect(catalog, actionQuery(catalog, action, on, actor, page ? { page } : undefined), asked)
    return deniedBy(answer) === null && !refusedToVisitor(answer)
  })
}

// 組 set の今の道具: tools が覚えている道具を usable が使えるとしなければ、組の回す順で次の使える道具（どれも使えなければ null）
export function usableToolIn(
  catalog: CoreCatalog,
  tools: Tools,
  set: string,
  usable: (tool: ToolId) => boolean,
): ToolId | null {
  const tool = toolIn(catalog, tools, set)
  if (usable(tool)) return tool
  const next = nextTool(catalog, set, tool, usable)
  return usable(next) ? next : null
}

// 道具を、ステージを並べないスクリーンで使えるか: usable が使えると答え（書庫 library と source を読ませる）、行うアクションが無いか、どれかを認可ステップが止めず、ビジターの窓なら行える。
// アノテーションが対象のアクションは、道具 tools の問うレコード on のアノテーションに行う物として問い（行うときと同じ形: core/refs.ts の annotationHolderAsked）、
// ほかのアクションと、on が NO_TOOLS_ON のときは、スクリーンから呼ぶコマンドと同じにコントロールセンター controlCenter で問う
export function screenToolUsable(
  catalog: CoreCatalog,
  tool: string,
  tools: ScreenTools,
  controlCenter: string,
  library: Library,
  source: RecordSource,
  actor: Actor,
): boolean {
  const def = toolDef(catalog, tool)
  const on = tools.on
  if (!pluginUsable(catalog, def, screenToolPlace(tools), library, source)) return false
  const performs = def.performs ?? []
  return performs.length === 0 || screenActionsUsable(catalog, performs, on, controlCenter, source, actor)
}

// ステージで道具を問う所: 開いている物 on（ブックか、ブックの外のページ）のブックとページ page
export const stageToolPlace = (on: AskedOutermost | null, page: string): ToolPlace => ({
  in: "stage",
  book: on && "book" in on ? on.book.id : NO_BOOK,
  page,
})

// ステージを並べないスクリーンで道具を問う所: スクリーンの定義と渡された値と、定義の toolsOn が答えるレコード
export const screenToolPlace = (tools: ScreenTools): ToolPlace => ({
  in: "screen",
  screen: tools.def,
  props: tools.props,
  record: tools.on === NO_TOOLS_ON ? NO_RECORD : { kind: tools.on.kind, id: tools.on.id },
})

// 道具 def の、問う所 place での usable の答え（usable が無ければ使える）。書庫は隠しページ抜きで、レコードは readsSubjects に書いた種類だけを読ませる
function pluginUsability(
  catalog: CoreCatalog,
  def: ToolDef,
  place: ToolPlace,
  library: Library,
  source: RecordSource,
): ToolUsability {
  if (!def.usable) return TOOL_USABLE
  const read = readerOf(catalog, source, def.readsSubjects?.(catalog) ?? [])
  return def.usable(place, { library: libraryWithoutHiddenOf(library), read, catalog })
}

const pluginUsable = (catalog: CoreCatalog, def: ToolDef, place: ToolPlace, library: Library, source: RecordSource) =>
  pluginUsability(catalog, def, place, library, source) === TOOL_USABLE

// 道具を並べて見せる所（道具の切り替え・右プレスメニュー）に出す、組 set の道具（回す順。usable がその所 place には無いと答えた道具を除く）と、
// そのうち組が自分で並べた道具の数（own。残りは joins で入った道具）
export function shownToolsIn(
  catalog: CoreCatalog,
  set: string,
  place: ToolPlace,
  library: Library,
  source: RecordSource,
): { tools: readonly ToolId[]; own: number } {
  const order = toolsIn(catalog, set)
  const ownCount = catalog.ownTools.get(set) ?? order.length
  const shown = order
    .map((tool, i) => ({ tool, own: i < ownCount }))
    .filter(({ tool }) => pluginUsability(catalog, toolDef(catalog, tool), place, library, source) !== TOOL_ABSENT)
  return { tools: shown.map(s => s.tool), own: shown.filter(s => s.own).length }
}

// アクション performs のどれかを、ステージを並べないスクリーンで行えるか（screenToolUsable の問い方。スクリーンから呼ぶコマンドが、押す前に引数が分からないときも使う）
export function screenActionsUsable(
  catalog: CoreCatalog,
  performs: readonly string[],
  on: ScreenTools["on"],
  controlCenter: string,
  source: RecordSource,
  actor: Actor,
): boolean {
  const asked = { controlCenter, [SOURCE]: source }
  const holder =
    on === NO_TOOLS_ON
      ? undefined
      : annotationHolderAsked(catalog, on.kind, source.byId(on.kind, on.id) ?? NO_RECORD, {}, source)
  return performs.some(action => {
    const onRecord = holder !== undefined && catalog.actions.get(action)?.target === "annotations"
    if (onRecord && holder === "unreadable") return false
    const query: Query =
      onRecord && holder !== "unreadable"
        ? { kind: "action", action, actor, record: holder }
        : actionQuery(catalog, action, undefined, actor)
    const answer = inspect(catalog, query, asked)
    return deniedBy(answer) === null && !refusedToVisitor(answer)
  })
}

// 組の回す順で次の道具（usable が使えないとする道具は飛ばす。どれも使えなければ今の道具）
export function nextTool(
  catalog: CoreCatalog,
  set: string,
  tool: string,
  usable: (tool: ToolId) => boolean = () => true,
): ToolId {
  const order = toolsIn(catalog, set)
  const at = order.indexOf(tool as ToolId)
  for (let i = 1; i <= order.length; i++) {
    const next = order[(at + i) % order.length]
    if (next && usable(next)) return next
  }
  return (at >= 0 ? order[at] : undefined) ?? toolIn(catalog, {}, set)
}

export const hasTool = (catalog: CoreCatalog, set: string, tool: string): boolean =>
  (toolsIn(catalog, set) as readonly string[]).includes(tool)

// 組のアイテムを置く道具（無ければ null）
export const placingTool = (catalog: CoreCatalog, set: string): ToolId | null =>
  (catalog.toolSets.get(set)?.places as ToolId | undefined) ?? null
