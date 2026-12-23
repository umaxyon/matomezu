// 選んでいる物を見える所に置くフック: 選ぶ物が替わったとき、その四角がビューの外に出ていれば、入るだけ紙をずらす
import { useEffect, useRef } from "react"
import { NO_PAPER, NO_STAGE, placement, type Rect, type Size, type StageView } from "../../../../plugin-api"
import { useLatestPan } from "../../../../plugin-api/ui"

const ROOM = 24 // 四角と、ビューの縁の間

// 長さ view の中へ、start から size の物を入れるためにずらす量（入っていれば 0。入りきらなければ始まりを合わせる）
const shiftInto = (start: number, size: number, view: number): number => {
  if (start < ROOM || size > view - ROOM * 2) return start < ROOM || start > view - ROOM ? ROOM - start : 0
  return Math.min(0, view - ROOM - start - size)
}

export function useKeptInView(
  stage: StageView,
  id: string | undefined,
  rect: Rect | undefined,
  view: Size | null,
  panStageBy: (dx: number, dy: number) => void,
) {
  const latestPan = useLatestPan()
  const keep = useRef(() => {})
  keep.current = () => {
    const pan = latestPan()
    const at = pan === NO_STAGE ? NO_PAPER : placement({ ...stage, pan })
    if (!rect || !view || at === NO_PAPER) return
    const dx = shiftInto(at.x + rect.x * at.zoom, rect.w * at.zoom, view.w)
    const dy = shiftInto(at.y + rect.y * at.zoom, rect.h * at.zoom, view.h)
    if (dx !== 0 || dy !== 0) panStageBy(dx, dy)
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: 選ぶ物が替わったときだけずらす（紙をずらした・書き換えたでは、ずらし直さない）
  useEffect(() => keep.current(), [id])
}
