// 最大化・元に戻すの動き（maximize-motion.ts）を時間で進めるフック
import { useEffect, useState } from "react"
import type { NO_STATE } from "../../../plugin-api"
import { LANE_SETTLE_MS } from "../motion"
import type { Maximized } from "./maximize"
import { type MaximizeMotion, movedTo, settledAt, stillAt } from "./maximize-motion"

// 描いている途中で様子を進める（切り替えた最初のコマから、動いている間の姿で描く）。
export function useMaximizeMotion(maximized: Maximized | typeof NO_STATE): MaximizeMotion {
  const [held, setHeld] = useState(() => stillAt(maximized))
  const motion = movedTo(held, maximized)
  if (motion !== held) setHeld(motion)
  const { seq, lanes } = motion
  useEffect(() => {
    if (lanes.length === 0) return
    let timer: number | undefined
    // 動きは、切り替えたあとの最初のコマから始まる
    const frame = requestAnimationFrame(() => {
      timer = window.setTimeout(() => setHeld(now => settledAt(now, seq)), LANE_SETTLE_MS)
    })
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(timer)
    }
  }, [seq, lanes])
  return motion
}
