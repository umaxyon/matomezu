// 鳥の道具のレイヤー（ウィジェット bird-tool-layer）: ステージの道具が鳥の間だけ、ブックの中身の上（スタンドのレイヤーの下）を覆い、ポインタを全部受ける。
// 下の物は押されず（選ぶ・動かす・書く・範囲で囲むのどれもしない）、押した点の下の、アンカーの付いた物 1 つのそばに AI に伝えるスタンドを出す。
// 乗せている物のうちアンカーの付いた物には、枠を重ねる。スタンドと吹き出しはスタンドのレイヤーにあるので、いつもどおり押せる。
// ホイールは、下の物にその向きへまだスクロールできる物（リストの行の並びなど）があればそれをスクロールし、無ければステージに任せる（紙をずらす・Ctrl で拡大縮小）
import { type PointerEvent, useEffect, useRef, useState } from "react"
import { NO_STAGE } from "../../../core/stage"
import { useCommand } from "../../../ui/commands"
import { useStage } from "../../../ui/view-hooks"
import { scrollerInside } from "../stage/wheel-chain"
import { AnchorFrame, anchorUnder, elementUnder } from "../stand/anchors"
import { BIRD_TOOL, TELL_AI } from "."
import styles from "./BirdToolLayer.module.css"

export function BirdToolLayer() {
  const stage = useStage()
  return stage !== NO_STAGE && stage.tool === BIRD_TOOL.id ? <Catcher /> : null
}

function Catcher() {
  const tell = useCommand(TELL_AI.id)
  const [hovered, setHovered] = useState<string | undefined>(undefined)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      const stage = el.closest("[data-stage]")
      if (e.ctrlKey || e.metaKey || !stage) return
      const dx = e.shiftKey ? e.deltaY : e.deltaX
      const dy = e.shiftKey ? e.deltaX : e.deltaY
      const inner = scrollerInside(elementUnder(e.clientX, e.clientY, el), stage, dx, dy)
      if (!inner) return
      e.preventDefault()
      e.stopPropagation()
      inner.scrollBy(dx, dy)
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [])
  const under = (e: PointerEvent<HTMLElement>) => anchorUnder(e.clientX, e.clientY, e.currentTarget)
  return (
    <>
      <div
        ref={ref}
        className={styles.catcher}
        data-bird-tool
        onPointerMove={e => setHovered(under(e))}
        onPointerLeave={() => setHovered(undefined)}
        onPointerDown={e => {
          if (e.button !== 0) return
          e.preventDefault() // 文字を選び始めない
          const anchor = under(e)
          if (anchor !== undefined && tell.enabled) tell.run(anchor)
        }}
      />
      {hovered !== undefined && <AnchorFrame anchor={hovered} className={styles.hovered} />}
    </>
  )
}
