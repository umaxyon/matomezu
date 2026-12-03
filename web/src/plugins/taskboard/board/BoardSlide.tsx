// タスクボードの中身（ストーリーの地図・プロジェクトボード・ストーリーのボード）を替えるとき、上下に滑らせる。向きは story/shown の slideFrom（見せる物の上下の並び）。
// 滑らせる間だけ前の中身も置き、終わったら今の中身だけにする（前の中身の倍率や選びは残さない）。同じ段の間（ストーリーのボードどうし）と、動きを減らす設定では滑らせない
import { type ReactNode, useLayoutEffect, useRef, useState } from "react"
import { MOTION_MS, reducedMotion } from "../../base"
import { type ShownBoard, type SlideFrom, shownKey, slideFrom } from "../story/shown"
import styles from "./BoardSlide.module.css"

type Leaving = { board: ShownBoard; from: Exclude<SlideFrom, "none"> }

export function BoardSlide({ shown, render }: { shown: ShownBoard; render: (board: ShownBoard) => ReactNode }) {
  const [leaving, setLeaving] = useState<Leaving | undefined>(undefined)
  const before = useRef(shown)
  const key = shownKey(shown)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 見せる物が替わったときだけ（key が見せる物を表す）
  useLayoutEffect(() => {
    const prev = before.current
    before.current = shown
    if (shownKey(prev) === key) return
    const from = slideFrom(prev, shown)
    if (from === "none" || reducedMotion()) {
      setLeaving(undefined)
      return
    }
    setLeaving({ board: prev, from })
    const timer = window.setTimeout(() => setLeaving(undefined), MOTION_MS)
    return () => window.clearTimeout(timer)
  }, [key])
  return (
    <div className={styles.slide} data-slide={leaving?.from ?? "none"}>
      {leaving ? (
        <div key={shownKey(leaving.board)} className={styles.pane} data-pane="leave" inert>
          {render(leaving.board)}
        </div>
      ) : null}
      <div key={key} className={styles.pane} data-pane="enter">
        {render(shown)}
      </div>
    </div>
  )
}
