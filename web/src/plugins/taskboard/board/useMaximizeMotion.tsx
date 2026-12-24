// 最大化・元に戻すの動き（maximize-motion.ts）を、時間で進めるフックと、動く間、見えないチケットカードの中身を描かせないフック。
// カードは多い（完了のレーンに何百枚も並ぶ）ので、動く間のコマごとに全部を描く用意をすると、動きがカクつく
import { type RefObject, useEffect, useLayoutEffect, useState } from "react"
import { NO_STATE } from "../../../plugin-api"
import { BOARDS_BACK_MS, LANE_SETTLE_MS } from "../motion"
import type { Maximized } from "./maximize"
import { lanesSettledAt, type MaximizeMotion, movedTo, outOfReach, runsOf, settledAt, stillAt } from "./maximize-motion"

// 描いている途中で様子を進める（切り替えた最初のコマから、動いている間の姿で描く）。
// several は、タスクボードをいくつも出しているか（元に戻すと、ほかのタスクボードが遅れて入る）
export function useMaximizeMotion(maximized: Maximized | typeof NO_STATE, several: boolean): MaximizeMotion {
  const [held, setHeld] = useState(() => stillAt(maximized))
  const motion = movedTo(held, maximized)
  if (motion !== held) setHeld(motion)
  const { seq, moving } = motion
  const restMs = several && maximized === NO_STATE ? BOARDS_BACK_MS : LANE_SETTLE_MS
  useEffect(() => {
    if (!moving) return
    const timers: number[] = []
    // 動きは、切り替えたあとの最初のコマから始まる
    const frame = requestAnimationFrame(() => {
      // 同じ時に終わるなら 1 回で進める（並びの折り返しだけが先に変わるコマを作らない）
      if (restMs > LANE_SETTLE_MS)
        timers.push(window.setTimeout(() => setHeld(now => lanesSettledAt(now, seq)), LANE_SETTLE_MS))
      timers.push(window.setTimeout(() => setHeld(now => settledAt(now, seq)), restMs))
    })
    return () => {
      cancelAnimationFrame(frame)
      for (const timer of timers) window.clearTimeout(timer)
    }
  }, [seq, moving, restMs])
  return motion
}

// 動いている間、並び box の見える所から遠いチケットカードを休ませる（data-resting）。続けて休ませるカードは、先頭の 1 枚が箱だけになって
// まとまりの高さを持ち（stand-in）、残りは箱も無くす（gone）ので、見えるカードの場所とスクロールの位置は変わらない。止まったら戻す。
// フォーカスのあるカードは休ませない（箱を無くすと、フォーカスが外れる）
export function useRestingCards(box: RefObject<HTMLElement | null>, moving: boolean) {
  useLayoutEffect(() => {
    const el = box.current
    if (!moving || !el) return
    const view = el.getBoundingClientRect()
    const cards = [...el.querySelectorAll<HTMLElement>(":scope > [data-card]")]
    const spans = cards.map(card => card.getBoundingClientRect())
    const resting = cards.map(
      (card, i) => outOfReach(spans[i] ?? view, view, window.innerHeight) && !card.contains(document.activeElement),
    )
    const rested: HTMLElement[] = []
    for (const { first, last } of runsOf(resting))
      cards.slice(first, last + 1).forEach((card, i) => {
        if (i === 0) card.style.height = `${(spans[last]?.bottom ?? 0) - (spans[first]?.top ?? 0)}px`
        card.setAttribute("data-resting", i === 0 ? "stand-in" : "gone")
        rested.push(card)
      })
    return () => {
      for (const card of rested) {
        card.style.removeProperty("height")
        card.removeAttribute("data-resting")
      }
    }
  }, [box, moving])
}
