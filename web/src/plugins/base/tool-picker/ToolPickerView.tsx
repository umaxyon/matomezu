// 右プレスメニューのビュー（ウィジェット tool-picker）: 右プレスメニューを開ける所（ステージか、ステージを並べないスクリーン。store/picker.ts）で右ボタンを押し続けると、押している間はポインタの周りに輪が満ちていき、
// 利用者の設定の長押しの時間（hold.ts）で、その所の道具の組の道具（その所には無い道具を除く）のアイコンを、ポインタを真ん中にした輪に並べて出す（store/picker.ts）。
// 押し続けている間に MOVE_SLOP より動いたら取り消す。長押しで出したら、右クリックのメニューは出さない（右クリックのメニューと右プレスメニューは、片方を開くともう片方を閉じる）。Space（コマンド tool-picker）でも開く。
// 出ている間は画面に薄い幕を掛けてほかの操作を止める。アイコンを押すとその道具にして閉じる。
// 輪の下側には、UI マッピングの pickerMenu の右プレスボタンを同じ丸で並べる（押すと閉じてからそのコマンドを行う。置き方は layout.ts）。
// 道具を並べない所（郵便・書庫の画面、ページを開いていないステージ、印刷プレビューのステージ）でも、右プレスボタンが出ていれば、ボタンだけをポインタの下に並べて開く。
// アイコンの外を押す・閉じるキー（tool-picker-close。既定は Escape と Space）・並びから離れる・窓の大きさが変わる・窓から焦点が外れると、何もせずに閉じる。
// アイコンはポインタの位置から回りながら広がり、乗ると輪の外側に名前を出す（tipSide）。輪の上（入らなければ下）には、ミニマップ（base/minimap の MinimapView）と、
// その下に拡大縮小の帯（base/zoom の ZoomBar）を一緒に出し、少し遅れて浮かび上がらせる（紙が収まっていても出す。ミニマップを出さないステージ（base/minimap の minimapShown）と、入らないときは出さない。置き方は layout.ts）。
// 離れたかはアイコンとミニマップを合わせた枠から測る（ボタンを押している間は、離れても閉じない。四角をドラッグするため）。押し続けの途中の様子と最後のポインタの位置だけはビューに持つ
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useShallow } from "zustand/react/shallow"
import type { ToolId } from "../../../core/catalog"
import type { Point } from "../../../core/geom"
import { NO_STAGE } from "../../../core/stage"
import { NO_TOOL, toolDef } from "../../../core/tools"
import { bookScreenCurrent, screenOf, shownScreens, stageIn } from "../../../core/window"
import { commandDef, pickerOpenableAt } from "../../../store/commands"
import { openedAt } from "../../../store/dialogs"
import { dialogToolAt, pickerToolSetAt } from "../../../store/picker"
import { dialogToolNow, dialogToolUsable, toolAt, toolUsableAt } from "../../../store/tools-at"
import { useCommand } from "../../../ui/commands"
import { suppressContextMenu } from "../../../ui/context-menu"
import { editableOf } from "../../../ui/editable"
import { useMessages } from "../../../ui/i18n"
import type { PickerMenuCommandId } from "../../../ui/layout"
import { usePickerButtons } from "../../../ui/menu"
import { ActsOnScope } from "../../../ui/scope"
import {
  useActor,
  useCatalog,
  useControlCenter,
  useInstance,
  useMatomezuState,
  useStoreActions,
  useUiCatalog,
} from "../../../ui/store-context"
import { useShownToolsAt } from "../../../ui/tool-place"
import { useUserSetting } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { MINIMAP_SIZE } from "../minimap/geometry"
import { MinimapView } from "../minimap/MinimapView"
import { minimapShown } from "../minimap/shown"
import { BIRD_TOOL } from "../note"
import { useSurfaceTold } from "../scroll-surface/surface"
import { stageElement } from "../utils/stage-element"
import { ZoomBar } from "../zoom/ZoomBar"
import { TOOL_SET } from "."
import { holdMsOf, TOOL_PICKER_HOLD } from "./hold"
import { ICON, leftPicker, NO_MAP, type PickerLayout, pickerLayout } from "./layout"
import styles from "./ToolPickerView.module.css"

