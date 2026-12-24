// ツールボックスのビュー（ウィジェット toolbox）: ステージのブックのツールボックス（toolbox.ts）を横に並べる。出すツールが無いか、この窓が置けない（ビジターの窓）なら何も描かない。
// 押すとそのアイテムを置こうとし（もう一度押すと取り消す）、置こうとしているものは押されている見た目にする。
// シェイプパネルに並べるアイテムがあれば、「形」のボタンを 1 つ、並びの中（toolbox.ts の shapesButtonAt）に出す。押すと、その上に形のアイコンの格子（パネル）を開き、
// パネルが切られて見えなくなる所（窓の端など）にはみ出すなら、はみ出す分だけ左右にずらして開く。
// 形を押すとその形を置こうとして、パネルを閉じる（フッタメニューの中ならフッタメニューも下げる）。パネルの外を押すか Escape でも閉じる。
// 置いた所が狭くて入り切らなければ、入るだけを並べ、残りのツールとシェイプパネルの物を「その他のツール」の 1 つのパネルにまとめる。
// シェイプパネルのどれかを置こうとしている間は、「形」（まとめたときは「その他のツール」）のボタンを押されている見た目にする。
// 置くコマンドを認可ステップが止める間（ロック中など）は、ボタンを押せなくする（置こうとしているボタンは、取り消せるように押せるまま。「形」のボタンも同じ）

import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react"
import type { ItemId } from "../../../core/core-catalog"
import { NO_PAGE_TYPE, NO_PLACING, NO_STAGE, NOTHING_OPENED, shownType } from "../../../core/stage"
import { useMessages } from "../../../ui/i18n"
import { useStageHere } from "../../../ui/scope"
import { useCatalog, useInstance, useUiCatalog } from "../../../ui/store-context"
import { useActions, useStage } from "../../../ui/view-hooks"
import { useCloseFooterMenu } from "../footer-menu/footer-menu-context"
import { kit } from "../kit"
import { useLandmarkRef } from "../landmark/landmarks"
import { useOpenedInSight } from "../stand/use-opened-in-sight"
import { TOOLBOX_LANDMARK } from "../usage-tour/page-tour-landmarks"
import { useOpenUntilPressOutside } from "../utils/open-until-press-outside"
import { Tip } from "../utils/Tip"
import styles from "./ToolboxView.module.css"
import { panelOf, placesHere, shapesButtonAt, toolboxOf } from "./toolbox"
import { useCanPlace } from "./use-can-place"

export function ToolboxView() {
  const placing = useStageHere(st => (st && st.placing !== NO_PLACING ? st.placing.item : null))
  const { togglePlacing } = useActions()
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const canPlace = useCanPlace()
  const landmark = useLandmarkRef<HTMLDivElement>(TOOLBOX_LANDMARK.id)
  const stage = useStage()
  const shows = placesHere(useInstance())
  const edits = stage === NO_STAGE ? "items" : stage.edits
  const type = shownType(stage === NO_STAGE ? NOTHING_OPENED : stage.opened) // 開いているページのタイプ（ページを開いていなければ、何も出さない）
  const tools = type !== NO_PAGE_TYPE ? toolboxOf(catalog, type, edits) : []
  const panel = type !== NO_PAGE_TYPE ? panelOf(catalog, type, edits) : []
  const box = useRef<HTMLDivElement>(null)
  const room = useToolRoom(box, shows && tools.length + panel.length > 0)
  if (!shows || (tools.length === 0 && panel.length === 0)) return null
  const full = tools.length + (panel.length > 0 ? 1 : 0)
  const folds = room < full
  // 畳むときは、最後の 1 つを畳んだ物のボタンに使う
  const shown = folds ? tools.slice(0, Math.max(0, room - 1)) : tools
  const shapesAt = folds || type === NO_PAGE_TYPE ? shown.length : shapesButtonAt(catalog, type, edits)
  const pick = (id: ItemId) => {
    if (placing !== id) togglePlacing(id)
  }
  const buttons = (ids: readonly ItemId[]) =>
    ids.map(id => (
      <ToolButton
        key={id}
        id={id}
        className={styles.tool}
        pressed={placing === id}
        disabled={!canPlace && placing !== id}
        onClick={() => togglePlacing(id)}
      />
    ))
  return (
    <div
      ref={el => {
        box.current = el
        landmark(el)
      }}
      className={styles.toolbox}
      style={{ width: full * TOOL_STEP - TOOL_GAP }}
      role="toolbar"
      aria-label={t("Tools")}
    >
      {buttons(shown.slice(0, shapesAt))}
      {folds ? (
        <ToolPanel
          label={t("More tools")}
          icon={<MoreIcon />}
          items={[...tools.slice(shown.length), ...panel]}
          placing={placing}
          canPlace={canPlace}
          onPick={pick}
        />
      ) : (
        panel.length > 0 && (
          <ToolPanel
            label={t("Shapes")}
            icon={<ShapesIcon />}
            items={panel}
            placing={placing}
            canPlace={canPlace}
            onPick={pick}
          />
        )
      )}
      {buttons(shown.slice(shapesAt))}
    </div>
  )
}

