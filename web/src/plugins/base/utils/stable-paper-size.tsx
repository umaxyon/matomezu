// ステージの紙の大きさ（紙が無ければ NO_PAPER）。大きさが変わらない間は同じ物を返す（紙をずらしただけでは、受け取る memo のビューを描き直さない）
import { useMemo } from "react"
import type { Size } from "../../../core/geom"
import { NO_PAPER, NO_STAGE, paperOf } from "../../../core/stage"
import type { StageView } from "../../../core/workspace"

export function useStablePaperSize(stage: StageView | typeof NO_STAGE): Size | typeof NO_PAPER {
  const size = stage === NO_STAGE ? NO_PAPER : paperOf(stage)
  const w = size === NO_PAPER ? undefined : size.w
  const h = size === NO_PAPER ? undefined : size.h
  return useMemo(() => (w !== undefined && h !== undefined ? { w, h } : NO_PAPER), [w, h])
}