const MOVE_SLOP = 5 // 長押しを取り消さない動きの遊び（px）
const RING_R = 14 // 押している間の輪の半径
const RING_SHOW = 120 // 輪を出し始めるまで（ふつうの右クリックで輪がちらつかないように）
// ミニマップの台の大きさ: 絵の枠に、台の内側の余白（6px）と線（1px）、拡大縮小の帯（上の間 6px と高さ 20px）を足す（ToolPickerView.module.css の .map と合わせる）
const MAP_CARD = { w: MINIMAP_SIZE.w + 14, h: MINIMAP_SIZE.h + 14 + 26 }
const NO_BUTTONS: readonly PickerMenuCommandId[] = []

// 右ボタンの押し続け（stage は押した所: ステージか、ステージを並べないスクリーン）
interface Press {
  stage: string
  start: Point
  at: Point
  timer: number
}

export function ToolPickerView() {
  const { openPicker, closeContextMenu } = useStoreActions()
  const last = useRef<Point | null>(null)
  const press = useRef<Press | null>(null)
  const [ring, setRing] = useState<Point | null>(null)
  // 長押しで開ける所（ダイアログも右プレスメニューも開いていないときの、右プレスメニューを開ける所: store/picker.ts）: ブックスクリーンがカレントスクリーンなら、そのステージ。
  // ほかに、見せているステージを並べないスクリーン。押したときに読むので ref に写す
  const catalog = useCatalog().core
  const defs = useInstance()
  const pressable = useMatomezuState(
    useShallow(s => {
      if (s.picker !== null) return []
      // ダイアログが開いている間は、ダイアログの中で道具を問う所だけ（押すのはダイアログの枠の中）
      if (s.dialog !== null) {
        const at = dialogToolAt(catalog, s, s.dialog)
        return at !== null && pickerOpenableAt(defs, s, at) ? [at] : []
      }
      const stages = bookScreenCurrent(s.window) ? screenOf(s.window).stages.map(st => st.id) : []
      const plain = shownScreens(catalog, s.window).filter(id => s.window.screens.some(x => x.id === id && !x.stages))
      return [...stages, ...plain].filter(at => pickerOpenableAt(defs, s, at))
    }),
  )
  const pressableRef = useRef(pressable)
  pressableRef.current = pressable
  const holdMs = holdMsOf(useUserSetting(TOOL_PICKER_HOLD.id))
  const holdRef = useRef(holdMs)
  holdRef.current = holdMs

  useEffect(() => {
    const end = () => {
      if (press.current) clearTimeout(press.current.timer)
      press.current = null
      setRing(null)
    }
    const onDown = (e: PointerEvent) => {
      if (e.button !== 2 || e.pointerType !== "mouse") return
      end()
      const target = e.target instanceof Element ? e.target : null
      if (!target || editableOf(target)) return
      // ダイアログが開いていれば、その枠の中ならダイアログの中で道具を問う所。ほかは、ステージの中ならそのステージ、
      // ステージを並べないスクリーンの中ならそのスクリーン（どちらでもない所、サイドパネルなどでは開かない）
      const stage = dialogOpen()
        ? target.closest("dialog[data-dialog-frame]") && pressableRef.current[0]
        : (target.closest("[data-stage]")?.getAttribute("data-stage") ??
          target.closest("[data-screen]")?.getAttribute("data-screen"))
      if (!stage || !pressableRef.current.includes(stage)) return
      const at = { x: e.clientX, y: e.clientY }
      const timer = window.setTimeout(() => {
        const p = press.current
        if (!p || p.timer !== timer) return
        end()
        suppressContextMenu()
        closeContextMenu()
        openPicker(p.stage, p.at)
      }, holdRef.current)
      press.current = { stage, start: at, at, timer }
      setRing(at)
    }
    const onMove = (e: PointerEvent) => {
      last.current = { x: e.clientX, y: e.clientY }
      const p = press.current
      if (!p) return
      p.at = last.current
      if (Math.hypot(p.at.x - p.start.x, p.at.y - p.start.y) > MOVE_SLOP) end()
      else setRing(p.at)
    }
    const onUp = (e: MouseEvent) => {
      if (e.button === 2) end()
    }
    // 窓から焦点が外れたら取り消す（HTML のページの iframe の中を押して、焦点が窓の中の iframe へ移っただけなら続ける）
    const onBlur = () => {
      if (!document.hasFocus()) end()
    }
    window.addEventListener("pointerdown", onDown, true)
    window.addEventListener("pointermove", onMove, { passive: true })
    window.addEventListener("mouseup", onUp)
    window.addEventListener("blur", onBlur)
    return () => {
      end()
      window.removeEventListener("pointerdown", onDown, true)
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("mouseup", onUp)
      window.removeEventListener("blur", onBlur)
    }
  }, [openPicker, closeContextMenu])

  return (
    <>
      {ring && <InDialog>{<Ring at={ring} holdMs={holdMs} />}</InDialog>}
      <PickerScope>
        <InDialog>
          <Picker last={last} />
        </InDialog>
      </PickerScope>
    </>
  )
}

