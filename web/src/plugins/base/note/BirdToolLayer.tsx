// 鳥の道具のレイヤー（ウィジェット bird-tool-layer）: ステージの道具が鳥の間だけ、ブックの中身の上（スタンドのレイヤーの下）を覆い、ポインタを全部受ける。
// 下の物は押されず（選ぶ・動かす・書く・範囲で囲むのどれもしない）、押した点の下の、アンカーの付いた物 1 つのそばに AI に伝えるスタンドを出す。
// 乗せている物のうちアンカーの付いた物には、枠を重ねる。スタンドと吹き出しはスタンドのレイヤーにあるので、いつもどおり押せる
import { type PointerEvent, useState } from "react"
import { NO_STAGE } from "../../../core/stage"
import { useCommand } from "../../../ui/commands"
import { useStage } from "../../../ui/view-hooks"
import { AnchorFrame, anchorUnder } from "../stand/anchors"
import { BIRD_TOOL, TELL_AI } from "."
import styles from "./BirdToolLayer.module.css"

export function BirdToolLayer() {
  const stage = useStage()
  return stage !== NO_STAGE && stage.tool === BIRD_TOOL.id ? <Catcher /> : null
}

function Catcher() {
  const tell = useCommand(TELL_AI.id)
  const [hovered, setHovered] = useState<string | undefined>(undefined)
  const under = (e: PointerEvent<HTMLElement>) => anchorUnder(e.clientX, e.clientY, e.currentTarget)
  return (
    <>
      <div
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
