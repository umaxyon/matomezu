// ライフラインの絵と色のスタンド: 選んでいる間（その場の編集 LOOK_PICK）、名前の箱のすぐ下に立ち、絵（列挙 lifeline-icon の値）と「絵なし」、
// ページのテーマの代表色・「なし」・好きな色（base の ColorPicker）を並べる。絵は押すとすぐ替え、開いたまま。代表色と「なし」は塗って閉じる。
// 好きな色は選んでいる間はビューに持ち、閉じるときに塗る。外を押すと閉じ、Esc は好きな色を塗らずに閉じる
import { useEffect, useRef, useState } from "react"
import { enumValuesOf } from "../../../../plugin-api"
import {
  useActions,
  useAllowed,
  useCoreCatalog,
  useMessages,
  usePerform,
  useUiCatalog,
} from "../../../../plugin-api/ui"
import { refusalMessage } from "../../../base"
import { ColorPicker, NO_COLOR, onPressAnywhere, Stand, type Swatch } from "../../../base/ui"
import { LIFELINE_UPDATE } from "../actions"
import { kit } from "../kit"
import { LIFELINE_ICON_ID } from "../lifeline-icon"
import type { Lifeline } from "../steps"
import styles from "./LookStand.module.css"

export function LookStand({
  page,
  lifeline,
  swatches,
}: {
  page: string
  lifeline: Lifeline
  swatches: { palette: readonly Swatch[]; none: string }
}) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const icons = useUiCatalog().enumValueIcons
  const perform = usePerform()
  const { setEditing, showToast } = useActions()
  const allowed = useAllowed(LIFELINE_UPDATE.id, { page }).ok
  const [picked, setPicked] = useState<{ color: string | undefined } | null>(null) // 好きな色で選んでいる色（閉じるときに塗る）
  const ref = useRef<HTMLDivElement>(null)

  const write = (patch: { icon?: string | null; color?: string | null }) => {
    const done = perform(LIFELINE_UPDATE.id, { lifeline: lifeline.id, ...patch }, { page })
    if (!done.ok)
      showToast({ kind: "warn", message: refusalMessage(catalog, done, kit.message("Does not fit on the paper")) })
  }
  const choose = (color: string | undefined) => {
    write({ color: color ?? null })
    setEditing("none")
  }
  const close = useRef(() => {})
  close.current = () => {
    if (picked && picked.color !== lifeline.color) choose(picked.color)
    else setEditing("none")
  }

  useEffect(() => {
    const stopPress = onPressAnywhere(e => {
      if (e.target instanceof Node && ref.current?.contains(e.target)) return
      close.current()
    })
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setEditing("none")
    }
    window.addEventListener("keydown", key)
    return () => {
      stopPress()
      window.removeEventListener("keydown", key)
    }
  }, [setEditing])

  return (
    <Stand anchor={lifeline.id} label={t("Icon and color")}>
      <div ref={ref} className={styles.panel}>
        <div className={styles.row}>
          {enumValuesOf(catalog, LIFELINE_ICON_ID).map(v => {
            const icon = icons.get(v.id)
            const picture =
              typeof icon === "object" && icon !== null && "closed" in icon && "open" in icon ? icon.closed : icon
            return (
              <button
                key={v.id}
                type="button"
                className={styles.icon}
                aria-label={t(v.title as never)}
                title={t(v.title as never)}
                aria-pressed={lifeline.icon === v.id}
                disabled={!allowed}
                onClick={() => write({ icon: v.id })}
              >
                {picture}
              </button>
            )
          })}
          <button
            type="button"
            className={styles.icon}
            aria-label={t("No icon")}
            title={t("No icon")}
            aria-pressed={lifeline.icon === undefined}
            disabled={!allowed}
            onClick={() => write({ icon: null })}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 12H18" fill="none" stroke="currentColor" strokeWidth="2" />
            </svg>
          </button>
        </div>
        <div className={styles.row}>
          {swatches.palette.map(s => (
            <button
              key={s.name}
              type="button"
              className={styles.swatch}
              style={{ background: s.hex }}
              aria-label={s.label}
              aria-pressed={lifeline.color === s.name}
              disabled={!allowed}
              onClick={() => choose(s.name)}
            />
          ))}
          <button
            type="button"
            className={styles.none}
            style={{ background: swatches.none }}
            aria-label={t("None")}
            aria-pressed={lifeline.color === undefined}
            disabled={!allowed}
            onClick={() => choose(undefined)}
          />
          <ColorPicker
            label={t("Any color")}
            value={(picked ? picked.color : lifeline.color) ?? NO_COLOR}
            palette={swatches.palette}
            none={swatches.none}
            disabled={!allowed}
            onChange={next => setPicked({ color: next === NO_COLOR ? undefined : next })}
          />
        </div>
      </div>
    </Stand>
  )
}