// 開いているダイアログの枠（無ければ null）
const dialogOpen = (): HTMLDialogElement | null => document.querySelector("dialog[data-dialog-frame][open]")

// ダイアログが開いていれば、その枠の中に描く（モーダルのダイアログの外は、その下になって押せない）
function InDialog({ children }: { children: ReactNode }) {
  const open = useMatomezuState(s => s.dialog !== null)
  const host = open ? dialogOpen() : null
  return host ? createPortal(children, host) : children
}

// 押している間の輪（真上から満ちる）
function Ring({ at, holdMs }: { at: Point; holdMs: number }) {
  const size = RING_R * 2 + 6
  const len = 2 * Math.PI * RING_R
  return (
    <svg
      className={styles.ring}
      width={size}
      height={size}
      style={{ left: at.x - size / 2, top: at.y - size / 2, ["--len" as string]: len }}
      aria-hidden="true"
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={RING_R}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{
          strokeDasharray: len,
          animationDelay: `${RING_SHOW}ms`,
          animationDuration: `${holdMs - RING_SHOW}ms`,
        }}
      />
    </svg>
  )
}

// 右プレスメニューを開いた所（ステージか、ステージを並べないスクリーン）を、中の物の操作の向け先にする（開いていなければ、窓のまま）
function PickerScope({ children }: { children: ReactNode }) {
  const opened = useMatomezuState(s => (s.picker ? openedAt(s.picker) : undefined))
  return opened === undefined ? children : <ActsOnScope at={opened}>{children}</ActsOnScope>
}

