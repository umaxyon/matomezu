// 開いている右プレスメニュー（ToolPickerView が置く）: 開いた所の道具の組の道具（その所には無い道具を除く）のアイコンを、ポインタを真ん中にした輪に並べ、輪の下側に右プレスボタン（PickerButton）、
// 輪の上（入らなければ下）にミニマップ（base/minimap の MinimapView）と拡大縮小の帯（base/zoom の ZoomBar）を一緒に出す（置き方は layout.ts）。
// アイコンはポインタの位置から回りながら広がり、乗ると輪の外側に名前を出す（tipSide）。ミニマップは少し遅れて浮かび上がらせる（紙が収まっていても出す。ミニマップを出さないステージ（base/minimap の minimapShown）と、入らないときは出さない）。
// アイコンを押すとその道具にして閉じる。アイコンの外を押す・並びから離れる（アイコンとミニマップを合わせた枠から測る。ボタンを押している間は、離れても閉じない。四角をドラッグするため）・窓の大きさが変わる・窓から焦点が外れると、何もせずに閉じる

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { ToolId } from "../../../core/catalog"
import type { Point } from "../../../core/geom"
import { NO_STAGE } from "../../../core/stage"
import { NO_TOOL, toolDef } from "../../../core/tools"
import { stageIn } from "../../../core/window"
import { commandDef } from "../../../store/commands"
import { openedAt } from "../../../store/dialogs"
import { pickerToolSetAt } from "../../../store/picker"
import { toolAt, toolUsableAt } from "../../../store/tools-at"
import { useCommand } from "../../../ui/commands"
import { suppressContextMenu } from "../../../ui/context-menu"
import { useMessages } from "../../../ui/i18n"
import type { PickerMenuCommandId } from "../../../ui/layout"
import { usePickerButtons } from "../../../ui/menu"
import { useReadPluginState } from "../../../ui/plugin-state-hooks"
import {
  useActor,
  useCatalog,
  useControlCenter,
  useInstance,
  useMatomezuState,
  useReadState,
  useStoreActions,
  useUiCatalog,
} from "../../../ui/store-context"
import { useShownToolsAt } from "../../../ui/tool-place"
import { kit } from "../kit"
import { useLandmarkRef } from "../landmark/landmarks"
import { MINIMAP_SIZE } from "../minimap/geometry"
import { MinimapView } from "../minimap/MinimapView"
import { minimapShown } from "../minimap/shown"
import { BIRD_TOOL } from "../note"
import { useSurfaceTold } from "../scroll-surface/surface"
import { RIGHT_PRESS_MENU_LANDMARK } from "../usage-tour/page-tour-landmarks"
import { stageElement } from "../utils/stage-element"
import { ZoomBar } from "../zoom/ZoomBar"
import { TOOL_SET } from "."
import { HELD_PICKER } from "./held"
import { ICON, leftPicker, NO_MAP, pickerBox, pickerLayout, tipPlace, tipSide } from "./layout"
import { PickerButton } from "./PickerButton"
import styles from "./ToolPickerView.module.css"

// ミニマップの台の大きさ: 絵の枠に、台の内側の余白（6px）と線（1px）、拡大縮小の帯（上の間 6px と高さ 20px）を足す（ToolPickerView.module.css の .map と合わせる）
const MAP_CARD = { w: MINIMAP_SIZE.w + 14, h: MINIMAP_SIZE.h + 14 + 26 }
const NO_BUTTONS: readonly PickerMenuCommandId[] = []

// 開いている右プレスメニュー。出す所は開いたときの値（無ければ最後のポインタの位置。ステージの外なら真ん中。ステージを並べないスクリーンなら最後のポインタの位置で、無ければ窓の真ん中）
export function Picker({ last }: { last: { current: Point | null } }) {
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
  // ダイアログの上で開いたなら道具だけを並べる
  const overDialog = useMatomezuState(s => s.picker?.overDialog ?? false)
  const current = useMatomezuState(s => (place ? toolAt(catalog, controlCenter, s, place, actor) : null)) ?? NO_TOOL
  // 出す道具（その所には無い道具を除く）と、そのうち組が自分で並べた道具の数
  const shownTools = useShownToolsAt((set && place) || null)
  const picks = shownTools.tools
  // 使えない道具（usable が使えないと答えるか、ステージなら開いているページで、スクリーンなら道具を問うレコードで、行うアクションをどれも認可ステップに止められる）。並びを文字で比べて、変わったときだけ描き直す
  const unusable = useMatomezuState(s => {
    if (!place) return ""
    const usable = toolUsableAt(catalog, controlCenter, s, place, actor)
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
  // biome-ignore lint/correctness/useExhaustiveDependencies: 出す所と並べ方は、開いたとき（開き直して所が変わったときも）に 1 度だけ決める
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
  }, [place, asked])

  const state = useReadState()
  const heldAt = useReadPluginState(kit, HELD_PICKER)
  const landmark = useLandmarkRef<HTMLDivElement>(RIGHT_PRESS_MENU_LANDMARK.id)

  useEffect(() => {
    if (!placed) return
    // ランドマークの準備が持っている間は、自分から閉じない。持つ側が開き直すと、描き直す前に所が変わるので、描いた所でなく今の状態と比べる
    const held = () => {
      const at = heldAt()
      return at !== undefined && at === state().picker?.at
    }
    const onMove = (e: PointerEvent) => {
      if (e.buttons !== 0 || held()) return
      if (leftPicker(placed.layout, { x: e.clientX, y: e.clientY })) closePicker()
    }
    const onWheel = (e: WheelEvent) => e.preventDefault()
    const leave = () => {
      if (!held()) closePicker()
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("wheel", onWheel, { capture: true, passive: false })
    window.addEventListener("resize", leave)
    window.addEventListener("blur", leave)
    return () => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("wheel", onWheel, { capture: true })
      window.removeEventListener("resize", leave)
      window.removeEventListener("blur", leave)
    }
  }, [placed, closePicker, heldAt, state])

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
  const box = pickerBox(layout)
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
      {box && (
        <div
          ref={landmark}
          className={styles.whole}
          style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
          aria-hidden
        />
      )}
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
