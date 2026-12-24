// 最大化・元に戻すの動き（maximize-motion.ts）を、時間で進めるフックと、動く間、見えないチケットカードの中身を描かせないフック。
// カードは多い（完了のレーンに何百枚も並ぶ）ので、動く間のコマごとに全部を描く用意をすると、動きがカクつく
import { type RefObject, useEffect, useLayoutEffect, useState } from "react"
import { NO_STATE } from "../../../plugin-api"
import { BOARDS_BACK_MS, LANE_SETTLE_MS } from "../motion"
import type { Maximized } from "./maximize"
import { lanesSettledAt, type MaximizeMotion, movedTo, outOfReach, settledAt, stillAt } from "./maximize-motion"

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
      timers.push(
        window.setTimeout(() => setHeld(now => lanesSettledAt(now, seq)), LANE_SETTLE_MS),
        window.setTimeout(() => setHeld(now => settledAt(now, seq)), restMs),
      )
    })
    return () => {
      cancelAnimationFrame(frame)
      for (const timer of timers) window.clearTimeout(timer)
    }
  }, [seq, moving, restMs])
  return motion
}

// 動いている間、並び box の見える所から遠いチケットカードに data-resting を付ける（中身を描かない。箱と高さは残すので、
// スクロールの位置と、カードの場所を読む物はそのまま）。止まったら外す
export function useRestingCards(box: RefObject<HTMLElement | null>, moving: boolean) {
  useLayoutEffect(() => {
    const el = box.current
    if (!moving || !el) return
    const view = el.getBoundingClientRect()
    const resting = [...el.querySelectorAll<HTMLElement>(":scope > [data-card]")]
      .map(card => ({ card, at: card.getBoundingClientRect() }))
      .filter(({ at }) => outOfReach(at, view, window.innerHeight))
    for (const { card, at } of resting) {
      card.style.height = `${at.height}px`
      card.setAttribute("data-resting", "")
    }
    return () => {
      for (const { card } of resting) {
        card.style.removeProperty("height")
        card.removeAttribute("data-resting")
      }
    }
  }, [box, moving])
}
