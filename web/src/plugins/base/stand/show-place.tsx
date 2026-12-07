// ブックの中の場所を開いて見せる関数: ブック・ページを開き、中身が届いたらページの物を見せる（郵便の行き先・ツアースポットなど）。
// 場所が今どこに在るか（ページが別のブックへ移ったかなど）は、呼ぶ側が探してから渡す
import { useCallback } from "react"
import { openedEntry } from "../../../core/stage"
import { stageIn } from "../../../core/window"
import { useReadState, useStoreActions } from "../../../ui/store-context"
import { useRequestReveal } from "./reveal-request"

// 開いて見せる場所: ブック book と、そのページ page と、ページの物 ids
export interface BookSpot {
  book: string
  page?: string
  ids?: readonly string[]
}

// ステージ stage に、場所 to を開いて見せる関数: そのステージを見せ（ブックがもう開いていても、ブックスクリーンをカレントスクリーンにする）、
// ブックとページを開き、中身が届いたら物を見せて then を行う（届く前にそのステージの開いている物が替われば行わない）
export function useShowSpotAt(): (stage: string, to: BookSpot, then?: () => void) => void {
  const actions = useStoreActions()
  const read = useReadState()
  const reveal = useRequestReveal()
  return useCallback(
    (stage, to, then) => {
      actions.showStage(stage)
      if (openedEntry(stageIn(read().window, stage)?.opened)?.id !== to.book) actions.openBook(stage, to.book)
      if (to.page) actions.openPage(stage, to.page)
      // 見せるのは、物の在りかを読むので、そのページの中身が届いてから
      actions.whenContentsHeld(stage, () => {
        if (to.ids && to.ids.length > 0) reveal(stage, to.ids)
        then?.()
      })
    },
    [actions, read, reveal],
  )
}
