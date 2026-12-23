// ライフラインの絵と色のスタンド（base の ColorStand）: 選んでいる間（その場の編集 LOOK_PICK）、名前の箱のすぐ下に立ち、
// 色の行の上に、絵（列挙 lifeline-icon の値）と「絵なし」を並べる。絵は押すとすぐ替え、開いたまま
import { enumValuesOf } from "../../../../plugin-api"
import { useActions, useAllowed, useCoreCatalog, useMessages, usePerform, useT } from "../../../../plugin-api/ui"
import { ColorStand, NO_COLOR, type Swatches } from "../../../base/ui"
import { LIFELINE_UPDATE } from "../actions"
import { fitRefusal } from "../commands"
import { kit } from "../kit"
import { LIFELINE_ICON_ID } from "../lifeline-icon"
import type { Lifeline } from "../steps"
import styles from "./LookStand.module.css"
import { useLifelineIcon } from "./useLifelineIcon"

export function LookStand({ page, lifeline, swatches }: { page: string; lifeline: Lifeline; swatches: Swatches }) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const tr = useT() // ほかのプラグインが足した絵の名前も引く
  const iconOf = useLifelineIcon()
  const perform = usePerform()
  const { setEditing, showToast } = useActions()
  const allowed = useAllowed(LIFELINE_UPDATE.id, { page }).ok

  const write = (patch: { icon?: string | null; color?: string | null }) => {
    const done = perform(LIFELINE_UPDATE.id, { lifeline: lifeline.id, ...patch }, { page })
    if (!done.ok) showToast(fitRefusal(catalog, done))
  }

  return (
    <ColorStand
      anchor={lifeline.id}
      label={t(lifeline.picture ? "Color" : "Icon and color")}
      swatches={swatches}
      value={lifeline.color ?? NO_COLOR}
      disabled={!allowed}
      onPaint={color => write({ color: color === NO_COLOR ? null : color })}
      onClose={() => setEditing("none")}
    >
      {!lifeline.picture && (
        <div className={styles.row}>
          {enumValuesOf(catalog, LIFELINE_ICON_ID).map(v => {
            return (
              <button
                key={v.id}
                type="button"
                className={styles.icon}
                aria-label={tr(v.title)}
                title={tr(v.title)}
                aria-pressed={lifeline.icon === v.id}
                disabled={!allowed}
                onClick={() => write({ icon: v.id })}
              >
                {iconOf(v.id)}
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
      )}
    </ColorStand>
  )
}
