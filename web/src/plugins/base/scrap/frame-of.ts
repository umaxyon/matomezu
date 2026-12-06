// スクラップを置くスクラップフレームのアイテム: ページのタイプと直している並び・ステージ（の見え方）から引く（画面のフック useScrapFrame と、スクラップルックを開くコマンドが使う）
import { type CoreCatalog, type ItemId, pageType } from "../../../core/core-catalog"
import type { EditList } from "../../../core/def/page-type"
import { NO_PAGE_TYPE, NO_STAGE, type Stage, shownType } from "../../../core/stage"
import { placeableIn } from "../toolbox/toolbox"

// タイプ type のページの、直している並び edits に置ける、スクラップフレームのアイテム（いくつもあれば、置ける物の並びの先頭。無ければ null）
export function scrapFrameIn(catalog: CoreCatalog, type: string, edits: EditList): ItemId | null {
  const found = placeableIn(pageType(catalog, type), edits).find(
    id => (catalog.items.get(id) as { scrapFrame?: true } | undefined)?.scrapFrame === true,
  )
  return (found as ItemId | undefined) ?? null
}

// ステージ view（窓のステージか、その見え方）の開いているページに置ける、スクラップフレームのアイテム（ステージが無い・ページを開いていない・置けなければ null）
export function scrapFrameOfStage(
  catalog: CoreCatalog,
  view: Pick<Stage, "opened" | "edits"> | typeof NO_STAGE,
): ItemId | null {
  if (view === NO_STAGE) return null
  const type = shownType(view.opened)
  return type !== NO_PAGE_TYPE ? scrapFrameIn(catalog, type, view.edits) : null
}
