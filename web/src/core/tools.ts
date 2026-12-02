// 道具（core/def/tool.ts）の組と、今の道具。今の道具は組ごとに窓の状態（Workspace の tools）が持つので、
// 同じ組を使うステージどうしは、開いているブックやそのタイプが違っても同じ道具になる。
// 道具の行うアクション（performs）がどれも認可ステップに止められるステージでは、その道具は使えず、組の使える道具を使う（覚えている道具は変えない）

import type { Actor } from "./actor"
import type { ToolId } from "./catalog"
import { type CoreCatalog, pageType } from "./core-catalog"
import { NO_CONTROL_CENTER } from "./def/action"
import type { ToolDef, ToolSetDef } from "./def/tool"
import { fail } from "./errors"
import { type AskedOutermost, actionQuery, deniedBy, inspect, refusedToVisitor } from "./inspect"
import type { LibraryAndBooks } from "./library"
import { type RecordSource, SOURCE } from "./record-source"
import type { Records } from "./records"
import { NO_PAGE, openedPage, type Stage } from "./stage"

// 組ごとの今の道具（替えたことの無い組は持たず、組の初めの道具を使う）。鍵は組の id、値は道具の id
export type Tools = Readonly<Record<string, string>>

const setOf = (catalog: CoreCatalog, id: string): ToolSetDef => catalog.toolSets.get(id) ?? fail("E114", { id })

// ステージの見え方の tool の、道具が無い（ページのタイプが道具を使わない・使える道具が無い）ときの値
export const NO_TOOL = "none"

// 道具の定義
export const toolDef = (catalog: CoreCatalog, id: string): ToolDef => catalog.tools.get(id) ?? fail("E115", { id })

// ステージで使う道具の組の id（ページを開いていないか、開いているページのタイプが道具を使わなければ null）
export function toolSetOf(catalog: CoreCatalog, stage: Pick<Stage, "opened">): string | null {
  const page = openedPage(stage.opened)
  return page === NO_PAGE ? null : (pageType(catalog, page.type).tools ?? null)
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

// 道具を、開いている物 on（ブックか、ブックの外のページ。core/stage.ts の askedOutermostOf）のページ page で使えるか:
// 行うアクションが無いか、どれかを認可ステップが止めず、ビジターの窓なら行える（何も開いていなければ使える）。認可ステップには source のレコードを読ませる。
// 道具が行うのはブック・ページ・アノテーションが対象のアクションなので、コントロールセンターは問わない
export function toolUsable(
  catalog: CoreCatalog,
  tool: string,
  on: AskedOutermost | null,
  page: string | null,
  source: RecordSource,
  actor: Actor,
): boolean {
  const performs = toolDef(catalog, tool).performs ?? []
  if (!on || performs.length === 0) return true
  const asked = { controlCenter: NO_CONTROL_CENTER, [SOURCE]: source }
  return performs.some(action => {
    const answer = inspect(catalog, actionQuery(catalog, action, on, actor, page ? { page } : undefined), asked)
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
  toolsIn(catalog, set).find(id => catalog.tools.get(id)?.places === true) ?? null
