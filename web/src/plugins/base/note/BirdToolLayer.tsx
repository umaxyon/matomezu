// 鳥ツールのレイヤー（ウィジェット bird-tool-layer）: 開いた所（ステージか、道具を使うスクリーン）の道具が鳥の間だけ、その中で押したのを、中の物より先に（capture で）受ける。
// 中の物は押されず（選ぶ・動かす・書く・範囲で囲むのどれもしない）、押して離した物か、その外側で一番近い、アンカーの付いた物 1 つのそばに AI に伝えるスタンドを出す。
// 押したまま少し動かすと（物の上からでもよい）、四角で囲み、全部入ったアンカーの付いた物（入れ子なら一番外の物だけ）に付けるスタンドを出す。
// 全部入る物が無ければ、四角を丸ごと含む一番内側のアンカーの付いた物に付ける。囲んでいる間は、付ける物に枠を重ねる。
// 四角で囲んだときは、四角の中の字を、伝言の本文の書き始めに引用で入れる（引用のままならマークでも示せる）。
// 乗せている物のうちアンカーの付いた物には、枠を重ねる。スタンドのレイヤーの中（スタンド・吹き出し）は受けず、いつもどおり押せる。
// 字のアンカー（ビューが字を描く要素。useAnchorTextRef）の中では、字を選ばせ（選び始めを止めない）、離したときに選んだ字があれば、そのスパンのそばにスタンドを出す（選んだ印は消す）。
// 選んだ字が無ければ（押しただけ）、字のアンカーの外と同じく押した物のそばに出す。アンカーの付いた物そのものをキーで押したとき（キーから起きた click）も、その物のそばに出す。
// アンカーの付いた物の右クリックでは、メニューを出さない（物の無い所はいつもどおり）。ホイールと右ボタンを押すのは受けない（中の物のスクロールと、紙をずらす・右プレスメニューを出すのは、いつもどおり）。
// ステージの中の iframe の文書で押したのも受ける（utils/iframes.tsx。iframe の中の物は別の窓の物なので、instanceof では見分けない）。
// レコードを名指したアンカーの付いた物なら、伝言はそのレコードに付ける。四角で囲んだ物にレコードを名指した物があれば、それが 1 つのレコードのときだけ、その物に付ける
// （レコードを名指さない物は除く。2 つ以上のレコードにまたがれば出さない）。
// どの道具の間も、ランドマーク bird-told の準備（TellPrepare）をステージのビューに結ぶ
import { useEffect, useRef, useState } from "react"
import { NO_STATE } from "../../../core/def/plugin-state"
import { useCommand } from "../../../ui/commands"
import { useT } from "../../../ui/i18n"
import { useReadPluginState, useResetPluginState } from "../../../ui/plugin-state-hooks"
import { useCatalog } from "../../../ui/store-context"
import { kit } from "../kit"
import { useLandmarkPrepare } from "../landmark/landmarks"
import type { ScreenAbout } from "../screen-record"
import {
  inAnchorText,
  useAnchorBookOf,
  useAnchorRecordOf,
  useChooseAnchors,
  useHeldRegions,
  useSpanOfRange,
} from "../stand/anchor-context"
import {
  anchoredAroundBox,
  anchoredAt,
  anchoredInBox,
  anchorsInBox,
  isAnchored,
  screenRangeIn,
} from "../stand/anchor-find"
import { ANCHOR_ATTR, type Anchored } from "../stand/anchor-table"
import { AnchorFrame } from "../stand/anchors"
import { inStandLayer } from "../stand/layer"
import { TOOL_SET } from "../tool-picker"
import { BIRD_BACK } from "../tool-switch/bird-back"
import { onToolView, pressesControl, TOOL_VIEW, useReadTool, WhileTool } from "../tool-switch/tool-layer"
import { BIRD_TOLD_LANDMARK, TELL_STAND_LANDMARK } from "../usage-tour/page-tour-landmarks"
import { GhostArea } from "../utils/GhostArea"
import { elementOf } from "../utils/iframes"
import type { ScreenBox } from "../utils/screen-box"
import styles from "./BirdToolLayer.module.css"
import { quoteOf, textInBox } from "./box-text"
import { isNewNote, NOTE_STAND } from "./note-stand"
import { BIRD_TOOL, TELL_AI, tellArgOf } from "./tell"

export function BirdToolLayer() {
  return (
    <>
      <TellPrepare />
      <WhileTool tool={BIRD_TOOL.id}>
        <Catcher />
      </WhileTool>
    </>
  )
}

