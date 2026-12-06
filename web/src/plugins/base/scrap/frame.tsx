// スクラップを置くスクラップフレームのアイテム: ステージ（の見え方）で、開いているページに置ける物（置けなければ null）
import type { ItemId } from "../../../core/core-catalog"
import { useCatalog } from "../../../ui/store-context"
import { useStage } from "../../../ui/view-hooks"
import { scrapFrameOfStage } from "./frame-of"

// 描いている場所のステージで、スクラップを置くスクラップフレームのアイテム
export function useScrapFrame(): ItemId | null {
  return scrapFrameOfStage(useCatalog().core, useStage())
}
