// 鳥の道具のレイヤー（ウィジェット bird-tool-layer）: ステージの道具が鳥の間だけ、ステージの中で押したのを、中の物より先に（capture で）受ける。
// 中の物は押されず（選ぶ・動かす・書く・範囲で囲むのどれもしない）、押して離した物か、その外側で一番近い、アンカーの付いた物 1 つのそばに AI に伝えるスタンドを出す。
// 押したまま少し動かすと（物の上からでもよい）、四角で囲み、全部入ったアンカーの付いた物（入れ子なら一番外の物だけ）に付けるスタンドを出す。囲んでいる間は、入る物に枠を重ねる。
// 乗せている物のうちアンカーの付いた物には、枠を重ねる。スタンドのレイヤーの中（スタンド・吹き出し）は受けず、いつもどおり押せる。
// 字のアンカー（ビューが字を描く要素。useAnchorTextRef）の中では、字を選ばせ（選び始めを止めない）、離したときに選んだ字があれば、そのスパンのそばにスタンドを出す（選んだ印は消す）。
// 選んだ字が無ければ（押しただけ）、字のアンカーの外と同じく押した物のそばに出す。
// アンカーの付いた物の右クリックでは、メニューを出さない（物の無い所はいつもどおり）。ホイールと右ボタンを押すのは受けない（中の物のスクロールと、紙をずらす・道具のアイコンを出すのは、いつもどおり）。何も描かない
import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { NO_STAGE } from "../../../core/stage"
import { useCommand } from "../../../ui/commands"
import { useStage } from "../../../ui/view-hooks"
import { ANCHOR_ATTR, AnchorFrame, anchorOf, inAnchorText, useSpanOfRange } from "../stand/anchors"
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

// 押したままこれより動かしたら（画面の px）、四角で囲む
const DRAG_FROM = 4

// 囲む四角（画面の位置）
interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

const boxOf = (a: { x: number; y: number }, b: { x: number; y: number }): Box => ({
  left: Math.min(a.x, b.x),
  top: Math.min(a.y, b.y),
  right: Math.max(a.x, b.x),
  bottom: Math.max(a.y, b.y),
})

// ステージのビュー view の中で、四角 box に全部入った、アンカーの付いた物の id（入れ子なら一番外の物だけ。スタンドのレイヤーの中は除く）
function anchorsInBox(view: Element, box: Box): string[] {
  const inside = [...view.querySelectorAll(`[${ANCHOR_ATTR}]`)].filter(el => {
    if (el.closest(STAND_LAYER)) return false
    const r = el.getBoundingClientRect()
    return (
      r.width + r.height > 0 && r.left >= box.left && r.right <= box.right && r.top >= box.top && r.bottom <= box.bottom
    )
  })
  const outer = inside.filter(el => {
    for (let up = el.parentElement?.closest(`[${ANCHOR_ATTR}]`); up; up = up.parentElement?.closest(`[${ANCHOR_ATTR}]`))
      if (inside.includes(up)) return false
    return true
  })
  return [...new Set(outer.map(el => el.getAttribute(ANCHOR_ATTR) ?? "").filter(id => id !== ""))]
}

function Catcher() {
  const tell = useCommand(TELL_AI.id)
  const [hovered, setHovered] = useState<string | undefined>(undefined)
  const [boxed, setBoxed] = useState<{ box: Box; ids: readonly string[] } | undefined>(undefined)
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
    // 字のアンカーの外で押し始めた所と物（離すまで）と、四角で囲んでいるか
    let pressing: { x: number; y: number; anchor: string | null; box: Box | null } | null = null
    const onDrag = (e: PointerEvent) => {
      if (!pressing) return
      const far = Math.hypot(e.clientX - pressing.x, e.clientY - pressing.y) > DRAG_FROM
      if (!pressing.box && !far) return
      pressing.box = boxOf(pressing, { x: e.clientX, y: e.clientY })
      setBoxed({ box: pressing.box, ids: anchorsInBox(view, pressing.box) })
    }
    const onRelease = () => {
      const was = pressing
      pressing = null
      setBoxed(undefined)
      if (!was || !press.current.enabled) return
      if (!was.box) {
        if (was.anchor !== null) press.current.run(was.anchor)
        return
      }
      const ids = anchorsInBox(view, was.box)
      if (ids.length > 0) press.current.run(ids)
    }
    const onPress = (e: Event) => {
      if (e instanceof MouseEvent && e.button !== 0) return
      if (selecting && e.type === "mouseup") {
        e.stopPropagation()
        pickText(selecting.anchor)
        selecting = null
        return
      }
      if (pressing && (e.type === "pointerup" || e.type === "mouseup")) {
        e.stopPropagation()
        e.preventDefault()
        if (e.type === "pointerup") onRelease()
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
      if (e.type === "pointerdown" && e instanceof PointerEvent)
        pressing = { x: e.clientX, y: e.clientY, anchor, box: null }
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
    // 囲んでいる間は、ステージの外へ動かしても・離しても受ける
    document.addEventListener("pointermove", onDrag, true)
    document.addEventListener("pointerup", onRelease)
    view.classList.add(held)
    return () => {
      document.removeEventListener("pointermove", onDrag, true)
      document.removeEventListener("pointerup", onRelease)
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
      {hovered !== undefined && !boxed && <AnchorFrame anchor={hovered} className={styles.hovered} />}
      {boxed?.ids.map(id => (
        <AnchorFrame key={id} anchor={id} className={styles.hovered} />
      ))}
      {boxed &&
        createPortal(
          <div
            className={styles.box}
            style={{
              left: boxed.box.left,
              top: boxed.box.top,
              width: boxed.box.right - boxed.box.left,
              height: boxed.box.bottom - boxed.box.top,
            }}
          />,
          document.body,
        )}
    </>
  )
}