// ビュー view の中で見えている物のうち、ほかの物を囲んでいない最初の物の id（無ければ undefined）
function firstThingIn(view: Element): string | undefined {
  return anchorsInBox(view, view.getBoundingClientRect()).find(id => {
    const el = view.querySelector(`[${ANCHOR_ATTR}="${CSS.escape(id)}"]`)
    return el !== null && anchorsInBox(view, el.getBoundingClientRect()).every(inside => inside === id)
  })
}

const STAGE = "[data-stage]"

// ランドマーク bird-told の準備: 鳥ツールに替えて、ステージのページの物 1 つに、AI に伝えるスタンドを開く（何も送らない）。
// 道具とスタンドは、離れると戻す。伝言を付けられない（参加した AI がいないなど）・見えている物が無い・もうスタンドが開いているなら、何もしない
function TellPrepare() {
  const marker = useRef<HTMLSpanElement>(null)
  const tell = useCommand(TELL_AI.id)
  const toBird = useCommand(TOOL_SET.id)
  const fromBird = useCommand(BIRD_BACK.id)
  const back = useRef(fromBird)
  back.current = fromBird
  const readTool = useReadTool()
  const readStand = useReadPluginState(kit, NOTE_STAND)
  const resetStand = useResetPluginState(kit, NOTE_STAND)
  const prepare = useLandmarkPrepare<HTMLElement>(
    BIRD_TOLD_LANDMARK.id,
    () => {
      const view = marker.current?.closest(STAGE)
      if (!view || !tell.enabled || readStand() !== NO_STATE) return () => {}
      const thing = firstThingIn(view)
      if (thing === undefined) return () => {}
      const wasBird = readTool() === BIRD_TOOL.id
      if (!wasBird) toBird.run(BIRD_TOOL.id)
      tell.run(thing)
      return () => {
        const stand = readStand()
        // 送り先はスタンドが自分で書き足すので、付けた物と本文が、開いたときのままかで見る
        const asOpened =
          stand !== NO_STATE &&
          isNewNote(stand) &&
          stand.text === "" &&
          stand.anchors.length === 1 &&
          stand.anchors[0] === thing
        if (asOpened) resetStand()
        if (!wasBird && readTool() === BIRD_TOOL.id) back.current.run()
      }
    },
    TELL_STAND_LANDMARK.id,
  )
  useEffect(() => {
    prepare(marker.current?.closest<HTMLElement>(STAGE) ?? null)
    return () => prepare(null)
  }, [prepare])
  return <span ref={marker} hidden />
}

