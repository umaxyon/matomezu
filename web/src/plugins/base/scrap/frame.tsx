// スクラップを置くスクラップフレームのアイテム: ステージ（の見え方）で、開いているページに置ける物（置けなければ null）
import type { CoreCatalog, ItemId } from "../../../core/core-catalog"
import { NO_PAGE_TYPE, NO_STAGE, shownType } from "../../../core/stage"
import type { StageView } from "../../../core/workspace"
import { useCatalog } from "../../../ui/store-context"
import { useStage } from "../../../ui/view-hooks"
import { scrapFrameIn } from "."

// ステージ view の開いているページに置ける、スクラップフレームのアイテム（ステージが無い・ページを開いていない・置けなければ null）
export function scrapFrameOfStage(catalog: CoreCatalog, view: StageView | typeof NO_STAGE): ItemId | null {
  if (view === NO_STAGE) return null
  const type = shownType(view.opened)
  return type !== NO_PAGE_TYPE ? scrapFrameIn(catalog, type, view.edits) : null
}

// 描いている場所のステージで、スクラップを置くスクラップフレームのアイテム
export function useScrapFrame(): ItemId | null {
  return scrapFrameOfStage(useCatalog().core, useStage())
}
