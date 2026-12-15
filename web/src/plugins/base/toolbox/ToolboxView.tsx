// ツールボックスのビュー（ウィジェット toolbox）: ステージのブックのツールボックス（toolbox.ts）を横に並べる。出すツールが無いか、この窓が置けない（ビジターの窓）なら何も描かない。
// 押すとそのアイテムを置こうとし（もう一度押すと取り消す）、置こうとしているものは押されている見た目にする。
// シェイプパネルに並べるアイテムがあれば、最後に「形」のボタンを 1 つ出す。押すと、その上に形のアイコンの格子（パネル）を開き、
// パネルが切られて見えなくなる所（窓の端など）にはみ出すなら、はみ出す分だけ左右にずらして開く。
// 形を押すとその形を置こうとして、パネルを閉じる（フッタメニューの中ならフッタメニューも下げる）。パネルの外を押すか Escape でも閉じる。
// シェイプパネルのどれかを置こうとしている間は、「形」のボタンを押されている見た目にする。
// 置くコマンドを認可ステップが止める間（ロック中など）は、ボタンを押せなくする（置こうとしているボタンは、取り消せるように押せるまま。「形」のボタンも同じ）

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import type { ItemId } from "../../../core/core-catalog"
import { NO_PAGE_TYPE, NO_PLACING, NO_STAGE, NOTHING_OPENED, shownType } from "../../../core/stage"
import { useMessages } from "../../../ui/i18n"
import { useStageHere } from "../../../ui/scope"
import { useCatalog, useInstance, useUiCatalog } from "../../../ui/store-context"
import { useActions, useStage } from "../../../ui/view-hooks"
import { useCloseFooterMenu } from "../footer-menu/footer-menu-context"
import { kit } from "../kit"
import { useLandmarkRef } from "../landmark/landmarks"
import { seenBoxIn } from "../stand/seen-box"
import { TOOLBOX_LANDMARK } from "../usage-tour/page-tour-landmarks"
import { fitInside } from "../utils/fit"
import { useOpenUntilPressOutside } from "../utils/open-until-press-outside"
import styles from "./ToolboxView.module.css"
import { panelOf, placesHere, toolboxOf } from "./toolbox"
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
  if (!shows || (tools.length === 0 && panel.length === 0)) return null
  return (
    <div ref={landmark} className={styles.toolbox} role="toolbar" aria-label={t("Tools")}>
      {tools.map(id => (
        <ToolButton
          key={id}
          id={id}
          className={styles.tool}
          pressed={placing === id}
          disabled={!canPlace && placing !== id}
          onClick={() => togglePlacing(id)}
        />
      ))}
      {panel.length > 0 && (
        <ShapePanel
          items={panel}
          placing={placing}
          canPlace={canPlace}
          onPick={id => {
            if (placing !== id) togglePlacing(id)
          }}
        />
      )}
    </div>
  )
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
    <button
      type="button"
      className={className}
      aria-label={title}
      title={title}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      {icon}
    </button>
  )
}

// 「形」のボタンと、その上に開くパネル
function ShapePanel({
  items,
  placing,
  canPlace,
  onPick,
}: {
  items: readonly ItemId[]
  placing: string | null
  canPlace: boolean
  onPick: (id: ItemId) => void
}) {
  const t = useMessages(kit)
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
  const [shift, setShift] = useState(0)
  useLayoutEffect(() => {
    if (open) setShift(shiftInto(panel.current))
    else setShift(0)
  }, [open])
  const placingHere = placing !== null && items.includes(placing as ItemId)
  return (
    <div ref={ref} className={styles.panelHost}>
      <button
        type="button"
        className={styles.tool}
        aria-label={t("Shapes")}
        title={t("Shapes")}
        aria-haspopup="true"
        aria-expanded={open}
        aria-pressed={placingHere}
        disabled={!canPlace && !placingHere}
        onClick={() => setOpen(o => !o)}
      >
        <ShapesIcon />
      </button>
      {open && (
        <fieldset ref={panel} className={styles.panel} style={{ left: shift }} aria-label={t("Shapes")}>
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

// ボタンの左にそろえて開いたパネル el を、見えている所（切る箱と画面の重なり）に収めるために左右へずらす幅（入り切らなければ左をそろえる）
function shiftInto(el: HTMLElement | null): number {
  if (!el) return 0
  const r = el.getBoundingClientRect()
  const seen = seenBoxIn(el, document.documentElement, {
    within: { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight },
  })
  if (!seen) return 0
  const at = fitInside({ x: r.left - seen.left, y: 0 }, { w: r.width, h: 0 }, { w: seen.right - seen.left, h: 0 })
  return at.x + seen.left - r.left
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
