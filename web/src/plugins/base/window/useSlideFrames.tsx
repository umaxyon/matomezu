// 滑る物（ブックスクリーン・ステージを並べないスクリーン）の位置を、描いた次のコマで目標に合わせるフック（CSS の transition が動く）

import { useEffect } from "react"
import { reducedMotion } from "../utils/reduced-motion"
import { SLIDE_MS } from "./slide"

// 滑る物の位置 entered を、描いた次のコマで goal に合わせる（CSS の transition が動く）。waits（上の物が縮むのを待っている）は、入ってから縮む分と滑る分の間で解く
export function useSlideFrames(
  entered: boolean,
  goal: boolean,
  setEntered: (now: boolean) => void,
  waits: boolean,
  setWaits: (now: boolean) => void,
) {
  useEffect(() => {
    if (entered === goal) return
    const frame = requestAnimationFrame(() => setEntered(goal))
    return () => cancelAnimationFrame(frame)
  }, [entered, goal, setEntered])
  useEffect(() => {
    if (!waits || !entered) return
    const timer = setTimeout(() => setWaits(false), reducedMotion() ? 0 : SLIDE_MS * 2)
    return () => clearTimeout(timer)
  }, [waits, entered, setWaits])
}
