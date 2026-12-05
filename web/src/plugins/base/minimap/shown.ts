// ミニマップを出すステージか: 紙を置いている（紙の全体を描く）か、スクロールする所で描くページ（base/scroll-surface。中身の全体を描く）。
// 道具のアイコンの台・フッタメニューの地図・ミニマップの絵がそろってこれで決める
import type { CoreCatalog } from "../../../core/core-catalog"
import { NO_PAPER, paperOf, previewing, type Stage } from "../../../core/stage"
import { scrollSurfaceOf } from "../scroll-surface"

export function minimapShown(catalog: CoreCatalog, stage: Pick<Stage, "opened" | "mode">): boolean {
  return paperOf(stage) !== NO_PAPER || (!previewing(stage) && scrollSurfaceOf(catalog, stage.opened))
}

// スクロールする所で描くか（紙の全体ではなく、スクロールする所の中身の全体を描く）
export const minimapOnSurface = (catalog: CoreCatalog, stage: Pick<Stage, "opened" | "mode">): boolean =>
  paperOf(stage) === NO_PAPER && minimapShown(catalog, stage)
