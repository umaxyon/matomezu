// 囲みを引いて置く間のフック: いま引く囲みの種類と、終える関数を返す。別の事を始めるか、このページを離れると終える
import { useEffect } from "react"
import type { StageView } from "../../../../plugin-api"
import { usePluginState, useResetPluginState } from "../../../../plugin-api/ui"
import { drawEnds, FRAME_DRAW, type FrameKind, frameDrawn } from "../frame-draw"
import { kit } from "../kit"

export function useFrameDraw(stage: StageView, page: string): { drawn: FrameKind | undefined; endDraw: () => void } {
  const state = usePluginState(kit, FRAME_DRAW)
  const endDraw = useResetPluginState(kit, FRAME_DRAW)
  const ends = drawEnds(state, stage, page)
  useEffect(() => {
    if (ends) endDraw()
  }, [ends, endDraw])
  useEffect(() => endDraw, [endDraw])
  return { drawn: frameDrawn(state, stage, page), endDraw }
}