// 開いている右プレスメニュー。出す所は開いたときの値（無ければ最後のポインタの位置。ステージの外なら真ん中。ステージを並べないスクリーンなら最後のポインタの位置で、無ければ窓の真ん中）
function Picker({ last }: { last: { current: Point | null } }) {
  const t = useMessages(kit)
  const asked = useMatomezuState(s => s.picker?.at ?? null)
  const place = useMatomezuState(s => (s.picker ? openedAt(s.picker) : undefined))
  // 開いたステージ（ステージを並べないスクリーンで開いたなら undefined）
  const opened = useMatomezuState(s =>
    s.picker && s.picker.stage !== NO_STAGE ? stageIn(s.window, s.picker.stage) : undefined,
  )
  const catalog = useCatalog().core
  const told = useSurfaceTold()
  const actor = useActor()
  const controlCenter = useControlCenter()
  const toolIcons = useUiCatalog().toolIcons
  const set = useMatomezuState(s => (place ? pickerToolSetAt(catalog, s, place) : null))
  // ダイアログの上で開いたなら道具だけを並べ、使えるかはダイアログの中の道具として問う（store/tools-at.ts の dialogToolUsable）
  const overDialog = useMatomezuState(s => s.picker?.overDialog ?? false)
  const current =
    useMatomezuState(s =>
      place ? (overDialog ? dialogToolNow : toolAt)(catalog, controlCenter, s, place, actor) : null,
    ) ?? NO_TOOL
  // 出す道具（その所には無い道具を除く）と、そのうち組が自分で並べた道具の数
  const shownTools = useShownToolsAt((set && place) || null)
  const picks = shownTools.tools
  // 使えない道具（usable が使えないと答えるか、ステージなら開いているページで、スクリーンなら道具を問うレコードで、行うアクションをどれも認可ステップに止められる）。並びを文字で比べて、変わったときだけ描き直す
  const unusable = useMatomezuState(s => {
    if (!place) return ""
    const usable = (overDialog ? dialogToolUsable : toolUsableAt)(catalog, controlCenter, s, place, actor)
    return picks.filter(tool => !usable(tool)).join("\n")
  }).split("\n")
  const { closePicker } = useStoreActions()
  const setTool = useCommand(TOOL_SET.id)
  // 右プレスボタン（UI マッピングの pickerMenu のうち、開いた所で今出すコマンド）。並べる数は開いたときに決める
  const defs = useInstance()
  const shownButtons = usePickerButtons(place)
  const buttons = overDialog ? NO_BUTTONS : shownButtons
  // 名前を出す物（道具のアイコンの番号か、右プレスボタンのコマンド）
  const [hover, setHover] = useState<number | PickerMenuCommandId | null>(null)
  const faces = useRef<(HTMLSpanElement | null)[]>([])
  const mapRef = useRef<HTMLDivElement>(null)
  const stage = opened?.id
  // biome-ignore lint/correctness/useExhaustiveDependencies: 出す所と並べ方は、開いたときに 1 度だけ決める
  const placed = useMemo(() => {
    if (!place) return null
    let at = asked
    if (!at && stage) {
      const r = stageElement(stage)?.getBoundingClientRect()
      const p = last.current
      const inside = r && p && p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom
      at = inside ? p : r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: 0, y: 0 }
    }
    if (!at) at = last.current ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 }
    // ミニマップは道具と一緒に出す（道具を並べない所では出さない）
    const card = picks.length > 0 && !overDialog && opened && minimapShown(catalog, opened, told) ? MAP_CARD : NO_MAP
    const view = { w: window.innerWidth, h: window.innerHeight }
    const tools = { n: picks.length, own: shownTools.own }
    return { at, layout: pickerLayout(at, tools, buttons.length, card, view) }
  }, [place])

  useEffect(() => {
    if (!placed) return
    const onMove = (e: PointerEvent) => {
      if (e.buttons !== 0) return
      if (leftPicker(placed.layout, { x: e.clientX, y: e.clientY })) closePicker()
    }
    const onWheel = (e: WheelEvent) => e.preventDefault()
    window.addEventListener("pointermove", onMove)
    window.addEventListener("wheel", onWheel, { capture: true, passive: false })
    window.addEventListener("resize", closePicker)
    window.addEventListener("blur", closePicker)
    return () => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("wheel", onWheel, { capture: true })
      window.removeEventListener("resize", closePicker)
      window.removeEventListener("blur", closePicker)
    }
  }, [placed, closePicker])

  // アイコンの見た目はポインタの位置から、回りながら定位置へ広がる。押せる所は初めから定位置のまま動かない
  // （広がる前に押しても、ポインタの所なら外を押したことになる）。ミニマップは、アイコンが広がり終わる頃に浮かび上がる
  useLayoutEffect(() => {
    if (!placed) return
    const slots = [...placed.layout.slots, ...placed.layout.buttons]
    faces.current.forEach((el, i) => {
      const slot = slots[i]
      if (!el || !slot || typeof el.animate !== "function") return
      const dx = placed.at.x - (slot.x + ICON / 2)
      const dy = placed.at.y - (slot.y + ICON / 2)
      el.animate(
        [
          { transform: `translate(${dx}px, ${dy}px) rotate(-180deg) scale(0.3)`, opacity: 0 },
          { transform: "none", opacity: 1 },
        ],
        { duration: 200, delay: i * 35, easing: "cubic-bezier(0.2, 0.8, 0.3, 1.1)", fill: "backwards" },
      )
    })
    const map = mapRef.current
    if (map && typeof map.animate === "function")
      map.animate(
        [
          { transform: "scale(0.96)", opacity: 0 },
          { transform: "none", opacity: 1 },
        ],
        {
          duration: 160,
          delay: 120,
          easing: "ease-out",
          fill: "backwards",
        },
      )
  }, [placed])

  if (!place || !placed) return null
  const { layout } = placed
  const pick = (tool: ToolId) => {
    closePicker()
    if (tool !== current) setTool.run(tool)
  }
  const buttonAt = (id: PickerMenuCommandId) => layout.buttons[buttons.indexOf(id)]
  const tip = hover === null ? null : ((typeof hover === "number" ? layout.slots[hover] : buttonAt(hover)) ?? null)
  const hovered = hover === null ? undefined : typeof hover === "number" ? picks[hover] : hover
  const hoveredTitle =
    hovered === undefined
      ? undefined
      : typeof hover === "number"
        ? toolDef(catalog, hovered as ToolId).title
        : commandDef(defs, hovered as PickerMenuCommandId).title
  return (
    <div
      className={styles.overlay}
      role="toolbar"
      aria-label={t("Right-press menu")}
      data-picker
      onPointerDown={e => {
        if (e.target !== e.currentTarget) return
        if (e.button === 2) suppressContextMenu()
        closePicker()
      }}
    >
      {picks.map((tool, i) => {
        const slot = layout.slots[i]
        if (!slot) return null
        return (
          <button
            key={tool}
            type="button"
            className={styles.button}
            aria-label={t(toolDef(catalog, tool).title)}
            aria-pressed={current === tool}
            disabled={unusable.includes(tool)}
            style={{ left: slot.x, top: slot.y, width: ICON, height: ICON }}
            onClick={() => pick(tool)}
            onPointerMove={() => setHover(i)}
            onPointerLeave={() => setHover(null)}
          >
            <span
              ref={el => {
                faces.current[i] = el
              }}
              className={styles.face}
              data-bird={tool === BIRD_TOOL.id || undefined}
            >
              {toolIcons.get(tool)}
            </span>
          </button>
        )
      })}
      {layout.map && (
        <div
          ref={mapRef}
          className={styles.map}
          data-minimap="picker"
          style={{
            left: layout.map.x,
            top: layout.map.y,
            width: layout.map.w,
            height: layout.map.h,
            ["--map-w" as string]: `${MINIMAP_SIZE.w}px`,
            ["--map-h" as string]: `${MINIMAP_SIZE.h}px`,
          }}
        >
          <MinimapView width={MINIMAP_SIZE.w} height={MINIMAP_SIZE.h} className={styles.mapView} />
          <ZoomBar />
        </div>
      )}
      {buttons.map((id, i) => {
        const slot = buttonAt(id)
        if (!slot) return null
        return (
          <PickerButton
            key={id}
            id={id}
            slot={slot}
            face={el => {
              faces.current[picks.length + i] = el
            }}
            onHover={over => setHover(over ? id : null)}
          />
        )
      })}
      {tip && hoveredTitle !== undefined && (
        <div
          className={styles.tip}
          data-side={tipSide(layout, tip, placed.at)}
          style={tipPlace(layout, tip, placed.at)}
        >
          {t(hoveredTitle)}
        </div>
      )}
    </div>
  )
}

