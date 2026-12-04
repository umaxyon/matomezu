// 本文の幅のつまみ（CaptionBodyView の grips）を出すか: 描かれているステージの開いたページで、物 id 1 つだけを選んでいて、紙をずらす道具の間でなく、
// その物を書き換えるアクション action（どれで書き換えるかは使う側が言う）が止められていなければ出す

import type { ActionId } from "../../../core/catalog"
import { NO_STAGE } from "../../../core/stage"
import { useAllowed, useStagePick } from "../../../ui/view-hooks"
import { onlySelected } from "../utils/selection"

export function useBodyGrips(id: string, action: ActionId): boolean {
  // ステージからは出すかの真偽だけを読む（ほかの物の選択が変わっても描き直さない）
  const shown = useStagePick(at => at !== NO_STAGE && !at.pans && onlySelected(at.selection, id))
  const allowed = useAllowed(action, { ids: [id] }).ok
  return allowed && shown
}
