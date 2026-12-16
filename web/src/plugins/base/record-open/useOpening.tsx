// 開き方を引いた物を押したときの動き: open で開き、開き方を選ばせる物が返れば、押した所の下に吹き出しで出す。
// 返すのは、ボタンに渡す onClick と、ボタンの隣に描く吹き出し（出していなければ null）。レコードを開くボタンと、サブミットした問いを開く部品が使う
import { type MouseEvent, type ReactNode, useCallback, useState } from "react"
import { belowOf, type Choice, ChoiceBubble } from "../utils/ChoiceBubble"
import type { RecordOpened } from "./hooks"

export function useOpening(open: () => RecordOpened): {
  onClick: (e: MouseEvent<HTMLElement>) => void
  bubble: ReactNode
} {
  const [asked, setAsked] = useState<{ choices: readonly Choice[]; at: { x: number; y: number } } | null>(null)
  const close = useCallback(() => setAsked(null), [])
  return {
    onClick: e => {
      const opened = open()
      if (opened === "opened") return
      setAsked({ choices: opened, at: e.detail === 0 ? belowOf(e.currentTarget) : { x: e.clientX, y: e.clientY } })
    },
    bubble: asked ? <ChoiceBubble at={asked.at} choices={asked.choices} onClose={close} /> : null,
  }
}
