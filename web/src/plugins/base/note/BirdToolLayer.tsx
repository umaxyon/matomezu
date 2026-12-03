// 鳥の道具のレイヤー（ウィジェット bird-tool-layer）: 開いた所（ステージか、道具を使うスクリーン）の道具が鳥の間だけ、その中で押したのを、中の物より先に（capture で）受ける。
// 中の物は押されず（選ぶ・動かす・書く・範囲で囲むのどれもしない）、押して離した物か、その外側で一番近い、アンカーの付いた物 1 つのそばに AI に伝えるスタンドを出す。
// 押したまま少し動かすと（物の上からでもよい）、四角で囲み、全部入ったアンカーの付いた物（入れ子なら一番外の物だけ）に付けるスタンドを出す。囲んでいる間は、入る物に枠を重ねる。
// 乗せている物のうちアンカーの付いた物には、枠を重ねる。スタンドのレイヤーの中（スタンド・吹き出し）は受けず、いつもどおり押せる。
// 字のアンカー（ビューが字を描く要素。useAnchorTextRef）の中では、字を選ばせ（選び始めを止めない）、離したときに選んだ字があれば、そのスパンのそばにスタンドを出す（選んだ印は消す）。
// 選んだ字が無ければ（押しただけ）、字のアンカーの外と同じく押した物のそばに出す。アンカーの付いた物そのものをキーで押したとき（キーから起きた click）も、その物のそばに出す。
// アンカーの付いた物の右クリックでは、メニューを出さない（物の無い所はいつもどおり）。ホイールと右ボタンを押すのは受けない（中の物のスクロールと、紙をずらす・道具のアイコンを出すのは、いつもどおり）。何も描かない。
// ステージの中の iframe の文書で押したのも受ける（utils/iframes.ts。iframe の中の物は別の窓の物なので、instanceof では見分けない）。
// レコードを名指したアンカーの付いた物なら、伝言はそのレコードに付ける。四角で囲んだ物にレコードを名指した物があれば、それが 1 つのレコードのときだけ、その物に付ける
// （レコードを名指さない物は除く。2 つ以上のレコードにまたがれば出さない）
import { useEffect, useRef, useState } from "react"
import type { AnnotatedRecord } from "../../../core/record-annotation"
import { openedAt } from "../../../store/dialogs"
import { toolAt } from "../../../store/tools-at"
import { useCommand } from "../../../ui/commands"
import { useActor, useCatalog, useControlCenter, useMatomezuState } from "../../../ui/store-context"
import {
  AnchorFrame,
  anchorOf,
  anchorsInBox,
  inAnchorText,
  isAnchored,
  type ScreenBox,
  useAnchorRecordOf,
  useAnchorsPlace,
  useSpanOfRange,
} from "../stand/anchors"
import { GhostArea } from "../utils/GhostArea"
import { elementOf, onStageIframes } from "../utils/iframes"
import { BIRD_TOOL, type RecordAnchors, TELL_AI } from "."
import styles from "./BirdToolLayer.module.css"

export function BirdToolLayer() {
  const place = useAnchorsPlace()
  const catalog = useCatalog().core
  const controlCenter = useControlCenter()
  const actor = useActor()
  const tool = useMatomezuState(s => (place ? toolAt(catalog, controlCenter, s, openedAt(place), actor) : null))
  return tool === BIRD_TOOL.id ? <Catcher /> : null
}

// 鳥の道具が押すのを受ける所（ステージのビューか、スクリーン）
const VIEW = "[data-stage], [data-screen]"

// 鳥の道具が受けない所（スタンドのレイヤーの中）
const STAND_LAYER = "[data-stand-layer]"
// ビューの操作の所（ペインの切り替えのツールバーなど）。アンカーの外にあれば、鳥の道具は受けず、いつもどおり押せる
const CONTROL = "button, a[href], [role=toolbar]"

// 押した要素 target が、鳥の道具の受ける所なら、その物のアンカーの id（アンカーの無い所なら null）。受けない所なら undefined
function pressedAnchor(target: EventTarget | null): string | null | undefined {
  const el = elementOf(target)
  if (!el || el.closest(STAND_LAYER)) return undefined
  const anchor = anchorOf(el)
  if (anchor === undefined && el.closest(CONTROL)) return undefined
  return anchor ?? null
}

// 左ボタンで押したのと、その続き（離す・クリック・ダブルクリック）
const PRESSES = ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "dblclick"] as const

// 押したままこれより動かしたら（画面の px）、四角で囲む
const DRAG_FROM = 4

const boxOf = (a: { x: number; y: number }, b: { x: number; y: number }): ScreenBox => ({
  left: Math.min(a.x, b.x),
  top: Math.min(a.y, b.y),
  right: Math.max(a.x, b.x),
  bottom: Math.max(a.y, b.y),
})

// 付ける物 ids を、伝えるコマンドの引数にした物（recordOf はアンカーが名指したレコード。2 つ以上のレコードにまたがれば null）
function tellArgOf(
  ids: readonly string[],
  recordOf: (id: string) => AnnotatedRecord | undefined,
): readonly string[] | RecordAnchors | null {
  const recorded = ids.flatMap(id => {
    const record = recordOf(id)
    return record ? [{ id, record }] : []
  })
  const first = recorded[0]
  if (!first) return ids
  const same = recorded.every(r => r.record.subject === first.record.subject && r.record.id === first.record.id)
  return same ? { anchors: recorded.map(r => r.id), record: first.record } : null
}

