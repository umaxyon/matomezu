// 鳥の道具のレイヤー（ウィジェット bird-tool-layer）: ステージの道具が鳥の間だけ、ステージの中で押したのを、中の物より先に（capture で）受ける。
// 中の物は押されず（選ぶ・動かす・書く・範囲で囲むのどれもしない）、押した物か、その外側で一番近い、アンカーの付いた物 1 つのそばに AI に伝えるスタンドを出す。
// 乗せている物のうちアンカーの付いた物には、枠を重ねる。スタンドのレイヤーの中（スタンド・吹き出し）は受けず、いつもどおり押せる。
// 字のアンカー（ビューが字を描く要素。useAnchorTextRef）の中では、字を選ばせ（選び始めを止めない）、離したときに選んだ字があれば、そのスパンのそばにスタンドを出す（選んだ印は消す）。
// 選んだ字が無ければ（押しただけ）、字のアンカーの外と同じく押した物のそばに出す。
// アンカーの付いた物の右クリックでは、メニューを出さない（物の無い所はいつもどおり）。ホイールと右ボタンを押すのは受けない（中の物のスクロールと、紙をずらす・道具のアイコンを出すのは、いつもどおり）。何も描かない
import { useEffect, useRef, useState } from "react"
import { NO_STAGE } from "../../../core/stage"
import { useCommand } from "../../../ui/commands"
import { useStage } from "../../../ui/view-hooks"
import { AnchorFrame, anchorOf, inAnchorText, useSpanOfRange } from "../stand/anchors"
import { BIRD_TOOL, TELL_AI } from "."
import styles from "./BirdToolLayer.module.css"

export function BirdToolLayer() {
  const stage = useStage()
  return stage !== NO_STAGE && stage.tool === BIRD_TOOL.id ? <Catcher /> : null
}

// 鳥の道具が受けない所（スタンドのレイヤーの中）
const STAND_LAYER = "[data-stand-layer]"

// 押した要素 target が、鳥の道具の受ける所なら、その物のアンカーの id（アンカーの無い所なら null）。受けない所なら undefined
function pressedAnchor(target: EventTarget | null): string | null | undefined {
  const el = target instanceof Element ? target : null
  if (!el || el.closest(STAND_LAYER)) return undefined
  return anchorOf(el) ?? null
}

// 左ボタンで押したのと、その続き（離す・クリック・ダブルクリック）
const PRESSES = ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "dblclick"] as const

function Catcher() {
  const tell = useCommand(TELL_AI.id)
  const [hovered, setHovered] = useState<string | undefined>(undefined)
  const marker = useRef<HTMLSpanElement>(null)
  const press = useRef(tell)
  press.current = tell
  const spanOf = useRef(useSpanOfRange())
  spanOf.current = useSpanOfRange()
  useEffect(() => {
    const view = marker.current?.closest("[data-stage]")
    const held = styles.held
    if (!view || !held) return
    // 字のアンカーの中で押し始めた物（離すまで。字のアンカーの外で離しても、選んだ字を読む）
    let selecting: { anchor: string | null } | null = null
    const onPress = (e: Event) => {
      if (e instanceof MouseEvent && e.button !== 0) return
      if (selecting && e.type === "mouseup") {
        e.stopPropagation()
        pickText(selecting.anchor)
        selecting = null
        return
      }
      const anchor = pressedAnchor(e.target)
      if (anchor === undefined) return
      e.stopPropagation()
      if (e.target instanceof Element && inAnchorText(e.target)) {
        if (e.type === "pointerdown") selecting = { anchor }
        return
      }
      e.preventDefault() // 文字を選び始めない
      if (e.type !== "pointerdown") return
      if (anchor !== null && press.current.enabled) press.current.run(anchor)
    }
    // 字のアンカーの中で押して離したとき: 選んだ字のスパンか、無ければ押した物 anchor のそばに出す
    const pickText = (anchor: string | null) => {
      const selection = window.getSelection()
      const range = selection && !selection.isCollapsed ? selection.getRangeAt(0) : null
      const span = range ? spanOf.current(range) : null
      if (span) selection?.removeAllRanges()
      const at = span ?? anchor
      if (at !== null && press.current.enabled) press.current.run(at)
    }
    const onMenu = (e: Event) => {
      if (!pressedAnchor(e.target)) return
      e.stopPropagation()
      e.preventDefault()
    }
    const onMove = (e: Event) => setHovered(pressedAnchor(e.target) ?? undefined)
    const onLeave = () => setHovered(undefined)
    for (const type of PRESSES) view.addEventListener(type, onPress, true)
    view.addEventListener("contextmenu", onMenu, true)
    view.addEventListener("pointermove", onMove, true)
    view.addEventListener("pointerleave", onLeave)
    view.classList.add(held)
    return () => {
      for (const type of PRESSES) view.removeEventListener(type, onPress, true)
      view.removeEventListener("contextmenu", onMenu, true)
      view.removeEventListener("pointermove", onMove, true)
      view.removeEventListener("pointerleave", onLeave)
      view.classList.remove(held)
    }
  }, [])
  return (
    <>
      <span ref={marker} hidden />
      {hovered !== undefined && <AnchorFrame anchor={hovered} className={styles.hovered} />}
    </>
  )
}
