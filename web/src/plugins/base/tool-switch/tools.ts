// base の道具: 選択（アイテムを置き、選んで動かす）とハンド（ステージをドラッグすると紙をずらす）。組にまとめるのは、道具を使うプレゼンテーションのプラグイン。
// 道具の定義に、紙をずらさない道具の印（keepsPan）を書き足す。その道具の間は、ステージのホイールで紙をずらさない（ドラッグでずらすのは pans の道具だけ）。
// ミニマップを押すと、組の紙をずらす道具に替える
import type { Actor } from "../../../core/actor"
import type { ToolId } from "../../../core/catalog"
import type { CoreCatalog } from "../../../core/core-catalog"
import type { LibraryAndBooks } from "../../../core/library"
import { NO_TOOL, toolDef, toolSetOf, toolsIn } from "../../../core/tools"
import { usableIn, type Workspace } from "../../../core/workspace"
import { kit } from "../kit"

declare module "../../../core/catalog" {
  interface ToolExtras {
    keepsPan?: boolean
  }
}

// 道具 tool（無ければ NO_TOOL）の間、紙をずらさないか
export const keepsPan = (catalog: CoreCatalog, tool: string): boolean =>
  tool !== NO_TOOL && toolDef(catalog, tool).keepsPan === true

// 組 set の、ドラッグで紙をずらす道具（無ければ null）
export const panningTool = (catalog: CoreCatalog, set: string): ToolId | null =>
  toolsIn(catalog, set).find(id => toolDef(catalog, id).pans === true) ?? null

export const SELECT_TOOL = kit.defineTool({ id: "select", title: "Select tool", places: true })
export const HAND_TOOL = kit.defineTool({ id: "hand", title: "Hand tool", pans: true })

// ステージ id の道具の組の、行う者 actor が使えない道具（回す順）
export function unusableTools(
  catalog: CoreCatalog,
  ws: Workspace,
  id: string,
  from: LibraryAndBooks,
  actor: Actor,
): readonly ToolId[] {
  const stage = ws.stages.find(s => s.id === id)
  const set = stage ? toolSetOf(catalog, stage) : null
  if (!stage || !set) return []
  const usable = usableIn(catalog, stage, from, actor)
  return toolsIn(catalog, set).filter(tool => !usable(tool))
}
