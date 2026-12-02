// 描いている場所のステージで、スクラップを置くスクラップフレームのアイテム（開いているページに置けなければ null）
import { NO_PAGE_TYPE, NO_STAGE, shownType } from "../../../core/stage"
import { useCatalog } from "../../../ui/store-context"
import { useStage } from "../../../ui/view-hooks"
import { scrapFrameIn } from "."

export function useScrapFrame() {
  const catalog = useCatalog().core
  const view = useStage()
  if (view === NO_STAGE) return null
  const type = shownType(view.opened)
  return type !== NO_PAGE_TYPE ? scrapFrameIn(catalog, type, view.edits) : null
}