// ボタン 1 つの幅と、ボタンの間（ToolboxView.module.css の .tool と .toolbox に合わせる）
const TOOL_GAP = 2
const TOOL_STEP = 32 + TOOL_GAP

// ツールボックス box に、ボタンをいくつ並べられるか。box は全部を並べる幅を望み、置いた所が狭ければ縮むので、縮んだ幅から数える
// （測れない所では、いくつでも並べられるとする）。shown は、ツールボックスを描いているか
function useToolRoom(box: RefObject<HTMLDivElement | null>, shown: boolean): number {
  const [room, setRoom] = useState(Number.POSITIVE_INFINITY)
  useLayoutEffect(() => {
    const el = box.current
    if (!shown || !el || typeof ResizeObserver === "undefined") return
    const measure = () => {
      const width = el.clientWidth
      if (width > 0) setRoom(Math.max(1, Math.floor((width + TOOL_GAP) / TOOL_STEP)))
    }
    measure()
    const seen = new ResizeObserver(measure)
    seen.observe(el)
    return () => seen.disconnect()
  }, [box, shown])
  return room
}

// アイテム 1 つのボタン（アイコンと、名前の読み上げと吹き出し）
function ToolButton({
  id,
  className,
  pressed,
  disabled,
  onClick,
}: {
  id: ItemId
  className: string | undefined
  pressed: boolean
  disabled: boolean
  onClick: () => void
}) {
  const t = useMessages(kit)
  const def = useCatalog().core.items.get(id)
  const icon = useUiCatalog().items.get(id)?.icon
  const title = def ? t(def.title) : id
  return (
    <Tip text={title} side="above" align="start">
      <button
        type="button"
        className={className}
        aria-label={title}
        aria-pressed={pressed}
        disabled={disabled}
        onClick={onClick}
      >
        {icon}
      </button>
    </Tip>
  )
}

// 押すと、その上にアイテム items のアイコンの格子を開くボタン（「形」と、入り切らない物をまとめた「その他のツール」）
function ToolPanel({
  label,
  icon,
  items,
  placing,
  canPlace,
  onPick,
}: {
  label: string
  icon: ReactNode
  items: readonly ItemId[]
  placing: string | null
  canPlace: boolean
  onPick: (id: ItemId) => void
}) {
  const close = useCloseFooterMenu()
  const ref = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useOpenUntilPressOutside(ref)
  useEffect(() => {
    if (!open) return
    // Escape はパネルを閉じるだけにする（キーの受け口より先に受け、置くのをやめるまで届かせない）
    const onEscape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing) return
      e.stopPropagation()
      setOpen(false)
    }
    window.addEventListener("keydown", onEscape, true)
    return () => window.removeEventListener("keydown", onEscape, true)
  }, [open, setOpen])
  const panel = useRef<HTMLFieldSetElement>(null)
  const { x: shift } = useOpenedInSight(ref, panel, open)
  const placingHere = placing !== null && items.includes(placing as ItemId)
  return (
    <div ref={ref} className={styles.panelHost}>
      <Tip text={label} side="above" align="start" off={open}>
        <button
          type="button"
          className={styles.tool}
          aria-label={label}
          aria-haspopup="true"
          aria-expanded={open}
          aria-pressed={placingHere}
          disabled={!canPlace && !placingHere}
          onClick={() => setOpen(o => !o)}
        >
          {icon}
        </button>
      </Tip>
      {open && (
        <fieldset ref={panel} className={styles.panel} style={{ left: shift }} aria-label={label}>
          {items.map(id => (
            <ToolButton
              key={id}
              id={id}
              className={styles.cell}
              pressed={placing === id}
              disabled={!canPlace && placing !== id}
              onClick={() => {
                onPick(id)
                setOpen(false)
                close?.()
              }}
            />
          ))}
        </fieldset>
      )}
    </div>
  )
}

// 「その他のツール」のアイコン: 上向きの山
function MoreIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 15l6-6 6 6" />
    </svg>
  )
}

// 「形」のアイコン: 四角と円を重ねた印
function ShapesIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="3" width="10" height="10" rx="1.5" />
      <circle cx="16" cy="16" r="5" />
    </svg>
  )
}
