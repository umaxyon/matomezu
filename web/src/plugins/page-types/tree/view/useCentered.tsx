// 選んでいる節を真ん中に置くフック: 紙の上の四角の真ん中が、ビューの真ん中に来るように紙をずらす
import { useEffect, useRef, useState } from "react"
import { NO_PAPER, NO_STAGE, placement, type Size, type StageView } from "../../../../plugin-api"
import { useLatestPan } from "../../../../plugin-api/ui"
import { centerShift } from "../edit"

// 紙の上の四角 rect（無ければ何もしない）の真ん中が、大きさ view のビューの真ん中に来るように紙をずらす（紙の端では、ずらせる所まで）。
// 節のフォーカスが付き直したとき（rect が無い所から有る所に替わったとき）は、同じ描き直しで道具の倍率にする操作が出るので、
// その倍率が反映された次の描き直しで中央に置く（倍率が替わると、見えている中心がずれるため）
export function useCentered(
  stage: StageView,
  rect: { x: number; y: number; w: number; h: number } | undefined,
  view: Size | null,
  panStageBy: (dx: number, dy: number) => void,
) {
  const latest = useRef(stage)
  latest.current = stage
  const latestPan = useLatestPan()
  const { x, y, w, h } = rect ?? {}
  const [regained, setRegained] = useState(0)
  const waiting = useRef(false)
  const zoomed = useRef(stage.zoom)
  const timer = useRef(0)
  const had = useRef(false)
  const centerNow = useRef<() => void>(() => {})
  centerNow.current = () => {
    const pan = latestPan()
    const at = pan === NO_STAGE ? NO_PAPER : placement({ ...latest.current, pan })
    if (
      x === undefined ||
      y === undefined ||
      w === undefined ||
      h === undefined ||
      !view?.w ||
      !view.h ||
      at === NO_PAPER
    )
      return
    const shift = centerShift({ x, y, w, h }, view, at)
    if (shift) panStageBy(shift.dx, shift.dy)
  }
  const isNone = rect === undefined
  // 付き直したときだけ、倍率が反映された描き直しを待つ（道具の倍率が今と同じなら倍率は替わらないので、少し待って待つのをやめる）
  useEffect(() => {
    if (!isNone && !had.current) {
      waiting.current = true
      zoomed.current = latest.current.zoom
      setRegained(n => n + 1)
      timer.current = window.setTimeout(() => {
        waiting.current = false
      }, 300)
    }
    had.current = !isNone
  }, [isNone])
  useEffect(() => () => window.clearTimeout(timer.current), [])
  // biome-ignore lint/correctness/useExhaustiveDependencies: 位置が替わったときだけ中央に置く（倍率の操作では置き直さない）
  useEffect(() => {
    centerNow.current()
  }, [x, y, w, h, view, panStageBy, latestPan, isNone])
  // biome-ignore lint/correctness/useExhaustiveDependencies: 付き直したあとの描き直しと、倍率が替わったときに、中央に置く
  useEffect(() => {
    if (!waiting.current) return
    centerNow.current()
    if (latest.current.zoom !== zoomed.current) waiting.current = false
  }, [regained, stage.zoom])
}
