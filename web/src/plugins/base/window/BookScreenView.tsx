// ブックスクリーン（ステージを並べるスクリーン）1 枚のビュー（ScreensView が重ねて描く）。並びに入る・窓いっぱいに広がる・位置が替わるときの滑りを、
// 描いた箱の要素（DOM）の動きで見張り、閉じたときは、描いた箱の写しを右へ滑り出させる

import { type TransitionEvent, useEffect, useLayoutEffect, useRef, useState } from "react"
import { ScreenView } from "../../../ui/ScreenView"
import { useReadState } from "../../../ui/store-context"
import { reducedMotion } from "../utils/reduced-motion"
import styles from "./ScreensView.module.css"
import { ScreenSlidingContext } from "./screen-sliding"
import { SLIDE_MS } from "./slide"
import type { SplitRow } from "./split"
import { useSlideFrames } from "./useSlideFrames"

const ROWS_HEIGHT = "(100% - var(--footer-row-height))" // 並びの全部の高さ（下の行の上の残り）

// ブックスクリーン 1 枚。上下に分けた並びに新しく入る物（並びに入っていなかった物か新しく開いた物 fresh が、カレントスクリーンとして入る。currentInRow で入った瞬間を見分ける）は、
// 並びのほかの物が縮み終えてから、右から滑り込む。並びの中で位置が替わるだけのときと、並びの外の物は滑らない。閉じると、右へ滑り出る
export function BookScreenView({
  screen,
  current,
  shown,
  row,
  footer,
  currentInRow,
  fresh,
  over,
  slidesOver,
  closing,
  inert,
  onPress,
}: {
  screen: string
  current: string
  shown: boolean
  row: SplitRow | null
  footer: boolean
  currentInRow: boolean
  fresh: boolean
  over: boolean
  slidesOver: boolean
  closing: boolean
  inert: boolean
  onPress: () => void
}) {
  const inRow = row !== null
  // 新しく開いた物は、並びの外から入ったと見る
  const wasInRow = useRef(fresh ? false : inRow)
  // 並びに入った瞬間に、右の外から始める（並びのほかの物が縮み終えてから滑り込む）
  const [entered, setEntered] = useState(true)
  const [waits, setWaits] = useState(false)
  if (inRow && !wasInRow.current && currentInRow && entered && !over) {
    setEntered(false)
    setWaits(true)
  }
  // 窓いっぱいに見せ始めた物は、ほかのスクリーンの上を右から滑り込む（slidesOver。並びの中から広げた物は、その場から伸びる）
  const wasOver = useRef(false)
  if (slidesOver && !wasOver.current && entered) setEntered(false)
  // ほかのブックスクリーンを閉じて（closing）並びの位置が替わった物は、閉じた物が右へ出ていき終えてから、ほかの物の上を新しい位置へ動く
  const lastIndex = useRef(row?.index)
  const [moves, setMoves] = useState(false)
  if (closing && row !== null && lastIndex.current !== undefined && row.index !== lastIndex.current && !moves)
    setMoves(true)
  lastIndex.current = row?.index
  useEffect(() => {
    if (!moves) return
    const timer = setTimeout(() => setMoves(false), reducedMotion() ? 0 : SLIDE_MS * 2)
    return () => clearTimeout(timer)
  }, [moves])
  const box = useRef<HTMLDivElement>(null)
  const read = useReadState()
  useSlideOutWhenClosed(box, screen, read)
  useEffect(() => {
    wasInRow.current = inRow
    wasOver.current = slidesOver
  })
  useSlideFrames(entered, true, setEntered, waits, setWaits)
  // 箱の位置か大きさを動かしている間（箱そのものの transition だけを数える。中の物の transition は数えない）
  const running = useRef(0)
  const [sliding, setSliding] = useState(false)
  const slide = (e: TransitionEvent<HTMLDivElement>, by: 1 | -1) => {
    if (e.target !== e.currentTarget || !SLIDING.has(e.propertyName)) return
    running.current = Math.max(0, running.current + by)
    setSliding(running.current > 0)
  }
  return (
    <div
      className={styles.bookScreen}
      data-current={current}
      data-shown={shown}
      data-row={inRow}
      data-below={row !== null && row.index > 0}
      data-in={entered}
      data-late={waits}
      data-over={over}
      data-moves={moves}
      data-footer={footer}
      ref={box}
      // 位置と高さは、CSS の変数で渡さず直に置く（変数は中の全部の要素に受け継がれ、並びが変わるたびに全部のスタイルを計算し直す）
      style={
        row
          ? { top: `calc(${ROWS_HEIGHT} * ${row.index / row.of})`, height: `calc(${ROWS_HEIGHT} / ${row.of})` }
          : undefined
      }
      inert={inert}
      onPointerDownCapture={onPress}
      onTransitionRun={e => slide(e, 1)}
      onTransitionEnd={e => slide(e, -1)}
      onTransitionCancel={e => slide(e, -1)}
    >
      <ScreenSlidingContext value={sliding}>
        <ScreenView screen={screen} />
      </ScreenSlidingContext>
    </div>
  )
}

// ブックスクリーンの箱の transition のうち、中のステージの大きさを変える物
const SLIDING = new Set(["top", "height"])

// 閉じたブックスクリーン screen を、閉じたときの見た目のまま右へ滑り出させる（中のステージはもう読めないので、描いた物の写しを動かし、動き終えたら消す）。
// 写しはコントロールセンターの側より上に置く。描き直しで外れただけ（スクリーンがまだ開いている）なら写さない
function useSlideOutWhenClosed(
  box: { current: HTMLDivElement | null },
  screen: string,
  read: ReturnType<typeof useReadState>,
) {
  useLayoutEffect(() => {
    const node = box.current
    const parent = node?.parentElement
    return () => {
      if (!node || !parent || reducedMotion()) return
      if (read().window.screens.some(s => s.id === screen)) return
      const copy = node.cloneNode(true) as HTMLDivElement
      copy.removeAttribute("data-current")
      copy.setAttribute("data-leaving", "")
      copy.setAttribute("aria-hidden", "true")
      copy.inert = true
      parent.appendChild(copy)
      setTimeout(() => copy.remove(), SLIDE_MS)
    }
  }, [box, screen, read])
}
