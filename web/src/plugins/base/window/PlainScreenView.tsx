// ステージを並べないスクリーン 1 枚のビュー（ScreensView が重ねて描く）。上下に分けた並びの位置と高さで描き、
// 右からの滑り込み・右への滑り出し・枠の一瞬の光りを受け持つ

import { type TransitionEvent, useEffect, useRef, useState } from "react"
import type { OpenedScreen } from "../../../core/window"
import { ScreenView } from "../../../ui/ScreenView"
import { reducedMotion } from "../utils/reduced-motion"
import styles from "./ScreensView.module.css"
import { SLIDE_MS } from "./slide"
import type { SplitRow } from "./split"
import { useToolScreenAround } from "./ToolScreenLayers"
import { useSlideFrames } from "./useSlideFrames"

// ステージを並べないスクリーン 1 枚。slides なら、描いた次のコマで右から滑り込ませる（late なら、上の物が縮むのを待ってから）。
// closed を渡すと、閉じたスクリーンを、位置を戻した形で描いた次のコマに右へ滑り出させる（最初から右に描くと、動かずに消える）。滑り出し終えたら onLeft を呼ぶ。
// row があれば、上下に分けた並びの位置と高さで描く（無ければ、窓いっぱい）。重なりは layer。見えていない物は、操作も読み上げも受けない。
// flash が増えると、枠を一瞬光らせて消す
export function PlainScreenView({
  screen,
  top,
  shown,
  row,
  layer,
  flash,
  slides,
  late,
  closed,
  onLeft,
  onPress,
}: {
  screen: string
  top: boolean
  shown: boolean
  row: SplitRow | null
  layer: number // 重なりの順（大きい物が上。分けた並びの物は、ほかの物より上）
  flash: number // 枠を光らせた回数（0 なら光らせない。増えるたびに光り直す）
  slides: boolean
  late: boolean
  closed?: OpenedScreen
  onLeft?: () => void
  onPress?: () => void
}) {
  // 並びから外れて見えなくなった物（閉じずに開いたまま）は、閉じる物と同じく右へ滑り出て、また見せるときに右から滑り込む
  // （滑り出る間は、外れた行の位置のまま。out は外れた行）
  const [out, setOut] = useState<SplitRow | null>(null)
  // 前に描き終えたときの行（描いている途中では書き換えない。描き直しが 2 回あっても同じに読む）
  const lastRow = useRef(row)
  if (lastRow.current !== null && row === null && !shown && out === null) setOut(lastRow.current)
  if (out !== null && shown) setOut(null)
  useEffect(() => {
    lastRow.current = row
  })
  const at = row ?? out
  const goal = !closed && out === null
  const around = useToolScreenAround(screen, closed)
  const [entered, setEntered] = useState(closed ? true : !slides)
  // 縮むのを待つのは、滑り込む 1 回だけ（入ったあとの位置の変わりは待たない）
  const [waits, setWaits] = useState(late && slides)
  useSlideFrames(entered, goal, setEntered, waits, setWaits)
  // 閉じた物の滑り出しの終わり。動きを減らす設定ではすぐ。終わりの知らせが来ない（描かれずに動かないなど）ときも、滑り出してから滑る時間の何倍かで終える
  const leftOnce = useRef(false)
  const leave = () => {
    if (leftOnce.current) return
    leftOnce.current = true
    onLeft?.()
  }
  const leaveRef = useRef(leave)
  leaveRef.current = leave
  useEffect(() => {
    if (!closed || (entered && !reducedMotion())) return
    const timer = setTimeout(() => leaveRef.current(), reducedMotion() ? 0 : SLIDE_MS * 4)
    return () => clearTimeout(timer)
  }, [closed, entered])
  const slidOut = (e: TransitionEvent<HTMLDivElement>) => {
    if (closed && !entered && e.target === e.currentTarget && e.propertyName === "transform") leave()
  }
  // 位置と高さは、CSS の変数で渡さず直に置く（変数は中の全部の要素に受け継がれ、並びが変わるたびに全部のスタイルを計算し直す）
  const place = {
    zIndex: layer,
    ...(at ? { top: `${(at.index * 100) / at.of}%`, height: `${100 / at.of}%` } : {}),
  }
  return (
    <div
      className={styles.plain}
      data-in={entered}
      data-top={top}
      data-row={at !== null}
      data-below={at !== null && at.index > 0}
      data-late={waits}
      data-out={out !== null}
      data-closed={closed !== undefined}
      style={place}
      inert={!shown}
      onPointerDownCapture={onPress}
      onTransitionEnd={slidOut}
      onTransitionCancel={slidOut}
    >
      <ScreenView screen={screen} {...(closed ? { closed } : {})} {...(around ? { around } : {})} />
      {flash > 0 ? <span key={flash} className={styles.flash} aria-hidden="true" /> : null}
    </div>
  )
}