// 右プレスボタン 1 つ（道具のアイコンと同じ丸と色。押されている状態はコマンドの active、押せるかは enabled）。押すと右プレスメニューを閉じてからコマンドを行う
function PickerButton(props: {
  id: PickerMenuCommandId
  slot: Point
  face: (el: HTMLSpanElement | null) => void
  onHover: (over: boolean) => void
}) {
  const t = useMessages(kit)
  const command = useCommand(props.id)
  const icon = useUiCatalog().commandIcons.get(props.id)
  const { closePicker } = useStoreActions()
  return (
    <button
      type="button"
      className={styles.button}
      data-menu-command={props.id}
      aria-label={t(command.title)}
      aria-pressed={command.active}
      disabled={!command.enabled}
      style={{ left: props.slot.x, top: props.slot.y, width: ICON, height: ICON }}
      onClick={() => {
        closePicker()
        command.run()
      }}
      onPointerMove={() => props.onHover(true)}
      onPointerLeave={() => props.onHover(false)}
    >
      <span ref={props.face} className={styles.face}>
        {icon ?? t(command.title)}
      </span>
    </button>
  )
}

// 名前を出す側: 輪なら輪の外側で、真ん中から左右にずれたアイコンは横（上のミニマップに重ねない）、真上・真下のアイコンは上か下。
// ボタンだけの横 1 列なら、ポインタ at のある側
function tipSide(layout: PickerLayout, slot: Point, at: Point): "above" | "below" | "left" | "right" {
  const center = layout.center
  if (!center) return slot.y < at.y ? "below" : "above"
  const dx = slot.x + ICON / 2 - center.x
  if (Math.abs(dx) >= ICON / 2) return dx > 0 ? "right" : "left"
  return slot.y + ICON / 2 < center.y ? "above" : "below"
}

// 名前の位置（出す側の、アイコンの辺の真ん中から間を空けた所）
function tipPlace(layout: PickerLayout, slot: Point, at: Point) {
  const g = 6
  switch (tipSide(layout, slot, at)) {
    case "right":
      return { left: slot.x + ICON + g, top: slot.y + ICON / 2 }
    case "left":
      return { left: slot.x - g, top: slot.y + ICON / 2 }
    case "below":
      return { left: slot.x + ICON / 2, top: slot.y + ICON + g }
    case "above":
      return { left: slot.x + ICON / 2, top: slot.y - g }
  }
}
