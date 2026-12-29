// 描いている場所の向け先のステージを読むフックと、描く広さを知らせるフック（ステージを id で名指すフックは ui/at-hooks.ts）
import { useCallback, useLayoutEffect, useMemo } from "react"
import type { Point, Size } from "../core/geom"
import { NO_AREA, NO_PAPER, NO_STAGE, ORIGIN, type Stage, toPaper } from "../core/stage"
import { stageIn } from "../core/window"
import type { StageView } from "../core/workspace"
import { stageViewIn, useStageAt } from "./at-hooks"
import { useSettledPick } from "./pick-store"
import { useStageId } from "./scope"
import { useActor, useCatalog, useMatomezuState, useReadState, useStoreActions } from "./store-context"

// 向け先のステージ（読むだけ。向け先がステージでなければ NO_STAGE。ステージの外で見るだけに描くページの中でも NO_STAGE）。紙をずらしただけでは描き直さない
export function useStage(): StageView | typeof NO_STAGE {
  return useStageAt(useStageId())
}

// 向け先のステージ（StageView。向け先がステージでなければ NO_STAGE）から pick で選んだ分。選んだ分が値で前と同じなら描き直さない
// （紙に置いた形のビューが、自分の形を選んでいるかなど、要る分だけを読む）
export function useStagePick<T>(pick: (at: StageView | typeof NO_STAGE) => T): T {
  const stage = useStageId()
  const catalog = useCatalog().core
  const actor = useActor()
  return useMatomezuState(useSettledPick(s => pick(stageViewIn(catalog, s, stage, actor))))
}

// 向け先のステージ（StageView。向け先がステージでなければ NO_STAGE）を読む関数（描き直さない。押したときの選択を読むときなど、イベントの中で読む）
export function useReadStageView(): () => StageView | typeof NO_STAGE {
  const stage = useStageId()
  const catalog = useCatalog().core
  const actor = useActor()
  const read = useReadState()
  return useCallback(() => stageViewIn(catalog, read(), stage, actor), [catalog, read, stage, actor])
}

// プレゼンテーションのビューが、向け先のステージに描く広さ（可変ページで、印刷区画を並べた広さ）を知らせる。NO_AREA なら紙 1 枚。
// 位置をデータに持たないプレゼンテーションは、描く中身を右・下へずらした量 origin（印刷区画の数）も知らせる（変わったら、ステージがパンを合わせる）。
// 広さかずらした量が変わったときだけ知らせ、ビューが消えたら紙 1 枚に戻す。ずらす量の範囲・紙の枠・全体を収める倍率・ミニマップは、この広さで決まる。
// 向け先がステージでない所（ステージの外で見るだけに描くページの中）では、何も知らせない
export function useStageArea(area: Size | typeof NO_AREA, origin: Point = ORIGIN): void {
  const stage = useStageId()
  const { setStageArea } = useStoreActions()
  const w = area === NO_AREA ? undefined : area.w
  const h = area === NO_AREA ? undefined : area.h
  const ox = origin.x
  const oy = origin.y
  useLayoutEffect(() => {
    if (stage !== NO_STAGE) setStageArea(stage, w !== undefined && h !== undefined ? { w, h } : null, { x: ox, y: oy })
  }, [setStageArea, stage, w, h, ox, oy])
  useLayoutEffect(
    () => () => {
      if (stage !== NO_STAGE) setStageArea(stage, null)
    },
    [setStageArea, stage],
  )
}

// useStagePan の、ずらす量を追っていないときの値
export const PAN_NOT_WATCHED = "not-watched"

// 向け先のステージの紙をずらす量（向け先がステージでなければ NO_STAGE）。ずらすたびに描き直す（紙を置く所など、ずらす量で描くものが使う）。
// watch が false の間は PAN_NOT_WATCHED を返し、ずらしても描き直さない（ドラッグの間だけ追うときなど）
export function useStagePan(): Point | typeof NO_STAGE
export function useStagePan(watch: boolean): Point | typeof NO_STAGE | typeof PAN_NOT_WATCHED
export function useStagePan(watch = true): Point | typeof NO_STAGE | typeof PAN_NOT_WATCHED {
  const stage = useStageId()
  return useMatomezuState(s =>
    !watch ? PAN_NOT_WATCHED : stage === NO_STAGE ? NO_STAGE : (stageIn(s.window, stage)?.pan ?? NO_STAGE),
  )
}

// 表示領域の中の点（左上から）を、向け先のステージの今の紙の上の点に直す関数（描き直さない。押した所を直すときなど、イベントや effect の中で使う）。
// 向け先がステージでないか、紙が無ければ NO_PAPER
export function useToPaper(): (p: Point) => Point | typeof NO_PAPER {
  const stage = useStageId()
  const read = useReadState()
  return useCallback(
    (p: Point) => {
      const st = stage === NO_STAGE ? undefined : stageIn(read().window, stage)
      return st ? toPaper(st, p) : NO_PAPER
    },
    [read, stage],
  )
}

// 向け先のステージの表示領域の大きさ（向け先がステージでない・まだ測っていなければ NO_STAGE）。紙をずらしただけでは描き直さない
export function useStageViewSize(): Size | typeof NO_STAGE {
  const stage = useStageId()
  const w = useMatomezuState(s => (stage === NO_STAGE ? -1 : (stageIn(s.window, stage)?.view?.w ?? -1)))
  const h = useMatomezuState(s => (stage === NO_STAGE ? -1 : (stageIn(s.window, stage)?.view?.h ?? -1)))
  return useMemo(() => (w < 0 ? NO_STAGE : { w, h }), [w, h])
}

// 向け先のステージの今を読む関数（描き直さない。イベントや effect の中で読む）。向け先がステージでなければ NO_STAGE
export function useReadStage(): () => Stage | typeof NO_STAGE {
  const stage = useStageId()
  const read = useReadState()
  return useCallback(() => (stage === NO_STAGE ? NO_STAGE : (stageIn(read().window, stage) ?? NO_STAGE)), [read, stage])
}

// 向け先のステージの今の紙をずらす量を読む関数（描き直さない。押した所を紙の上の点に直すときなど、イベントや effect の中で読む）。向け先がステージでなければ NO_STAGE
export function useLatestPan(): () => Point | typeof NO_STAGE {
  const stage = useStageId()
  const read = useReadState()
  return useCallback(
    () => (stage === NO_STAGE ? NO_STAGE : (stageIn(read().window, stage)?.pan ?? NO_STAGE)),
    [read, stage],
  )
}
