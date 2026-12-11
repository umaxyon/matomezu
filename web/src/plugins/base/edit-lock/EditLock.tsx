// その場の編集の編集ロックのビュー（何も描かない）: ステージがその場の編集をしている間（stage.editing が NOT_EDITING でない間。
// 書いている・色や種類を選んでいる）、そのステージで開いているページの、選んでいる物に編集ロックを掛ける（その場の編集で何を直しているかは選択で決まる）

import { useShallow } from "zustand/react/shallow"
import type { Stage } from "../../../core/stage"
import { NO_PAGE, NOT_EDITING, shownPageId } from "../../../core/stage"
import type { WindowState } from "../../../core/window"
import { useMatomezuState } from "../../../ui/store-context"
import { useEditLock } from "../utils/useEditLock"

// 窓の全部のステージ（どのブックスクリーンのステージも。スクリーンを開いた順・左から）
const allStages = (win: Pick<WindowState, "screens">): readonly Stage[] =>
  win.screens.flatMap(s => s.stages?.stages ?? [])

export function EditLock() {
  const stages = useMatomezuState(useShallow(s => allStages(s.window)))
  return (
    <>
      {stages.map(s => {
        const page = shownPageId(s.opened)
        // ページを開いていないステージには掛けない
        return page === NO_PAGE ? null : (
          <StageEditLock key={s.id} page={page} ids={s.editing === NOT_EDITING ? NONE : s.selection} />
        )
      })}
    </>
  )
}

function StageEditLock({ page, ids }: { page: string; ids: readonly string[] }) {
  useEditLock(page, ids)
  return null
}

const NONE: readonly string[] = []