function Catcher() {
  const tell = useCommand(TELL_AI.id)
  const recordOf = useRef(useAnchorRecordOf())
  recordOf.current = useAnchorRecordOf()
  const [hovered, setHovered] = useState<string | undefined>(undefined)
  const [boxed, setBoxed] = useState<{ box: ScreenBox; ids: readonly string[] } | undefined>(undefined)
  const marker = useRef<HTMLSpanElement>(null)
  const press = useRef(tell)
  press.current = tell
  const spanOf = useRef(useSpanOfRange())
  spanOf.current = useSpanOfRange()
  useEffect(() => {
    const view = marker.current?.closest(VIEW)
    const held = styles.held
    if (!view || !held) return
    // 字のアンカーの中で押し始めた物（離すまで。字のアンカーの外で離しても、選んだ字を読む）
    let selecting: { anchor: string | null; doc: Document } | null = null
    // 字のアンカーの外で押し始めた所と物（離すまで）と、四角で囲んでいるか
    let pressing: { x: number; y: number; anchor: string | null; box: ScreenBox | null } | null = null
    // 物 ids のそばに出す（1 つなら、レコードを名指した物でなければ id のまま渡す）
    const tellAt = (ids: readonly string[]) => {
      const arg = tellArgOf(ids, recordOf.current)
      if (arg === null || !press.current.enabled) return
      press.current.run(Array.isArray(arg) && arg.length === 1 ? (arg[0] as string) : arg)
    }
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
        if (was.anchor !== null) tellAt([was.anchor])
        return
      }
      const ids = anchorsInBox(view, was.box)
      if (ids.length > 0) tellAt(ids)
    }
    const onCancel = () => {
      pressing = null
      setBoxed(undefined)
    }
    const onPress = (e: Event) => {
      if ("button" in e && (e as MouseEvent).button !== 0) return
      if (selecting && e.type === "mouseup") {
        e.stopPropagation()
        pickText(selecting.anchor, selecting.doc)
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
      // アンカーの付いた物そのものに起きた、キーからの click（押していないので detail が 0。ボタンのように押せる物が Space で起こす）は、
      // 押して離したのと同じに、その物のそばに出す（中のボタンなどがキーで起こした click は受けない）
      if (e.type === "click" && (e as MouseEvent).detail === 0) {
        if (anchor !== null && isAnchored(elementOf(e.target))) tellAt([anchor])
        return
      }
      const el = elementOf(e.target)
      if (el && inAnchorText(el)) {
        if (e.type === "pointerdown") selecting = { anchor, doc: el.ownerDocument }
        return
      }
      e.preventDefault() // 文字を選び始めない
      if (e.type === "pointerdown" && "pointerId" in e) {
        const p = e as PointerEvent
        pressing = { x: p.clientX, y: p.clientY, anchor, box: null }
      }
    }
    // 字のアンカーの中（文書 doc）で押して離したとき: 選んだ字のスパンか、無ければ押した物 anchor のそばに出す
    const pickText = (anchor: string | null, doc: Document) => {
      const selection = doc.getSelection()
      const range = selection && !selection.isCollapsed ? selection.getRangeAt(0) : null
      const span = range ? spanOf.current(range) : null
      if (span) selection?.removeAllRanges()
      if (span && press.current.enabled) press.current.run(span)
      else if (!span && anchor !== null) tellAt([anchor])
    }
    const onMenu = (e: Event) => {
      if (!pressedAnchor(e.target)) return
      e.stopPropagation()
      e.preventDefault()
    }
    const onMove = (e: Event) => setHovered(pressedAnchor(e.target) ?? undefined)
    const onLeave = () => setHovered(undefined)
    const listen = (at: EventTarget) => {
      for (const type of PRESSES) at.addEventListener(type, onPress, true)
      at.addEventListener("contextmenu", onMenu, true)
      at.addEventListener("pointermove", onMove, true)
      return () => {
        for (const type of PRESSES) at.removeEventListener(type, onPress, true)
        at.removeEventListener("contextmenu", onMenu, true)
        at.removeEventListener("pointermove", onMove, true)
      }
    }
    const unlisten = listen(view)
    const unlistenFrames = onStageIframes(view, listen)
    view.addEventListener("pointerleave", onLeave)
    // 囲んでいる間は、ステージの外へ動かしても・離しても受ける
    document.addEventListener("pointermove", onDrag, true)
    document.addEventListener("pointerup", onRelease)
    document.addEventListener("pointercancel", onCancel)
    view.classList.add(held)
    return () => {
      document.removeEventListener("pointermove", onDrag, true)
      document.removeEventListener("pointerup", onRelease)
      document.removeEventListener("pointercancel", onCancel)
      unlisten()
      unlistenFrames()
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
      {boxed && (
        <GhostArea>
          <div
            className={styles.box}
            style={{
              left: boxed.box.left,
              top: boxed.box.top,
              width: boxed.box.right - boxed.box.left,
              height: boxed.box.bottom - boxed.box.top,
            }}
          />
        </GhostArea>
      )}
    </>
  )
}
