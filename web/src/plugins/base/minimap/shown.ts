// ミニマップを出すステージか: 紙を置いている（紙の全体を描く）か、スクロールする所で描いている（base/scroll-surface。中身の全体を描く。
// told は、ビューがスクロールする所を知らせているか）。右プレスメニューの台・フッタメニューの地図・ミニマップの絵がそろってこれで決める
import type { CoreCatalog } from "../../../core/core-catalog"
import { NO_PAPER, paperOf, previewing, type Stage } from "../../../core/stage"
import { scrollSurfaceOf } from "../scroll-surface"

export function minimapShown(catalog: CoreCatalog, stage: Pick<Stage, "opened" | "mode">, told: boolean): boolean {
  return paperOf(stage) !== NO_PAPER || (!previewing(stage) && scrollSurfaceOf(catalog, stage.opened, told))
}

// スクロールする所で描くか（紙の全体ではなく、スクロールする所の中身の全体を描く）
export const minimapOnSurface = (catalog: CoreCatalog, stage: Pick<Stage, "opened" | "mode">, told: boolean): boolean =>
  paperOf(stage) === NO_PAPER && minimapShown(catalog, stage, told)