// 押した要素 target が、鳥ツールの受ける所なら、そのアンカーの付いた物（アンカーの無い所なら null）。受けない所なら undefined
function pressedAnchor(target: EventTarget | null): Anchored | null | undefined {
  const el = elementOf(target)
  if (!el || inStandLayer(el)) return undefined
  const anchor = anchoredAt(el)
  // アンカーの外の操作（ペインの切り替えのツールバーなど）は、鳥ツールは受けず、いつもどおり押せる
  if (anchor === undefined && pressesControl(el)) return undefined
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

// 四角 box で付ける物: 全部入った物か、無ければ四角を丸ごと含む一番内側の物
function boxedAnchors(view: Element, box: ScreenBox): readonly Anchored[] {
  const inside = anchoredInBox(view, box)
  if (inside.length > 0) return inside
  const around = anchoredAroundBox(view, box)
  return around === undefined ? [] : [around]
}

// 画面（スクリーンかダイアログの定義）の題名を、利用者の言語で引く関数（画面レコードの題名にする）
function useScreenTitleOf(): (about: ScreenAbout) => string {
  const catalog = useCatalog()
  const t = useT()
  return about => {
    const title =
      about.kind === "screen" ? catalog.core.screens.get(about.id)?.title : catalog.store.dialogs.get(about.id)?.title
    return title === undefined ? about.id : t(title)
  }
}

function Catcher() {
  const tell = useCommand(TELL_AI.id)
  const anchorRecordOf = useAnchorRecordOf()
  const recordOf = useRef(anchorRecordOf)
  recordOf.current = anchorRecordOf
  const anchorBookOf = useAnchorBookOf()
  const bookOf = useRef(anchorBookOf)
  bookOf.current = anchorBookOf
  const chooseAnchors = useChooseAnchors()
  const choose = useRef(chooseAnchors)
  choose.current = chooseAnchors
  const [hovered, setHovered] = useState<Anchored | undefined>(undefined)
  const [boxed, setBoxed] = useState<{ box: ScreenBox; things: readonly Anchored[] } | undefined>(undefined)
  const marker = useRef<HTMLSpanElement>(null)
  const press = useRef(tell)
  press.current = tell
  const spanOfRange = useSpanOfRange()
  const spanOf = useRef(spanOfRange)
  spanOf.current = spanOfRange
  const heldRegions = useHeldRegions()
  const regions = useRef(heldRegions)
  regions.current = heldRegions
  const screenTitleOf = useScreenTitleOf()
  const titleOf = useRef(screenTitleOf)
  titleOf.current = screenTitleOf
  useEffect(() => {
    const view = marker.current?.closest(TOOL_VIEW)
    const held = styles.held
    if (!view || !held) return
    // 字のアンカーの中で押し始めた物（離すまで。字のアンカーの外で離しても、選んだ字を読む）
    let selecting: { anchor: Anchored | null; doc: Document } | null = null
    // 字のアンカーの外で押し始めた所と物（離すまで）と、四角で囲んでいるか
    let pressing: { x: number; y: number; anchor: Anchored | null; box: ScreenBox | null } | null = null
    // 押した（囲んだ）物 things のそばに出す（1 つなら、レコードを名指した物でなければ id のまま渡す）。quote は書き始めの本文
    const tellAt = (things: readonly Anchored[], quote = "") => {
      const ids = [...new Set(things.map(a => a.id))]
      const arg = tellArgOf(ids, recordOf.current, bookOf.current, quote)
      if (arg === null || !press.current.enabled) return
      choose.current(things)
      press.current.run(Array.isArray(arg) && arg.length === 1 ? (arg[0] as string) : arg)
    }
    const onDrag = (e: PointerEvent) => {
      if (!pressing) return
      const far = Math.hypot(e.clientX - pressing.x, e.clientY - pressing.y) > DRAG_FROM
      if (!pressing.box && !far) return
      pressing.box = boxOf(pressing, { x: e.clientX, y: e.clientY })
      setBoxed({ box: pressing.box, things: boxedAnchors(view, pressing.box) })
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
      const things = boxedAnchors(view, was.box)
      const quote = quoteOf(textInBox(view, was.box))
      if (things.length > 0) return tellAt(things, quote)
      // 物の無い所を囲めば、囲んだ所を含む画面に付ける
      const at = screenRangeIn(view, regions.current, was.box)
      if (at)
        press.current.run({
          screen: at.screen.about,
          title: titleOf.current(at.screen.about),
          range: { ...at.range, content: at.screen.content },
          ...(quote === "" ? {} : { quote }),
        })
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
        if (e.type === "pointerdown") {
          // 枠の代わりにその親で押し始めを受けたときも、選んだ字は枠の中にある
          const frame = el.querySelector<HTMLIFrameElement>(":scope > iframe")
          selecting = { anchor, doc: frame?.contentDocument ?? el.ownerDocument }
        }
        return
      }
      e.preventDefault() // 文字を選び始めない
      if (e.type === "pointerdown" && "pointerId" in e) {
        const p = e as PointerEvent
        pressing = { x: p.clientX, y: p.clientY, anchor, box: null }
      }
    }
    // 字のアンカーの中（文書 doc）で押して離したとき: 選んだ字のスパンか、無ければ押した物 anchor のそばに出す
    const pickText = (anchor: Anchored | null, doc: Document) => {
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
    const onMove = (e: Event) => {
      const at = pressedAnchor(e.target) ?? undefined
      setHovered(was => (was?.el === at?.el && was?.id === at?.id ? was : at))
    }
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
    const unlisten = onToolView(view, held, listen)
    view.addEventListener("pointerleave", onLeave)
    // 囲んでいる間は、ステージの外へ動かしても・離しても受ける
    document.addEventListener("pointermove", onDrag, true)
    document.addEventListener("pointerup", onRelease)
    document.addEventListener("pointercancel", onCancel)
    return () => {
      document.removeEventListener("pointermove", onDrag, true)
      document.removeEventListener("pointerup", onRelease)
      document.removeEventListener("pointercancel", onCancel)
      unlisten()
      view.removeEventListener("pointerleave", onLeave)
    }
  }, [])
  return (
    <>
      <span ref={marker} hidden />
      {hovered !== undefined && !boxed && (
        <AnchorFrame anchor={hovered.id} el={hovered.el} className={styles.hovered} />
      )}
      {boxed?.things.map((a, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: 同じ物を 2 か所に描いていれば id が重なる
        <AnchorFrame key={`${a.id} ${i}`} anchor={a.id} el={a.el} className={styles.hovered} />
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
